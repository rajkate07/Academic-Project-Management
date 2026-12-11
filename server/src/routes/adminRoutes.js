import fs from "fs";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import express from "express";
import { query } from "../config/db.js";
import { requireAdmin } from "../middleware/auth.js";
import { logAudit } from "../services/auditService.js";
import { validateEmailAddress, normalizeMobileNumber, resolveSafeUploadPath } from "../utils/security.js";
import { sendEmail } from "../services/emailService.js";
import { config } from "../config/env.js";

const router = express.Router();

router.use(requireAdmin);

function generateSecureTempPassword() {
  return "Fac@" + crypto.randomBytes(4).toString("hex");
}

/**
 * POST /api/admin/faculty
 * Admin directly creates and automatically approves a faculty / teacher account
 */
router.post("/faculty", async (req, res, next) => {
  try {
    const fullName = String(req.body?.full_name || "").trim();
    const department = String(req.body?.department || "").trim();
    const rawEmail = String(req.body?.email || "").trim();
    const rawMobile = String(req.body?.mobile_number || "").trim();
    const customPassword = String(req.body?.password || "").trim();

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: "Faculty full name is required." });
    }
    if (!department) {
      return res.status(400).json({ error: "Department is required." });
    }

    const email = validateEmailAddress(rawEmail);
    const mobileNumber = normalizeMobileNumber(rawMobile);

    const dupEmail = await query("SELECT id FROM users WHERE LOWER(email) = $1", [email]);
    if (dupEmail.rows.length > 0) {
      return res.status(409).json({ error: `Email '${email}' is already registered.` });
    }

    const dupMobile = await query("SELECT id FROM users WHERE mobile_number = $1", [mobileNumber]);
    if (dupMobile.rows.length > 0) {
      return res.status(409).json({ error: `Mobile number '${mobileNumber}' is already registered.` });
    }

    const tempPassword = customPassword || generateSecureTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    const { rows } = await query(
      `INSERT INTO users (full_name, department, email, mobile_number, password_hash, role, account_status, phone_verified, is_active)
       VALUES ($1, $2, $3, $4, $5, 'teacher', 'approved', TRUE, TRUE)
       RETURNING id, full_name, department, email, mobile_number, role, account_status, is_active, created_at`,
      [fullName, department, email, mobileNumber, passwordHash]
    );

    const createdFaculty = rows[0];

    let notice = "";
    try {
      await sendEmail({
        to: email,
        subject: "APM Portal - Faculty Account Created",
        text: `Hello ${fullName},\n\nAn administrator has created a faculty account for you on the Academic Project Management portal.\n\nLogin Email: ${email}\nPassword: ${tempPassword}\n\nPlease sign in at ${config.clientOrigin}/login.`,
        html: `<p>Hello <strong>${fullName}</strong>,</p>
               <p>An administrator has created a faculty account for you on the Academic Project Management portal.</p>
               <ul>
                 <li><strong>Email:</strong> ${email}</li>
                 <li><strong>Password:</strong> <code>${tempPassword}</code></li>
               </ul>
               <p><a href="${config.clientOrigin}/login">Click here to log in</a></p>`,
      });
    } catch {
      notice = `(Temporary password: ${tempPassword})`;
    }

    await logAudit({
      actorId: req.user.id,
      action: "admin_created_faculty",
      targetType: "user",
      targetId: createdFaculty.id,
      details: { email, department },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      ok: true,
      message: `Faculty account created and approved for ${fullName}. ${notice}`,
      faculty: createdFaculty,
      temporary_password: tempPassword,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/faculty
 * List all faculty / teacher accounts with their approval status
 */
router.get("/faculty", async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT id, full_name, email, mobile_number, department, role, account_status, is_active, created_at
       FROM users
       WHERE role = 'teacher'
       ORDER BY created_at DESC`
    );
    return res.json({ faculty: rows });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/admin/faculty/:id/status
 * Approve, reject, suspend, or activate a faculty account
 */
router.patch("/faculty/:id/status", async (req, res, next) => {
  try {
    const facultyId = Number(req.params.id);
    const { status } = req.body;

    const allowedStatuses = ["approved", "rejected", "suspended", "pending_approval"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${allowedStatuses.join(", ")}` });
    }

    const { rows: existing } = await query("SELECT id, full_name, email, role, account_status FROM users WHERE id = $1", [facultyId]);
    if (existing.length === 0 || existing[0].role !== "teacher") {
      return res.status(404).json({ error: "Faculty account not found." });
    }

    const isActive = status === "approved" || status === "pending_approval";
    await query(
      "UPDATE users SET account_status = $1, is_active = $2 WHERE id = $3",
      [status, isActive, facultyId]
    );

    await logAudit({
      actorId: req.user.id,
      action: `faculty_status_changed_to_${status}`,
      targetType: "user",
      targetId: facultyId,
      details: { previous_status: existing[0].account_status, new_status: status },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: `Faculty account for ${existing[0].full_name} is now ${status}.`,
      status,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/admin/faculty/:id
 * Permanently delete/remove a faculty account and associated uploaded files from the database
 */
router.delete("/faculty/:id", async (req, res, next) => {
  try {
    const facultyId = Number(req.params.id);
    if (!Number.isInteger(facultyId)) {
      return res.status(400).json({ error: "Invalid faculty ID." });
    }

    const { rows: existing } = await query(
      "SELECT id, full_name, email, role FROM users WHERE id = $1",
      [facultyId]
    );
    const faculty = existing[0];
    if (!faculty || faculty.role !== "teacher") {
      return res.status(404).json({ error: "Faculty account not found." });
    }

    const { rows: files } = await query(
      `SELECT uf.stored_filename, uf.file_path
       FROM uploaded_files uf
       JOIN projects p ON p.id = uf.project_id
       WHERE p.teacher_id = $1`,
      [facultyId]
    );

    await query("DELETE FROM users WHERE id = $1 AND role = 'teacher'", [facultyId]);

    for (const file of files) {
      try {
        const diskPath = file.stored_filename
          ? resolveSafeUploadPath(config.uploadDir, file.stored_filename)
          : file.file_path;
        if (diskPath && fs.existsSync(diskPath)) {
          fs.unlinkSync(diskPath);
        }
      } catch {
        // Ignore missing/invalid disk paths during cleanup
      }
    }

    await logAudit({
      actorId: req.user.id,
      action: "admin_deleted_faculty",
      targetType: "user",
      targetId: facultyId,
      details: { full_name: faculty.full_name, email: faculty.email },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: `Faculty account '${faculty.full_name}' (${faculty.email}) has been deleted from the database.`,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/audit-logs
 * View recent system audit logs
 */
router.get("/audit-logs", async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT a.*, u.full_name AS actor_name, u.email AS actor_email
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_id
       ORDER BY a.created_at DESC
       LIMIT 100`
    );
    return res.json({ logs: rows });
  } catch (err) {
    return next(err);
  }
});

export default router;
