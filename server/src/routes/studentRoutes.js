import express from "express";
import { v4 as uuidv4 } from "uuid";
import { config } from "../config/env.js";
import { query, withTransaction } from "../config/db.js";
import { requirePhoneVerified, requireStudent } from "../middleware/auth.js";
import {
  isStudentAssigned,
  issueUpdateChallenge,
  verifyAndConsumeUpdateOtp,
} from "../services/otpService.js";

const router = express.Router();

const STUDENT_ALLOWED_STATUSES = ["Not Started", "In Progress", "Submitted", "Under Review"];

router.use(requireStudent, requirePhoneVerified);

router.get("/dashboard", async (req, res, next) => {
  try {
    const { rows: projects } = await query(
      `SELECT p.*, t.full_name AS teacher_name
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       JOIN users t ON t.id = p.teacher_id
       WHERE pm.student_id = $1
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );

    const projectCards = [];
    for (const p of projects) {
      const latestRes = await query(
        `SELECT progress, status, created_at FROM progress_updates
         WHERE project_id = $1 AND student_id = $2
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [p.id, req.user.id]
      );
      const fbRes = await query(
        `SELECT comments, decision, created_at FROM feedback
         WHERE project_id = $1 AND student_id = $2
         ORDER BY created_at DESC LIMIT 1`,
        [p.id, req.user.id]
      );
      const latest = latestRes.rows[0];
      projectCards.push({
        project: p,
        latest_progress: latest ? Number(latest.progress) : 0,
        latest_status: latest ? latest.status : "Not Started",
        latest_feedback: fbRes.rows[0] || null,
      });
    }

    return res.json({ project_cards: projectCards });
  } catch (err) {
    return next(err);
  }
});

router.post("/access-project", async (req, res, next) => {
  try {
    const projectCode = String(req.body?.project_code || "").trim().toUpperCase();
    if (!projectCode) {
      return res.status(400).json({ error: "Please enter your assigned Project ID (e.g. APM-2026-0001)." });
    }

    const { rows } = await query(
      "SELECT id, project_code FROM projects WHERE UPPER(project_code) = $1",
      [projectCode]
    );
    const project = rows[0];
    if (!project) {
      return res.status(404).json({ error: `No project found with Project ID '${projectCode}'.` });
    }

    if (!(await isStudentAssigned(project.id, req.user.id))) {
      return res.status(403).json({
        error: `Access denied: You are not assigned to project '${project.project_code}'.`,
      });
    }

    return res.json({ ok: true, project_id: project.id, project_code: project.project_code });
  } catch (err) {
    return next(err);
  }
});

router.get("/projects/:projectId", async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { rows: projRows } = await query(
      `SELECT p.*, t.full_name AS teacher_name
       FROM projects p JOIN users t ON t.id = p.teacher_id
       WHERE p.id = $1`,
      [projectId]
    );
    const project = projRows[0];
    if (!project) return res.status(404).json({ error: "Project not found." });

    if (!(await isStudentAssigned(projectId, req.user.id))) {
      return res.status(403).json({ error: "Access denied: You are not assigned to this project." });
    }

    const { rows: teamMembers } = await query(
      `SELECT u.id, u.full_name, u.roll_number, u.email, pm.assigned_at, pm.membership_status
       FROM project_members pm
       JOIN users u ON u.id = pm.student_id
       WHERE pm.project_id = $1 AND pm.membership_status = 'active'
       ORDER BY u.full_name ASC`,
      [projectId]
    );

    const { rows: tasks } = await query(
      "SELECT * FROM tasks WHERE project_id = $1 ORDER BY id ASC",
      [projectId]
    );
    const { rows: progressHistory } = await query(
      `SELECT * FROM progress_updates
       WHERE project_id = $1 AND student_id = $2
       ORDER BY created_at DESC, id DESC`,
      [projectId, req.user.id]
    );
    const { rows: uploadedFiles } = await query(
      `SELECT id, original_filename, file_size, uploaded_at
       FROM uploaded_files
       WHERE project_id = $1 AND student_id = $2
       ORDER BY uploaded_at DESC`,
      [projectId, req.user.id]
    );
    const { rows: feedbackItems } = await query(
      `SELECT f.*, u.full_name AS teacher_name
       FROM feedback f JOIN users u ON u.id = f.teacher_id
       WHERE f.project_id = $1 AND f.student_id = $2
       ORDER BY f.created_at DESC`,
      [projectId, req.user.id]
    );

    return res.json({
      project,
      team_members: teamMembers,
      tasks,
      latest_update: progressHistory[0] || null,
      progress_history: progressHistory,
      uploaded_files: uploadedFiles,
      feedback_items: feedbackItems,
      max_upload_mb: config.maxUploadMb,
      freshness_seconds: config.otpFreshnessSeconds,
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/projects/:projectId/otp-challenge", async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { rows } = await query("SELECT id FROM projects WHERE id = $1", [projectId]);
    if (rows.length === 0) return res.status(404).json({ error: "Project not found." });

    const { rawNonce, expiresAt } = await issueUpdateChallenge(req.user, projectId);
    return res.json({
      challenge_nonce: rawNonce,
      expires_at: expiresAt.toISOString(),
      expires_in_seconds: config.otpChallengeTtlSeconds,
      mobile_number: req.user.mobile_number,
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/projects/:projectId/progress", async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { rows: projRows } = await query("SELECT id FROM projects WHERE id = $1", [projectId]);
    if (projRows.length === 0) return res.status(404).json({ error: "Project not found." });

    if (!(await isStudentAssigned(projectId, req.user.id))) {
      return res.status(403).json({ error: "You are not assigned to this project." });
    }

    const rawProgress = req.body?.progress;
    const status = String(req.body?.status || "").trim();
    const remarks = String(req.body?.remarks || "").trim();
    const challengeNonce = String(req.body?.challenge_nonce || "").trim();
    const idToken = String(req.body?.idToken || "").trim();
    const requestId = String(req.body?.request_id || uuidv4()).trim();

    const progressVal = Number(rawProgress);
    if (!Number.isInteger(progressVal) || progressVal < 0 || progressVal > 100) {
      return res.status(400).json({
        error: "Progress percentage must be a whole number between 0 and 100.",
      });
    }
    if (!STUDENT_ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        error: `Invalid status. Allowed values: ${STUDENT_ALLOWED_STATUSES.join(", ")}.`,
      });
    }
    if (remarks.length < 5 || remarks.length > 2000) {
      return res.status(400).json({ error: "Progress remarks must be between 5 and 2000 characters." });
    }
    if (requestId.length > 64) {
      return res.status(400).json({ error: "Invalid request identifier." });
    }

    const dupReq = await query("SELECT id FROM progress_updates WHERE request_id = $1", [requestId]);
    if (dupReq.rows.length > 0) {
      return res.status(409).json({ error: "Duplicate submission detected (request_id already used)." });
    }

    const saved = await withTransaction(async (client) => {
      await verifyAndConsumeUpdateOtp(client, req.user, projectId, challengeNonce, idToken);
      const { rows } = await client.query(
        `INSERT INTO progress_updates (project_id, student_id, progress, status, remarks, request_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [projectId, req.user.id, progressVal, status, remarks, requestId]
      );
      return rows[0];
    });

    return res.status(201).json({
      ok: true,
      message: "Progress update verified and saved.",
      progress_update: saved,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
