import fs from "fs";
import express from "express";
import { config } from "../config/env.js";
import { query, withTransaction } from "../config/db.js";
import { requireAuth, requirePhoneVerified, requireTeacher } from "../middleware/auth.js";
import { generateUniqueProjectCode } from "../services/projectService.js";
import { applyDefaultStagesForProject } from "../services/stageService.js";
import { isStudentAssigned } from "../services/otpService.js";
import { logAudit } from "../services/auditService.js";
import { resolveSafeUploadPath } from "../utils/security.js";

const router = express.Router();

const VALID_PROJECT_STATUSES = ["Active", "Completed", "Archived"];
const VALID_TASK_STATUSES = ["Pending", "In Progress", "Completed"];
const VALID_FEEDBACK_DECISIONS = ["Comment", "Approved", "Rejected"];

async function getOwnedProjectOr403(projectId, teacherId) {
  const { rows } = await query("SELECT * FROM projects WHERE id = $1", [projectId]);
  const project = rows[0];
  if (!project) return { errorStatus: 404, error: "Project not found." };
  if (project.teacher_id !== teacherId) return { errorStatus: 403, error: "Access denied." };
  return { project };
}

router.get("/", requireTeacher, async (req, res, next) => {
  try {
    const statusFilter = String(req.query?.status || "").trim();
    let sql = "SELECT * FROM projects WHERE teacher_id = $1";
    const params = [req.user.id];
    if (VALID_PROJECT_STATUSES.includes(statusFilter)) {
      params.push(statusFilter);
      sql += " AND project_status = $2";
    }
    sql += " ORDER BY created_at DESC";
    const { rows: rawProjects } = await query(sql, params);
    const projects = [];
    for (const p of rawProjects) {
      const mcRes = await query(
        "SELECT COUNT(*) AS cnt FROM project_members WHERE project_id = $1",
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
        latest_progress: lpRes.rows[0] ? Number(lpRes.rows[0].progress) : 0,
      });
    }
    return res.json({ projects });
  } catch (err) {
    return next(err);
  }
});

router.post("/", requireTeacher, async (req, res, next) => {
  try {
    const title = String(req.body?.title || "").trim();
    const description = String(req.body?.description || "").trim();
    const deadline = String(req.body?.deadline || "").trim();
    const studentIds = Array.isArray(req.body?.student_ids) ? req.body.student_ids : [];

    if (!title || title.length < 3) {
      return res.status(400).json({ error: "Project title is required (at least 3 characters)." });
    }
    if (!description) {
      return res.status(400).json({ error: "Project description is required." });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(deadline))) {
      return res.status(400).json({ error: "Please provide a valid project deadline (YYYY-MM-DD)." });
    }

    const projectCode = await generateUniqueProjectCode();
    const { rows } = await query(
      `INSERT INTO projects (project_code, title, description, deadline, teacher_id, project_status, evaluation_status, overall_progress)
       VALUES ($1, $2, $3, $4, $5, 'Active', 'Pending', 0)
       RETURNING *`,
      [projectCode, title, description, deadline, req.user.id]
    );
    const createdProject = rows[0];

    // Assign students immediately if provided
    const validCandidateIds = [...new Set(studentIds.map((id) => Number(id)).filter((n) => Number.isInteger(n)))];
    for (const sid of validCandidateIds) {
      await query(
        "INSERT INTO project_members (project_id, student_id, membership_status) VALUES ($1, $2, 'active') ON DUPLICATE KEY UPDATE membership_status = 'active'",
        [createdProject.id, sid]
      );
    }

    if (req.body?.use_default_stages !== false) {
      await applyDefaultStagesForProject(createdProject.id);
    }

    return res.status(201).json({
      ok: true,
      message: `Project created with Project ID: ${rows[0].project_code}`,
      project: rows[0],
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/:projectId", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const { rows: assignedStudents } = await query(
      `SELECT u.id, u.full_name, u.roll_number, u.email, u.mobile_number, u.phone_verified
       FROM project_members pm
       JOIN users u ON u.id = pm.student_id
       WHERE pm.project_id = $1
       ORDER BY u.full_name ASC`,
      [projectId]
    );

    const studentSummary = [];
    for (const s of assignedStudents) {
      const latestRes = await query(
        `SELECT progress, status, created_at FROM progress_updates
         WHERE project_id = $1 AND student_id = $2
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [projectId, s.id]
      );
      const latest = latestRes.rows[0];
      studentSummary.push({
        student: s,
        latest_progress: latest ? Number(latest.progress) : 0,
        latest_status: latest ? latest.status : "Not Started",
        latest_updated_at: latest ? latest.created_at : null,
      });
    }

    const { rows: tasks } = await query(
      "SELECT * FROM tasks WHERE project_id = $1 ORDER BY id ASC",
      [projectId]
    );
    const { rows: progressUpdates } = await query(
      `SELECT pu.*, u.full_name AS student_name, u.roll_number
       FROM progress_updates pu
       JOIN users u ON u.id = pu.student_id
       WHERE pu.project_id = $1
       ORDER BY pu.created_at DESC, pu.id DESC`,
      [projectId]
    );
    const { rows: uploadedFiles } = await query(
      `SELECT uf.*, u.full_name AS student_name
       FROM uploaded_files uf
       JOIN users u ON u.id = uf.student_id
       WHERE uf.project_id = $1
       ORDER BY uf.uploaded_at DESC`,
      [projectId]
    );
    const { rows: feedbackItems } = await query(
      `SELECT f.*, t.full_name AS teacher_name, s.full_name AS student_name
       FROM feedback f
       JOIN users t ON t.id = f.teacher_id
       JOIN users s ON s.id = f.student_id
       WHERE f.project_id = $1
       ORDER BY f.created_at DESC`,
      [projectId]
    );

    return res.json({
      project,
      assigned_students: assignedStudents,
      student_progress_summary: studentSummary,
      tasks,
      progress_updates: progressUpdates,
      uploaded_files: uploadedFiles,
      feedback_items: feedbackItems,
    });
  } catch (err) {
    return next(err);
  }
});

router.put("/:projectId", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const title = String(req.body?.title || "").trim();
    const description = String(req.body?.description || "").trim();
    const deadline = String(req.body?.deadline || "").trim();
    const status = String(req.body?.project_status || "").trim();
    const overallProgress = req.body?.overall_progress !== undefined ? Number(req.body.overall_progress) : null;

    if (!title || !description) {
      return res.status(400).json({ error: "Project title and description are required." });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(deadline))) {
      return res.status(400).json({ error: "Invalid deadline date." });
    }
    if (!VALID_PROJECT_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Invalid project status." });
    }

    let sql = `UPDATE projects SET title = $1, description = $2, deadline = $3, project_status = $4`;
    const params = [title, description, deadline, status];
    if (overallProgress !== null && !isNaN(overallProgress) && overallProgress >= 0 && overallProgress <= 100) {
      sql += `, overall_progress = $5 WHERE id = $6 RETURNING *`;
      params.push(overallProgress, projectId);
    } else {
      sql += ` WHERE id = $5 RETURNING *`;
      params.push(projectId);
    }

    const { rows } = await query(sql, params);
    return res.json({ ok: true, message: "Project updated.", project: rows[0] });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/projects/:projectId
 * Allows faculty/teacher to permanently delete an owned project and clean up uploaded files
 */
router.delete("/:projectId", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const { rows: files } = await query(
      "SELECT stored_filename, file_path FROM uploaded_files WHERE project_id = $1",
      [projectId]
    );

    await query("DELETE FROM projects WHERE id = $1", [projectId]);

    for (const file of files) {
      try {
        const diskPath = file.stored_filename
          ? resolveSafeUploadPath(config.uploadDir, file.stored_filename)
          : file.file_path;
        if (diskPath && fs.existsSync(diskPath)) {
          fs.unlinkSync(diskPath);
        }
      } catch {
        // Ignore missing/invalid file paths during cleanup
      }
    }

    await logAudit({
      actorId: req.user.id,
      action: "teacher_deleted_project",
      targetType: "project",
      targetId: projectId,
      details: { project_code: project.project_code, title: project.title },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: `Project '${project.title}' (${project.project_code}) has been deleted.`,
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/:projectId/assign", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const { rows: allStudents } = await query(
      `SELECT id, full_name, roll_number, email, phone_verified
       FROM users WHERE role = 'student' AND is_active = TRUE
       ORDER BY full_name ASC`
    );
    const { rows: members } = await query(
      "SELECT student_id FROM project_members WHERE project_id = $1",
      [projectId]
    );
    return res.json({
      project,
      all_students: allStudents,
      assigned_ids: members.map((m) => m.student_id),
    });
  } catch (err) {
    return next(err);
  }
});

router.put("/:projectId/assign", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const rawIds = Array.isArray(req.body?.student_ids) ? req.body.student_ids : [];
    const candidateIds = [...new Set(rawIds.map((id) => Number(id)).filter((n) => Number.isInteger(n)))];

    if (candidateIds.length > 0) {
      const placeholders = candidateIds.map((_, idx) => `$${idx + 1}`).join(", ");
      const { rows: validStudents } = await query(
        `SELECT id, role FROM users WHERE id IN (${placeholders})`,
        candidateIds
      );
      const nonStudent = validStudents.find((u) => u.role !== "student");
      if (nonStudent || validStudents.length !== candidateIds.length) {
        return res.status(400).json({ error: "Only valid student-role accounts can be assigned to projects." });
      }
    }

    await withTransaction(async (client) => {
      await client.query("DELETE FROM project_members WHERE project_id = $1", [projectId]);
      for (const sid of candidateIds) {
        await client.query(
          "INSERT INTO project_members (project_id, student_id, membership_status) VALUES ($1, $2, 'active')",
          [projectId, sid]
        );
      }
    });

    return res.json({ ok: true, message: "Project student assignments updated.", assigned_ids: candidateIds });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/projects/:projectId/members
 * Allows faculty/teacher to revoke/take back a project from all assigned students
 */
router.delete("/:projectId/members", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const { rows: members } = await query(
      "SELECT student_id FROM project_members WHERE project_id = $1",
      [projectId]
    );
    if (members.length === 0) {
      return res.json({
        ok: true,
        message: "No students are currently assigned to this project.",
        removed_count: 0,
      });
    }

    await query("DELETE FROM project_members WHERE project_id = $1", [projectId]);

    await logAudit({
      actorId: req.user.id,
      action: "teacher_revoked_project_students",
      targetType: "project",
      targetId: projectId,
      details: {
        project_code: project.project_code,
        removed_student_ids: members.map((m) => m.student_id),
      },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: `Project '${project.title}' (${project.project_code}) has been taken back from ${members.length} student(s).`,
      removed_count: members.length,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/projects/:projectId/members/:studentId
 * Allows faculty/teacher to remove a specific student from a project
 */
router.delete("/:projectId/members/:studentId", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const studentId = Number(req.params.studentId);

    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const { rows: memberRows } = await query(
      "SELECT id FROM project_members WHERE project_id = $1 AND student_id = $2",
      [projectId, studentId]
    );
    if (memberRows.length === 0) {
      return res.status(404).json({ error: "Student is not a member of this project." });
    }

    await query("DELETE FROM project_members WHERE project_id = $1 AND student_id = $2", [
      projectId,
      studentId,
    ]);

    await logAudit({
      actorId: req.user.id,
      action: "teacher_removed_project_member",
      targetType: "project",
      targetId: projectId,
      details: { project_code: project.project_code, student_id: studentId },
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: "Student removed from project successfully." });
  } catch (err) {
    return next(err);
  }
});

router.post("/:projectId/tasks", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const title = String(req.body?.title || "").trim();
    const description = String(req.body?.description || "").trim();
    const deadline = String(req.body?.deadline || "").trim();

    if (!title) {
      return res.status(400).json({ error: "Task title is required." });
    }
    let cleanDeadline = null;
    if (deadline) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(deadline))) {
        return res.status(400).json({ error: "Invalid task deadline date." });
      }
      cleanDeadline = deadline;
    }

    const { rows } = await query(
      `INSERT INTO tasks (project_id, title, description, status, deadline)
       VALUES ($1, $2, $3, 'Pending', $4) RETURNING *`,
      [projectId, title, description || null, cleanDeadline]
    );
    return res.status(201).json({ ok: true, task: rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.patch("/:projectId/tasks/:taskId/status", requireAuth, requirePhoneVerified, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const taskId = Number(req.params.taskId);

    const { rows: projRows } = await query("SELECT * FROM projects WHERE id = $1", [projectId]);
    const project = projRows[0];
    if (!project) return res.status(404).json({ error: "Project not found." });

    if (req.user.role === "teacher") {
      if (project.teacher_id !== req.user.id) return res.status(403).json({ error: "Access denied." });
    } else if (!(await isStudentAssigned(projectId, req.user.id))) {
      return res.status(403).json({ error: "Access denied." });
    }

    const newStatus = String(req.body?.status || "").trim();
    if (!VALID_TASK_STATUSES.includes(newStatus)) {
      return res.status(400).json({ error: "Invalid task status." });
    }

    const { rows } = await query(
      "UPDATE tasks SET status = $1 WHERE id = $2 AND project_id = $3 RETURNING *",
      [newStatus, taskId, projectId]
    );
    if (rows.length === 0) return res.status(404).json({ error: "Task not found." });

    return res.json({ ok: true, task: rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.post("/:projectId/feedback", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getOwnedProjectOr403(projectId, req.user.id);
    if (!project) return res.status(errorStatus).json({ error });

    const studentId = Number(req.body?.student_id);
    const comments = String(req.body?.comments || "").trim();
    const decision = String(req.body?.decision || "Comment").trim();

    if (!Number.isInteger(studentId) || !(await isStudentAssigned(projectId, studentId))) {
      return res.status(400).json({ error: "Selected student is not assigned to this project." });
    }
    if (comments.length < 3) {
      return res.status(400).json({ error: "Feedback comments are required (at least 3 characters)." });
    }
    if (!VALID_FEEDBACK_DECISIONS.includes(decision)) {
      return res.status(400).json({ error: "Invalid evaluation decision." });
    }

    const feedback = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO feedback (project_id, teacher_id, student_id, comments, decision)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [projectId, req.user.id, studentId, comments, decision]
      );

      if (decision === "Approved") {
        await client.query(
          "UPDATE projects SET evaluation_status = 'Approved', project_status = 'Completed' WHERE id = $1",
          [projectId]
        );
      } else if (decision === "Rejected") {
        await client.query(
          `UPDATE projects
           SET evaluation_status = 'Rejected',
               project_status = CASE WHEN project_status = 'Completed' THEN 'Active' ELSE project_status END
           WHERE id = $1`,
          [projectId]
        );
      }
      return rows[0];
    });

    return res.status(201).json({ ok: true, message: "Feedback and evaluation saved.", feedback });
  } catch (err) {
    return next(err);
  }
});

export default router;
