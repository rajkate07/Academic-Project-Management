import crypto from "crypto";
import bcrypt from "bcryptjs";
import express from "express";
import { config } from "../config/env.js";
import { query } from "../config/db.js";
import {
  clearSessionCookie,
  requireAuth,
  setSessionCookie,
  signSessionToken,
} from "../middleware/auth.js";
import { rateLimiter } from "../middleware/rateLimit.js";
import { isFirebaseAdminConfigured } from "../services/firebaseService.js";
import { verifyFirstLoginPhone } from "../services/otpService.js";
import { sendEmail, isEmailConfigured } from "../services/emailService.js";
import { logAudit } from "../services/auditService.js";
import { validateEmailAddress, normalizeMobileNumber } from "../utils/security.js";

const router = express.Router();

router.get("/me", requireAuth, (req, res) => {
  res.json({
    user: req.user,
    firebase_admin_ready: isFirebaseAdminConfigured(),
    email_configured: isEmailConfigured(),
  });
});

/**
 * POST /api/auth/register-faculty
 * Self-registration for teachers. Always created as 'pending_approval'
 */
router.post("/register-faculty", async (req, res, next) => {
  try {
    const fullName = String(req.body?.full_name || "").trim();
    const rawEmail = String(req.body?.email || "").trim();
    const rawMobile = String(req.body?.mobile_number || "").trim();
    const department = String(req.body?.department || "").trim();
    const password = String(req.body?.password || "");
    const confirmPassword = String(req.body?.confirm_password || "");

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: "Full name must be at least 2 characters." });
    }
    if (!department) {
      return res.status(400).json({ error: "Department is required." });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: "Password and confirmation do not match." });
    }

    const email = validateEmailAddress(rawEmail);
    const mobile = normalizeMobileNumber(rawMobile);

    const { rows: existing } = await query(
      "SELECT id FROM users WHERE LOWER(email) = $1 OR mobile_number = $2",
      [email, mobile]
    );
    if (existing.length > 0) {
      return res.status(400).json({ error: "An account with this email or mobile number already exists." });
    }

    const hash = await bcrypt.hash(password, 10);
    const { insertId } = await query(
      `INSERT INTO users (full_name, email, mobile_number, department, password_hash, role, account_status, phone_verified, is_active)
       VALUES ($1, $2, $3, $4, $5, 'teacher', 'pending_approval', TRUE, TRUE)`,
      [fullName, email, mobile, department, hash]
    );

    await logAudit({
      actorId: insertId,
      action: "faculty_registered_pending_approval",
      targetType: "user",
      targetId: insertId,
      details: { email, department },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      ok: true,
      message: "Registration successful! Your faculty account has been submitted for Admin approval. You can log in once approved.",
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const identifier = String(req.body?.identifier || "").trim();
    const password = String(req.body?.password || "");

    if (!identifier || !password) {
      return res
        .status(400)
        .json({ error: "Please enter both your email/roll number and password." });
    }

    const clientIp = req.ip || "unknown";
    const rateKey = `login:${clientIp}:${identifier.toLowerCase()}`;
    const { allowed, retryAfter } = rateLimiter.checkAndRecord(
      rateKey,
      config.loginRateLimitMax,
      config.loginRateLimitWindowSeconds
    );
    if (!allowed) {
      return res.status(429).json({
        error: `Too many login attempts. Please wait ${retryAfter} seconds and try again.`,
      });
    }

    const lowered = identifier.toLowerCase();
    const { rows } = await query(
      `SELECT id, full_name, roll_number, department, email, mobile_number, password_hash, firebase_uid, phone_verified, role, account_status, must_change_password, is_active, created_at
       FROM users
       WHERE LOWER(email) = $1 OR LOWER(roll_number) = $2
       LIMIT 1`,
      [lowered, lowered]
    );
    const user = rows[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "Invalid email/roll number or password." });
    }

    if (!user.is_active) {
      return res.status(403).json({ error: "This account has been deactivated. Contact the administrator." });
    }

    if (user.account_status === "pending_approval") {
      return res.status(403).json({
        error: "Your faculty registration is currently Pending Approval from the Administrator. Please check back later.",
        account_status: "pending_approval",
      });
    }

    if (user.account_status === "rejected") {
      return res.status(403).json({
        error: "Your faculty account registration was rejected by the administrator.",
        account_status: "rejected",
      });
    }

    if (user.account_status === "suspended") {
      return res.status(403).json({
        error: "Your account has been suspended by the administrator.",
        account_status: "suspended",
      });
    }

    const token = signSessionToken(user);
    setSessionCookie(res, token);

    const safeUser = { ...user };
    delete safeUser.password_hash;

    return res.json({ ok: true, user: safeUser });
  } catch (err) {
    return next(err);
  }
});

router.post("/logout", (req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true, message: "Logged out securely." });
});

/**
 * POST /api/auth/forgot-password
 * Rate-limited forgot password request. Never reveals if email exists.
 */
router.post("/forgot-password", async (req, res, next) => {
  try {
    const rawEmail = String(req.body?.email || "").trim();
    if (!rawEmail) {
      return res.status(400).json({ error: "Please enter your registered email address." });
    }

    const clientIp = req.ip || "unknown";
    const rateKey = `forgot:${clientIp}`;
    const { allowed, retryAfter } = rateLimiter.checkAndRecord(rateKey, 5, 300);
    if (!allowed) {
      return res.status(429).json({
        error: `Too many password reset requests. Please wait ${retryAfter} seconds.`,
      });
    }

    const email = rawEmail.toLowerCase();
    const { rows } = await query("SELECT id, full_name, email, role FROM users WHERE LOWER(email) = $1", [email]);
    const user = rows[0];

    let debugPreview = null;

    if (user) {
      // Generate cryptographically secure random token (32 bytes = 64 hex chars)
      const rawToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
      const nowMs = Date.now();
      const expiresAtMs = nowMs + config.passwordResetTtlMinutes * 60 * 1000;

      await query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [user.id, tokenHash, expiresAtMs]
      );

      const resetLink = `${config.clientOrigin}/reset-password?token=${rawToken}`;
      const emailBody = `Hello ${user.full_name},\n\nYou requested a password reset for your Academic Project Management account.\n\nPlease click the link below to set a new password:\n${resetLink}\n\nThis link is single-use and will expire in ${config.passwordResetTtlMinutes} minutes.\nIf you did not make this request, you can safely ignore this email.`;

      try {
        await sendEmail({
          to: user.email,
          subject: "APM - Password Reset Request",
          text: emailBody,
          html: `<p>Hello <strong>${user.full_name}</strong>,</p>
                 <p>You requested a password reset for your Academic Project Management account.</p>
                 <p><a href="${resetLink}" style="background-color:#0284c7;color:white;padding:10px 16px;text-decoration:none;border-radius:6px;display:inline-block;">Reset Password</a></p>
                 <p>Or copy this link into your browser:<br/><code>${resetLink}</code></p>
                 <p><em>This link is single-use and will expire in ${config.passwordResetTtlMinutes} minutes.</em></p>`,
        });
      } catch (mailErr) {
        if (mailErr.code === "EMAIL_NOT_CONFIGURED") {
          debugPreview = {
            message: "SMTP is not configured. Development reset link generated:",
            reset_link: resetLink,
          };
        }
      }

      await logAudit({
        actorId: user.id,
        action: "password_reset_requested",
        targetType: "user",
        targetId: user.id,
        ipAddress: req.ip,
      });
    }

    // Generic response regardless of whether email exists to prevent enumeration
    return res.json({
      ok: true,
      message: "If that email is registered in our system, a password reset link has been sent to it.",
      dev_notice: debugPreview,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/reset-password
 * Consumes single-use token and sets new password
 */
router.post("/reset-password", async (req, res, next) => {
  try {
    const rawToken = String(req.body?.token || "").trim();
    const newPassword = String(req.body?.new_password || "");
    const confirmPassword = String(req.body?.confirm_password || "");

    if (!rawToken) {
      return res.status(400).json({ error: "Reset token is required." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters long." });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: "Passwords do not match." });
    }

    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const { rows } = await query(
      `SELECT prt.*, u.id AS user_id, u.email, u.full_name
       FROM password_reset_tokens prt
       JOIN users u ON u.id = prt.user_id
       WHERE prt.token_hash = $1`,
      [tokenHash]
    );
    const record = rows[0];

    if (!record) {
      return res.status(400).json({ error: "Invalid password reset token." });
    }
    if (record.used_at) {
      return res.status(400).json({ error: "This password reset token has already been used." });
    }

    const nowMs = Date.now();
    if (nowMs > Number(record.expires_at)) {
      return res.status(400).json({ error: "This password reset link has expired. Please request a new one." });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await query("UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2", [
      newHash,
      record.user_id,
    ]);
    await query("UPDATE password_reset_tokens SET used_at = $1 WHERE id = $2", [nowMs, record.id]);

    clearSessionCookie(res);

    await logAudit({
      actorId: record.user_id,
      action: "password_reset_completed",
      targetType: "user",
      targetId: record.user_id,
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: "Password has been successfully reset! Please log in with your new password.",
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/mandatory-change-password
 * For students logged in with temporary password who must change it before continuing
 */
router.post("/mandatory-change-password", requireAuth, async (req, res, next) => {
  try {
    const currentPassword = String(req.body?.current_password || "");
    const newPassword = String(req.body?.new_password || "");
    const confirmPassword = String(req.body?.confirm_password || "");

    const { rows } = await query("SELECT password_hash FROM users WHERE id = $1", [req.user.id]);
    const userRow = rows[0];

    if (!userRow || !(await bcrypt.compare(currentPassword, userRow.password_hash))) {
      return res.status(400).json({ error: "Current temporary password is incorrect." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters long." });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: "New password cannot be identical to the temporary password." });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: "New password and confirmation do not match." });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await query(
      "UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2",
      [newHash, req.user.id]
    );

    await logAudit({
      actorId: req.user.id,
      action: "mandatory_password_changed",
      targetType: "user",
      targetId: req.user.id,
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: "Password updated successfully! You can now proceed." });
  } catch (err) {
    return next(err);
  }
});

router.post("/verify-first-phone", requireAuth, async (req, res, next) => {
  try {
    if (req.user.role !== "student") {
      return res.status(403).json({ error: "Only student accounts require phone verification." });
    }
    const idToken = String(req.body?.idToken || "").trim();
    await verifyFirstLoginPhone(req.user, idToken);

    const { rows } = await query(
      `SELECT id, full_name, roll_number, email, mobile_number, firebase_uid, phone_verified, role, is_active, created_at
       FROM users WHERE id = $1`,
      [req.user.id]
    );

    return res.json({
      ok: true,
      message: "Mobile number verified successfully.",
      user: rows[0],
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/profile/password", requireAuth, async (req, res, next) => {
  try {
    const currentPassword = String(req.body?.current_password || "");
    const newPassword = String(req.body?.new_password || "");
    const confirmPassword = String(req.body?.confirm_password || "");

    const { rows } = await query("SELECT password_hash FROM users WHERE id = $1", [
      req.user.id,
    ]);
    const userRow = rows[0];
    if (!userRow || !(await bcrypt.compare(currentPassword, userRow.password_hash))) {
      return res.status(400).json({ error: "Current password is incorrect." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters long." });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: "New password and confirmation do not match." });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, req.user.id]);
    return res.json({ ok: true, message: "Password updated successfully." });
  } catch (err) {
    return next(err);
  }
});

export default router;
