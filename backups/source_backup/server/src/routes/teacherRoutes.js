import crypto from "crypto";
import bcrypt from "bcryptjs";
import express from "express";
import { config } from "../config/env.js";
import { query } from "../config/db.js";
import { requireTeacher } from "../middleware/auth.js";
import { getTeacherAnalytics } from "../services/projectService.js";
import { normalizeMobileNumber, validateEmailAddress } from "../utils/security.js";
import { sendEmail } from "../services/emailService.js";
import { logAudit } from "../services/auditService.js";

const router = express.Router();

router.use(requireTeacher);

function generateSecureTempPassword() {
  // Generate random 10-char password (e.g. "xK9!mP2#wQ")
  return "Tmp@" + crypto.randomBytes(4).toString("hex");
}

router.get("/dashboard", async (req, res, next) => {
  try {
    const analytics = await getTeacherAnalytics(req.user.id);
    const { rows: recentProjects } = await query(
      `SELECT id, project_code, title, deadline, project_status, evaluation_status, overall_progress, created_at
       FROM projects
       WHERE teacher_id = $1
       ORDER BY created_at DESC
       LIMIT 6`,
      [req.user.id]
    );
    const { rows: recentUpdates } = await query(
      `SELECT pu.id, pu.progress, pu.status, pu.remarks, pu.created_at,
              u.full_name AS student_name, p.id AS project_id, p.project_code
       FROM progress_updates pu
       JOIN projects p ON p.id = pu.project_id
       JOIN users u ON u.id = pu.student_id
       WHERE p.teacher_id = $1
       ORDER BY pu.created_at DESC
       LIMIT 8`,
      [req.user.id]
    );

    const { rows: pendingSubmissions } = await query(
      `SELECT ss.id, ss.submission_version, ss.status, ss.submitted_at,
              ps.stage_name, p.id AS project_id, p.project_code, p.title AS project_title,
              u.full_name AS student_name, u.roll_number,
              ssf.original_filename
       FROM stage_submissions ss
       JOIN project_stages ps ON ps.id = ss.project_stage_id
       JOIN projects p ON p.id = ps.project_id
       JOIN users u ON u.id = ss.student_id
       LEFT JOIN stage_submission_files ssf ON ssf.submission_id = ss.id
       WHERE p.teacher_id = $1 AND ss.status = 'Submitted for Review'
       ORDER BY ss.submitted_at DESC
       LIMIT 10`,
      [req.user.id]
    );

    return res.json({
      analytics,
      recent_projects: recentProjects,
      recent_updates: recentUpdates,
      pending_stage_submissions: pendingSubmissions,
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/reports", async (req, res, next) => {
  try {
    const analytics = await getTeacherAnalytics(req.user.id);
    const { rows: rawProjects } = await query(
      `SELECT id, project_code, title, project_status, evaluation_status, overall_progress, deadline
       FROM projects
       WHERE teacher_id = $1
       ORDER BY created_at DESC`,
      [req.user.id]
    );
    const projects = [];
    for (const p of rawProjects) {
      const mcRes = await query(
        "SELECT COUNT(*) AS cnt FROM project_members WHERE project_id = $1 AND membership_status = 'active'",
        [p.id]
      );
      const lpRes = await query(
        `SELECT progress FROM progress_updates
         WHERE project_id = $1
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [p.id]
      );
      projects.push({
        ...p,
        member_count: Number(mcRes.rows[0]?.cnt || 0),
        latest_progress: lpRes.rows[0] ? Number(lpRes.rows[0].progress) : p.overall_progress,
      });
    }
    return res.json({ analytics, projects });
  } catch (err) {
    return next(err);
  }
});

router.get("/students", async (req, res, next) => {
  try {
    const q = String(req.query?.q || "").trim();
    let sql = `SELECT id, full_name, roll_number, department, email, mobile_number, phone_verified, must_change_password, is_active, created_at
               FROM users
               WHERE role = 'student'`;
    const params = [];
    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (full_name LIKE $1 OR roll_number LIKE $1 OR email LIKE $1 OR mobile_number LIKE $1 OR department LIKE $1)`;
    }
    sql += " ORDER BY created_at DESC";

    const { rows } = await query(sql, params);
    return res.json({ students: rows });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/teacher/students
 * Teacher registers student with random unique temporary password and must_change_password=true
 */
router.post("/students", async (req, res, next) => {
  try {
    const fullName = String(req.body?.full_name || "").trim();
    const rollNumber = String(req.body?.roll_number || "").trim();
    const rawEmail = String(req.body?.email || "").trim();
    const rawMobile = String(req.body?.mobile_number || "").trim();
    const department = String(req.body?.department || "").trim();
    const customTempPassword = String(req.body?.temporary_password || "").trim();

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: "Student full name is required." });
    }
    if (!rollNumber) {
      return res.status(400).json({ error: "Student roll number is required." });
    }

    // Generate unique random temp password if not provided
    const tempPassword = customTempPassword || generateSecureTempPassword();

    const email = validateEmailAddress(rawEmail);
    const mobileNumber = normalizeMobileNumber(rawMobile);

    const dupRoll = await query("SELECT id FROM users WHERE LOWER(roll_number) = $1", [
      rollNumber.toLowerCase(),
    ]);
    if (dupRoll.rows.length > 0) {
      return res.status(409).json({ error: `Roll number '${rollNumber}' is already registered.` });
    }

    const dupEmail = await query("SELECT id FROM users WHERE LOWER(email) = $1", [email]);
    if (dupEmail.rows.length > 0) {
      return res.status(409).json({ error: `Email '${email}' is already registered.` });
    }

    const dupMobile = await query("SELECT id FROM users WHERE mobile_number = $1", [mobileNumber]);
    if (dupMobile.rows.length > 0) {
      return res.status(409).json({ error: `Mobile number '${mobileNumber}' is already registered.` });
    }

    const passwordHash = await bcrypt.hash(tempPassword, 10);
    const { rows } = await query(
      `INSERT INTO users (full_name, roll_number, department, email, mobile_number, password_hash, role, account_status, must_change_password, phone_verified, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, 'student', 'approved', TRUE, FALSE, TRUE)
       RETURNING id, full_name, roll_number, department, email, mobile_number, phone_verified, must_change_password, role, is_active, created_at`,
      [fullName, rollNumber, department, email, mobileNumber, passwordHash]
    );

    const studentRecord = rows[0];

    // Try emailing temporary credentials securely
    let noticeMessage = "";
    try {
      await sendEmail({
        to: email,
        subject: "APM Portal - Your Student Account Credentials",
        text: `Hello ${fullName},\n\nYour student account has been created on the Academic Project Management portal.\n\nRoll Number: ${rollNumber}\nLogin Email: ${email}\nTemporary Password: ${tempPassword}\n\nPlease log in at ${config.clientOrigin}/login. You will be prompted to set a new password upon first login, followed by phone verification.\n\nBest regards,\nAcademic Project Management Team`,
        html: `<p>Hello <strong>${fullName}</strong>,</p>
               <p>Your student account has been created on the Academic Project Management portal.</p>
               <ul>
                 <li><strong>Roll Number:</strong> ${rollNumber}</li>
                 <li><strong>Login Email:</strong> ${email}</li>
                 <li><strong>Temporary Password:</strong> <code>${tempPassword}</code></li>
               </ul>
               <p><a href="${config.clientOrigin}/login">Click here to log in</a></p>
               <p><em>You will be required to change your temporary password and verify your mobile number upon first login.</em></p>`,
      });
    } catch {
      noticeMessage = `(SMTP not configured. Temporary password logged: ${tempPassword})`;
    }

    await logAudit({
      actorId: req.user.id,
      action: "teacher_created_student",
      targetType: "user",
      targetId: studentRecord.id,
      details: { rollNumber, email },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      ok: true,
      message: `Student '${studentRecord.full_name}' (${studentRecord.roll_number}) registered successfully. ${noticeMessage}`,
      student: studentRecord,
      temporary_password: tempPassword, // Provided to teacher once for dispatch in case SMTP is off
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/teacher/students/:studentId/reset-password
 * Teacher-assisted recovery: issues a fresh random temporary password and enforces must_change_password
 */
router.post("/students/:studentId/reset-password", async (req, res, next) => {
  try {
    const studentId = Number(req.params.studentId);
    const { rows } = await query(
      "SELECT id, full_name, roll_number, email FROM users WHERE id = $1 AND role = 'student'",
      [studentId]
    );
    const student = rows[0];
    if (!student) {
      return res.status(404).json({ error: "Student not found." });
    }

    const newTempPassword = generateSecureTempPassword();
    const newHash = await bcrypt.hash(newTempPassword, 10);

    await query(
      "UPDATE users SET password_hash = $1, must_change_password = TRUE WHERE id = $2",
      [newHash, studentId]
    );

    let noticeMessage = "";
    try {
      await sendEmail({
        to: student.email,
        subject: "APM Portal - New Temporary Password",
        text: `Hello ${student.full_name},\n\nYour teacher has generated a new temporary password for your APM account:\n\nTemporary Password: ${newTempPassword}\n\nPlease log in at ${config.clientOrigin}/login and change your password immediately.`,
        html: `<p>Hello <strong>${student.full_name}</strong>,</p>
               <p>Your teacher has generated a new temporary password for your APM account:</p>
               <p>Temporary Password: <code>${newTempPassword}</code></p>
               <p><a href="${config.clientOrigin}/login">Click here to log in</a></p>`,
      });
    } catch {
      noticeMessage = `(SMTP offline. Temporary password: ${newTempPassword})`;
    }

    await logAudit({
      actorId: req.user.id,
      action: "teacher_reset_student_password",
      targetType: "user",
      targetId: studentId,
      details: { student_email: student.email },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: `New temporary password generated for ${student.full_name}. ${noticeMessage}`,
      temporary_password: newTempPassword,
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/students/:studentId", async (req, res, next) => {
  try {
    const studentId = Number(req.params.studentId);
    const { rows: studentRows } = await query(
      `SELECT id, full_name, roll_number, department, email, mobile_number, phone_verified, must_change_password, is_active, created_at
       FROM users WHERE id = $1 AND role = 'student'`,
      [studentId]
    );
    const student = studentRows[0];
    if (!student) {
      return res.status(404).json({ error: "Student not found." });
    }

    const { rows: assignedProjects } = await query(
      `SELECT p.id, p.project_code, p.title, p.project_status, p.evaluation_status, p.overall_progress, pm.assigned_at, pm.membership_status
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       WHERE pm.student_id = $1
       ORDER BY pm.assigned_at DESC`,
      [studentId]
    );

    const { rows: progressUpdates } = await query(
      `SELECT pu.id, pu.progress, pu.status, pu.remarks, pu.created_at,
              p.id AS project_id, p.project_code, p.title AS project_title
       FROM progress_updates pu
       JOIN projects p ON p.id = pu.project_id
       WHERE pu.student_id = $1
       ORDER BY pu.created_at DESC`,
      [studentId]
    );

    const { rows: uploadedFiles } = await query(
      `SELECT uf.id, uf.original_filename, uf.file_size, uf.uploaded_at,
              p.id AS project_id, p.project_code, p.title AS project_title
       FROM uploaded_files uf
       JOIN projects p ON p.id = uf.project_id
       WHERE uf.student_id = $1
       ORDER BY uf.uploaded_at DESC`,
      [studentId]
    );

    return res.json({
      student,
      assigned_projects: assignedProjects || [],
      progress_history: progressUpdates || [],
      progress_updates: progressUpdates || [],
      uploaded_files: uploadedFiles || [],
    });
  } catch (err) {
    return next(err);
  }
});

router.put("/students/:studentId", async (req, res, next) => {
  try {
    const studentId = Number(req.params.studentId);
    const fullName = String(req.body?.full_name || "").trim();
    const rollNumber = String(req.body?.roll_number || "").trim();
    const department = String(req.body?.department || "").trim();
    const rawEmail = String(req.body?.email || "").trim();
    const rawMobile = String(req.body?.mobile_number || "").trim();
    const isActive = req.body?.is_active !== false;

    const { rows: existing } = await query(
      "SELECT id, mobile_number, phone_verified, firebase_uid, password_hash FROM users WHERE id = $1 AND role = 'student'",
      [studentId]
    );
    const student = existing[0];
    if (!student) {
      return res.status(404).json({ error: "Student not found." });
    }

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: "Full name is required." });
    }
    if (!rollNumber) {
      return res.status(400).json({ error: "Roll number is required." });
    }

    const email = validateEmailAddress(rawEmail);
    const mobileNumber = normalizeMobileNumber(rawMobile);

    const dupRoll = await query(
      "SELECT id FROM users WHERE LOWER(roll_number) = $1 AND id <> $2",
      [rollNumber.toLowerCase(), studentId]
    );
    if (dupRoll.rows.length > 0) {
      return res.status(409).json({ error: `Roll number '${rollNumber}' is already used.` });
    }

    const dupEmail = await query("SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2", [
      email,
      studentId,
    ]);
    if (dupEmail.rows.length > 0) {
      return res.status(409).json({ error: `Email '${email}' is already used.` });
    }

    const dupMobile = await query(
      "SELECT id FROM users WHERE mobile_number = $1 AND id <> $2",
      [mobileNumber, studentId]
    );
    if (dupMobile.rows.length > 0) {
      return res.status(409).json({ error: `Mobile number '${mobileNumber}' is already used.` });
    }

    const phoneChanged = mobileNumber !== student.mobile_number;

    const { rows: updated } = await query(
      `UPDATE users
       SET full_name = $1,
           roll_number = $2,
           department = $3,
           email = $4,
           mobile_number = $5,
           is_active = $6,
           phone_verified = $7,
           firebase_uid = $8
       WHERE id = $9
       RETURNING id, full_name, roll_number, department, email, mobile_number, phone_verified, role, is_active, created_at`,
      [
        fullName,
        rollNumber,
        department,
        email,
        mobileNumber,
        isActive,
        phoneChanged ? false : student.phone_verified,
        phoneChanged ? null : student.firebase_uid,
        studentId,
      ]
    );

    return res.json({ ok: true, message: "Student record updated.", student: updated[0] });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/teacher/students/:studentId
 * Allows faculty/teacher to delete a student record entirely from the system
 */
router.delete("/students/:studentId", async (req, res, next) => {
  try {
    const studentId = Number(req.params.studentId);
    const { rows } = await query(
      "SELECT id, full_name, roll_number FROM users WHERE id = $1 AND role = 'student'",
      [studentId]
    );
    const student = rows[0];
    if (!student) {
      return res.status(404).json({ error: "Student not found." });
    }

    await query("DELETE FROM users WHERE id = $1", [studentId]);

    await logAudit({
      actorId: req.user.id,
      action: "teacher_deleted_student",
      targetType: "user",
      targetId: studentId,
      details: { roll_number: student.roll_number, full_name: student.full_name },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: `Student '${student.full_name}' (${student.roll_number}) has been removed successfully.`,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
