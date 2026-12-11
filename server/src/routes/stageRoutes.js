import fs from "fs";
import express from "express";
import { v4 as uuidv4 } from "uuid";
import { config } from "../config/env.js";
import { query, withTransaction } from "../config/db.js";
import {
  requireAuth,
  requirePhoneVerified,
  requireStudent,
  requireTeacher,
} from "../middleware/auth.js";
import { createUploadMiddleware } from "../middleware/upload.js";
import { logAudit } from "../services/auditService.js";
import { isStudentAssigned, verifyAndConsumeUpdateOtp } from "../services/otpService.js";
import { applyDefaultStagesForProject } from "../services/stageService.js";
import { resolveSafeUploadPath, validateFileBuffer } from "../utils/security.js";

const router = express.Router();

const STUDENT_STAGE_STATUSES = ["In Progress", "Submitted for Review"];
const FACULTY_REVIEW_DECISIONS = ["Approved", "Changes Requested", "Rejected"];

async function getTeacherProjectOr403(projectId, user) {
  const { rows } = await query("SELECT * FROM projects WHERE id = $1", [projectId]);
  const project = rows[0];
  if (!project) return { errorStatus: 404, error: "Project not found." };
  if (user.role !== "admin" && project.teacher_id !== user.id) {
    return { errorStatus: 403, error: "Access denied." };
  }
  return { project };
}

/* ============================================================================
 * FACULTY / TEACHER STAGE MANAGEMENT & REVIEW ROUTES
 * ========================================================================== */

router.get("/project/:projectId", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getTeacherProjectOr403(projectId, req.user);
    if (!project) return res.status(errorStatus).json({ error });

    const { rows: stages } = await query(
      `SELECT * FROM project_stages WHERE project_id = $1 ORDER BY stage_order ASC, id ASC`,
      [projectId]
    );

    const { rows: assignedStudents } = await query(
      `SELECT u.id, u.full_name, u.roll_number, u.email
       FROM project_members pm
       JOIN users u ON u.id = pm.student_id
       WHERE pm.project_id = $1
       ORDER BY u.full_name ASC`,
      [projectId]
    );

    const { rows: progressRows } = await query(
      `SELECT ssp.*
       FROM student_stage_progress ssp
       JOIN project_stages ps ON ps.id = ssp.project_stage_id
       WHERE ps.project_id = $1`,
      [projectId]
    );

    const { rows: submissions } = await query(
      `SELECT ss.*, ps.stage_name, ps.stage_order,
              u.full_name AS student_name, u.roll_number,
              rev.full_name AS reviewer_name,
              ssf.id AS file_id, ssf.original_filename, ssf.file_size, ssf.mime_type
       FROM stage_submissions ss
       JOIN project_stages ps ON ps.id = ss.project_stage_id
       JOIN users u ON u.id = ss.student_id
       LEFT JOIN users rev ON rev.id = ss.reviewed_by
       LEFT JOIN stage_submission_files ssf ON ssf.submission_id = ss.id
       WHERE ps.project_id = $1
       ORDER BY ss.submitted_at DESC, ss.id DESC`,
      [projectId]
    );

    const progressMap = {};
    for (const r of progressRows) {
      progressMap[`${r.project_stage_id}:${r.student_id}`] = r;
    }

    const activeStages = stages.filter((s) => Boolean(s.is_active));
    const pendingReviewCount = submissions.filter((s) => s.status === "Submitted for Review").length;
    const approvedCount = submissions.filter((s) => s.status === "Approved").length;
    const changesRequestedCount = submissions.filter(
      (s) => s.status === "Changes Requested" || s.status === "Rejected"
    ).length;

    return res.json({
      project,
      stages,
      assigned_students: assignedStudents,
      progress_map: progressMap,
      submissions,
      summary: {
        total_stages: stages.length,
        active_stages: activeStages.length,
        pending_review_count: pendingReviewCount,
        approved_count: approvedCount,
        changes_requested_count: changesRequestedCount,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/project/:projectId/apply-defaults", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getTeacherProjectOr403(projectId, req.user);
    if (!project) return res.status(errorStatus).json({ error });

    const result = await applyDefaultStagesForProject(projectId);
    if (result.alreadyExisted) {
      return res.status(409).json({
        error: "This project already has development stages configured.",
      });
    }

    return res.status(201).json({
      ok: true,
      message: `Applied ${result.created} default academic development stages.`,
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/project/:projectId", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getTeacherProjectOr403(projectId, req.user);
    if (!project) return res.status(errorStatus).json({ error });

    const stageName = String(req.body?.stage_name || "").trim();
    const description = String(req.body?.description || "").trim();
    if (!stageName || stageName.length < 2) {
      return res.status(400).json({ error: "Stage name is required (at least 2 characters)." });
    }

    const { rows: maxRows } = await query(
      "SELECT COALESCE(MAX(stage_order), 0) AS max_ord FROM project_stages WHERE project_id = $1",
      [projectId]
    );
    const nextOrder = Number(maxRows[0]?.max_ord || 0) + 1;

    const { rows } = await query(
      `INSERT INTO project_stages (project_id, stage_name, description, stage_order, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING *`,
      [projectId, stageName, description || null, nextOrder]
    );

    return res.status(201).json({
      ok: true,
      message: `Stage '${stageName}' added.`,
      stage: rows[0],
    });
  } catch (err) {
    return next(err);
  }
});

router.put("/project/:projectId/reorder", requireTeacher, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { project, errorStatus, error } = await getTeacherProjectOr403(projectId, req.user);
    if (!project) return res.status(errorStatus).json({ error });

    const stageIds = Array.isArray(req.body?.stage_ids)
      ? req.body.stage_ids.map((id) => Number(id)).filter((n) => Number.isInteger(n))
      : [];

    if (stageIds.length === 0) {
      return res.status(400).json({ error: "stage_ids array is required." });
    }

    await withTransaction(async (client) => {
      for (let i = 0; i < stageIds.length; i += 1) {
        await client.query(
          "UPDATE project_stages SET stage_order = $1 WHERE id = $2 AND project_id = $3",
          [i + 1, stageIds[i], projectId]
        );
      }
    });

    return res.json({ ok: true, message: "Stage order updated." });
  } catch (err) {
    return next(err);
  }
});

router.put("/:stageId", requireTeacher, async (req, res, next) => {
  try {
    const stageId = Number(req.params.stageId);
    const { rows: stageRows } = await query(
      `SELECT ps.*, p.teacher_id
       FROM project_stages ps
       JOIN projects p ON p.id = ps.project_id
       WHERE ps.id = $1`,
      [stageId]
    );
    const stage = stageRows[0];
    if (!stage) return res.status(404).json({ error: "Stage not found." });
    if (req.user.role !== "admin" && stage.teacher_id !== req.user.id) {
      return res.status(403).json({ error: "Access denied." });
    }

    const stageName = String(req.body?.stage_name ?? stage.stage_name).trim();
    const description =
      req.body?.description !== undefined ? String(req.body.description || "").trim() : stage.description;
    const isActive =
      req.body?.is_active !== undefined ? Boolean(req.body.is_active) : Boolean(stage.is_active);

    if (!stageName || stageName.length < 2) {
      return res.status(400).json({ error: "Stage name must be at least 2 characters." });
    }

    const { rows } = await query(
      `UPDATE project_stages
       SET stage_name = $1, description = $2, is_active = $3
       WHERE id = $4
       RETURNING *`,
      [stageName, description || null, isActive, stageId]
    );

    return res.json({ ok: true, message: "Stage updated.", stage: rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.delete("/:stageId", requireTeacher, async (req, res, next) => {
  try {
    const stageId = Number(req.params.stageId);
    const { rows: stageRows } = await query(
      `SELECT ps.*, p.teacher_id
       FROM project_stages ps
       JOIN projects p ON p.id = ps.project_id
       WHERE ps.id = $1`,
      [stageId]
    );
    const stage = stageRows[0];
    if (!stage) return res.status(404).json({ error: "Stage not found." });
    if (req.user.role !== "admin" && stage.teacher_id !== req.user.id) {
      return res.status(403).json({ error: "Access denied." });
    }

    const { rows: subRows } = await query(
      "SELECT id FROM stage_submissions WHERE project_stage_id = $1 LIMIT 1",
      [stageId]
    );
    if (subRows.length > 0) {
      return res.status(409).json({
        error:
          "Cannot delete this stage because students already have submission history for it. You can deactivate it instead.",
      });
    }

    await query("DELETE FROM project_stages WHERE id = $1", [stageId]);
    return res.json({ ok: true, message: `Stage '${stage.stage_name}' deleted.` });
  } catch (err) {
    return next(err);
  }
});

router.post("/submissions/:submissionId/review", requireTeacher, async (req, res, next) => {
  try {
    const submissionId = Number(req.params.submissionId);
    const decision = String(req.body?.decision || "").trim();
    const feedback = String(req.body?.faculty_feedback || "").trim();

    if (!FACULTY_REVIEW_DECISIONS.includes(decision)) {
      return res.status(400).json({
        error: `Invalid decision. Allowed: ${FACULTY_REVIEW_DECISIONS.join(", ")}.`,
      });
    }
    if ((decision === "Changes Requested" || decision === "Rejected") && feedback.length < 3) {
      return res.status(400).json({
        error: "Faculty feedback is required when requesting changes or rejecting a submission.",
      });
    }

    const { rows: subRows } = await query(
      `SELECT ss.*, ps.project_id, ps.stage_name, p.teacher_id
       FROM stage_submissions ss
       JOIN project_stages ps ON ps.id = ss.project_stage_id
       JOIN projects p ON p.id = ps.project_id
       WHERE ss.id = $1`,
      [submissionId]
    );
    const submission = subRows[0];
    if (!submission) return res.status(404).json({ error: "Submission not found." });
    if (req.user.role !== "admin" && submission.teacher_id !== req.user.id) {
      return res.status(403).json({ error: "Access denied." });
    }

    const progressStatus = decision === "Approved" ? "Approved" : "Changes Requested";

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE stage_submissions
         SET status = $1, reviewed_at = CURRENT_TIMESTAMP, reviewed_by = $2, faculty_feedback = $3
         WHERE id = $4`,
        [decision, req.user.id, feedback || null, submissionId]
      );

      const { rows: sspRows } = await client.query(
        `SELECT id, current_status FROM student_stage_progress
         WHERE project_stage_id = $1 AND student_id = $2`,
        [submission.project_stage_id, submission.student_id]
      );
      const prevStatus = sspRows[0]?.current_status || submission.status;

      if (sspRows.length > 0) {
        await client.query(
          `UPDATE student_stage_progress
           SET current_status = $1, latest_submission_id = $2
           WHERE id = $3`,
          [progressStatus, submissionId, sspRows[0].id]
        );
      } else {
        await client.query(
          `INSERT INTO student_stage_progress (project_stage_id, student_id, current_status, latest_submission_id)
           VALUES ($1, $2, $3, $4)`,
          [submission.project_stage_id, submission.student_id, progressStatus, submissionId]
        );
      }

      await client.query(
        `INSERT INTO stage_status_history (project_stage_id, student_id, submission_id, previous_status, new_status, changed_by, remarks)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          submission.project_stage_id,
          submission.student_id,
          submissionId,
          prevStatus,
          progressStatus,
          req.user.id,
          feedback || `Faculty marked submission as ${decision}`,
        ]
      );

      // Auto-calculate student & official project progress when a stage is Approved
      if (decision === "Approved") {
        const { rows: totalRows } = await client.query(
          `SELECT COUNT(*) AS cnt FROM project_stages WHERE project_id = $1 AND is_active = TRUE`,
          [submission.project_id]
        );
        const { rows: approvedRows } = await client.query(
          `SELECT COUNT(DISTINCT ssp.project_stage_id) AS cnt
           FROM student_stage_progress ssp
           JOIN project_stages ps ON ps.id = ssp.project_stage_id
           WHERE ps.project_id = $1 AND ps.is_active = TRUE AND ssp.student_id = $2 AND ssp.current_status = 'Approved'`,
          [submission.project_id, submission.student_id]
        );
        const totalActive = Number(totalRows[0]?.cnt || 0);
        const approvedCount = Number(approvedRows[0]?.cnt || 0);
        const autoProgress = totalActive > 0 ? Math.min(100, Math.round((approvedCount / totalActive) * 100)) : 0;

        await client.query(
          `INSERT INTO progress_updates (project_id, student_id, progress, status, remarks, request_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            submission.project_id,
            submission.student_id,
            autoProgress,
            autoProgress === 100 ? "Completed" : "In Progress",
            `Auto-updated after faculty approved stage: ${submission.stage_name}`,
            `stage-auto-${submissionId}-${Date.now()}`,
          ]
        );

        await client.query(
          `UPDATE projects SET overall_progress = $1 WHERE id = $2`,
          [autoProgress, submission.project_id]
        );
      }
    });

    await logAudit({
      actorId: req.user.id,
      action: `stage_submission_${decision.toLowerCase().replace(/\s+/g, "_")}`,
      targetType: "stage_submission",
      targetId: submissionId,
      details: { stage_name: submission.stage_name, student_id: submission.student_id },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: `Submission marked as ${decision}.`,
      decision,
      current_status: progressStatus,
    });
  } catch (err) {
    return next(err);
  }
});

/* ============================================================================
 * STUDENT STAGE TRACKING & OTP-VERIFIED SUBMISSION ROUTES
 * ========================================================================== */

router.get("/student/project/:projectId", requireStudent, requirePhoneVerified, async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const { rows: projRows } = await query("SELECT * FROM projects WHERE id = $1", [projectId]);
    const project = projRows[0];
    if (!project) return res.status(404).json({ error: "Project not found." });

    if (!(await isStudentAssigned(projectId, req.user.id))) {
      return res.status(403).json({ error: "Access denied: You are not assigned to this project." });
    }

    const { rows: stages } = await query(
      `SELECT * FROM project_stages
       WHERE project_id = $1 AND is_active = TRUE
       ORDER BY stage_order ASC, id ASC`,
      [projectId]
    );

    const { rows: progressRows } = await query(
      `SELECT ssp.*
       FROM student_stage_progress ssp
       JOIN project_stages ps ON ps.id = ssp.project_stage_id
       WHERE ps.project_id = $1 AND ssp.student_id = $2`,
      [projectId, req.user.id]
    );

    const { rows: submissions } = await query(
      `SELECT ss.*, ps.stage_name,
              rev.full_name AS reviewer_name,
              ssf.id AS file_id, ssf.original_filename, ssf.file_size
       FROM stage_submissions ss
       JOIN project_stages ps ON ps.id = ss.project_stage_id
       LEFT JOIN users rev ON rev.id = ss.reviewed_by
       LEFT JOIN stage_submission_files ssf ON ssf.submission_id = ss.id
       WHERE ps.project_id = $1 AND ss.student_id = $2
       ORDER BY ss.submitted_at DESC, ss.id DESC`,
      [projectId, req.user.id]
    );

    const progressByStage = new Map(progressRows.map((p) => [p.project_stage_id, p]));
    const subsByStage = new Map();
    for (const sub of submissions) {
      if (!subsByStage.has(sub.project_stage_id)) {
        subsByStage.set(sub.project_stage_id, []);
      }
      subsByStage.get(sub.project_stage_id).push(sub);
    }

    const enrichedStages = stages.map((st) => {
      const prog = progressByStage.get(st.id);
      const stSubs = subsByStage.get(st.id) || [];
      return {
        ...st,
        current_status: prog?.current_status || "Not Started",
        latest_submission: stSubs[0] || null,
        submissions: stSubs,
      };
    });

    return res.json({
      project,
      stages: enrichedStages,
      max_upload_mb: config.maxUploadMb,
      freshness_seconds: config.otpFreshnessSeconds,
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/student/project/:projectId/submit",
  requireStudent,
  requirePhoneVerified,
  (req, res, next) => {
    const upload = createUploadMiddleware(config.maxUploadBytes).single("file");
    upload(req, res, (err) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            error: `File exceeds maximum allowed size of ${config.maxUploadMb} MB.`,
          });
        }
        return res.status(400).json({ error: err.message || "File upload error." });
      }
      return next();
    });
  },
  async (req, res, next) => {
    try {
      const projectId = Number(req.params.projectId);
      const stageId = Number(req.body?.project_stage_id);
      const status = String(req.body?.status || "").trim();
      const remarks = String(req.body?.remarks || "").trim();
      const challengeNonce = String(req.body?.challenge_nonce || "").trim();
      const idToken = String(req.body?.idToken || "").trim();

      const { rows: projRows } = await query("SELECT id FROM projects WHERE id = $1", [projectId]);
      if (projRows.length === 0) return res.status(404).json({ error: "Project not found." });

      if (!(await isStudentAssigned(projectId, req.user.id))) {
        return res.status(403).json({ error: "You are not assigned to this project." });
      }

      const { rows: stageRows } = await query(
        "SELECT * FROM project_stages WHERE id = $1 AND project_id = $2",
        [stageId, projectId]
      );
      const stage = stageRows[0];
      if (!stage || !stage.is_active) {
        return res.status(404).json({ error: "Active development stage not found for this project." });
      }

      if (!STUDENT_STAGE_STATUSES.includes(status)) {
        return res.status(400).json({
          error: `Invalid stage status. Allowed: ${STUDENT_STAGE_STATUSES.join(", ")}.`,
        });
      }

      // Prevent student from modifying an already Approved stage
      const { rows: existingProg } = await query(
        `SELECT id, current_status FROM student_stage_progress
         WHERE project_stage_id = $1 AND student_id = $2`,
        [stageId, req.user.id]
      );
      if (existingProg[0]?.current_status === "Approved") {
        return res.status(403).json({
          error: "This stage is already Approved by faculty. Contact your faculty guide to reopen it.",
        });
      }

      // Validate optional file BEFORE entering OTP/DB transaction
      let validatedFile = null;
      if (req.file) {
        validatedFile = validateFileBuffer(
          req.file.originalname,
          req.file.buffer,
          config.maxUploadBytes
        );
      }

      const saved = await withTransaction(async (client) => {
        // Fresh Firebase OTP + anti-replay challenge verification
        await verifyAndConsumeUpdateOtp(client, req.user, projectId, challengeNonce, idToken);

        const { rows: verRows } = await client.query(
          `SELECT COALESCE(MAX(submission_version), 0) AS max_ver
           FROM stage_submissions
           WHERE project_stage_id = $1 AND student_id = $2`,
          [stageId, req.user.id]
        );
        const nextVersion = Number(verRows[0]?.max_ver || 0) + 1;

        const { rows: subRows } = await client.query(
          `INSERT INTO stage_submissions (project_stage_id, student_id, submission_version, status, remarks)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [stageId, req.user.id, nextVersion, status, remarks || null]
        );
        const submission = subRows[0];

        if (validatedFile && req.file) {
          fs.mkdirSync(config.uploadDir, { recursive: true });
          const storedFilename = `${uuidv4().replace(/-/g, "")}.${validatedFile.ext}`;
          const destPath = resolveSafeUploadPath(config.uploadDir, storedFilename);
          fs.writeFileSync(destPath, req.file.buffer);

          await client.query(
            `INSERT INTO stage_submission_files (submission_id, original_filename, stored_filename, file_path, file_size, mime_type)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              submission.id,
              validatedFile.originalFilename,
              storedFilename,
              destPath,
              validatedFile.fileSize,
              req.file.mimetype || null,
            ]
          );
        }

        const prevStatus = existingProg[0]?.current_status || "Not Started";
        if (existingProg.length > 0) {
          await client.query(
            `UPDATE student_stage_progress
             SET current_status = $1, latest_submission_id = $2
             WHERE id = $3`,
            [status, submission.id, existingProg[0].id]
          );
        } else {
          await client.query(
            `INSERT INTO student_stage_progress (project_stage_id, student_id, current_status, latest_submission_id)
             VALUES ($1, $2, $3, $4)`,
            [stageId, req.user.id, status, submission.id]
          );
        }

        await client.query(
          `INSERT INTO stage_status_history (project_stage_id, student_id, submission_id, previous_status, new_status, changed_by, remarks)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [stageId, req.user.id, submission.id, prevStatus, status, req.user.id, remarks || null]
        );

        return submission;
      });

      return res.status(201).json({
        ok: true,
        message: `Stage '${stage.stage_name}' updated to '${status}' (Version ${saved.submission_version}).`,
        submission: saved,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/* ============================================================================
 * SECURE STAGE SUBMISSION FILE DOWNLOAD
 * ========================================================================== */

router.get("/files/:fileId/download", requireAuth, requirePhoneVerified, async (req, res, next) => {
  try {
    const fileId = Number(req.params.fileId);
    const { rows } = await query(
      `SELECT ssf.*, ss.student_id, ps.project_id, p.teacher_id
       FROM stage_submission_files ssf
       JOIN stage_submissions ss ON ss.id = ssf.submission_id
       JOIN project_stages ps ON ps.id = ss.project_stage_id
       JOIN projects p ON p.id = ps.project_id
       WHERE ssf.id = $1`,
      [fileId]
    );
    const fileRow = rows[0];
    if (!fileRow) return res.status(404).json({ error: "File not found." });

    let authorized = false;
    if (req.user.role === "admin") {
      authorized = true;
    } else if (req.user.role === "teacher" && fileRow.teacher_id === req.user.id) {
      authorized = true;
    } else if (
      req.user.role === "student" &&
      fileRow.student_id === req.user.id &&
      (await isStudentAssigned(fileRow.project_id, req.user.id))
    ) {
      authorized = true;
    }

    if (!authorized) {
      return res.status(403).json({ error: "Access denied for this file." });
    }

    const diskPath = resolveSafeUploadPath(config.uploadDir, fileRow.stored_filename);
    if (!fs.existsSync(diskPath)) {
      return res.status(404).json({ error: "File no longer exists on server storage." });
    }

    return res.download(diskPath, fileRow.original_filename);
  } catch (err) {
    return next(err);
  }
});

export default router;
