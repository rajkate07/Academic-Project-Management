import jwt from "jsonwebtoken";
import { config } from "../config/env.js";
import { query } from "../config/db.js";

export const SESSION_COOKIE_NAME = "apm_session";

export function signSessionToken(user) {
  return jwt.sign(
    { sub: String(user.id), role: user.role },
    config.jwtSecret,
    { expiresIn: "12h" }
  );
}

export function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.nodeEnv === "production",
    maxAge: 12 * 60 * 60 * 1000,
    path: "/",
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.nodeEnv === "production",
    path: "/",
  });
}

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (!token) {
      return res.status(401).json({ error: "Authentication required." });
    }
    const payload = jwt.verify(token, config.jwtSecret);
    const userId = Number(payload.sub);
    if (!Number.isInteger(userId)) {
      return res.status(401).json({ error: "Invalid session." });
    }

    const { rows } = await query(
      `SELECT id, full_name, roll_number, department, email, mobile_number, firebase_uid, phone_verified, role, account_status, must_change_password, is_active, created_at
       FROM users WHERE id = $1`,
      [userId]
    );
    const user = rows[0];
    if (!user || !user.is_active) {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Session is invalid or account is deactivated." });
    }

    if (user.account_status !== "approved") {
      clearSessionCookie(res);
      return res.status(403).json({
        error: `Your account status is '${user.account_status}'. Please contact the administrator.`,
        account_status: user.account_status,
      });
    }

    req.user = user;
    return next();
  } catch {
    clearSessionCookie(res);
    return res.status(401).json({ error: "Session expired or invalid." });
  }
}

export function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (req.user.role !== "admin") {
      return res.status(403).json({ error: "Administrator access required." });
    }
    return next();
  });
}

export function requireTeacher(req, res, next) {
  return requireAuth(req, res, () => {
    if (req.user.role !== "teacher" && req.user.role !== "admin") {
      return res.status(403).json({ error: "Teacher access required." });
    }
    return next();
  });
}

export function requireStudent(req, res, next) {
  return requireAuth(req, res, () => {
    if (req.user.role !== "student") {
      return res.status(403).json({ error: "Student access required." });
    }
    return next();
  });
}

export function requirePhoneVerified(req, res, next) {
  if (req.user?.role === "student" && !req.user.phone_verified) {
    return res.status(403).json({
      error: "First-login mobile OTP verification is required.",
      requires_phone_verification: true,
    });
  }
  return next();
}
