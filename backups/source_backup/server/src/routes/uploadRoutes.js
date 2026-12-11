import fs from "fs";
import express from "express";
import { v4 as uuidv4 } from "uuid";
import { config } from "../config/env.js";
import { query } from "../config/db.js";
import { requireAuth, requirePhoneVerified, requireStudent } from "../middleware/auth.js";
import { createUploadMiddleware } from "../middleware/upload.js";
import { isStudentAssigned } from "../services/otpService.js";
import { resolveSafeUploadPath, validateFileBuffer } from "../utils/security.js";

const router = express.Router();

router.post(
  "/projects/:projectId/upload",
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
      const { rows: projRows } = await query("SELECT id FROM projects WHERE id = $1", [projectId]);
      if (projRows.length === 0) return res.status(404).json({ error: "Project not found." });

      if (!(await isStudentAssigned(projectId, req.user.id))) {
        return res.status(403).json({ error: "You are not assigned to this project." });
      }

      if (!req.file) {
        return res.status(400).json({ error: "Please select a file to upload." });
      }

      const { originalFilename, ext, fileSize } = validateFileBuffer(
        req.file.originalname,
        req.file.buffer,
        config.maxUploadBytes
      );

      fs.mkdirSync(config.uploadDir, { recursive: true });
      const storedFilename = `${uuidv4().replace(/-/g, "")}.${ext}`;
      const destPath = resolveSafeUploadPath(config.uploadDir, storedFilename);
      fs.writeFileSync(destPath, req.file.buffer);

      const { rows } = await query(
        `INSERT INTO uploaded_files (project_id, student_id, original_filename, stored_filename, file_path, file_size)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [projectId, req.user.id, originalFilename, storedFilename, destPath, fileSize]
      );

      return res.status(201).json({
        ok: true,
        message: `File '${originalFilename}' uploaded successfully.`,
        file: rows[0],
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.get("/uploads/:fileId/download", requireAuth, requirePhoneVerified, async (req, res, next) => {
  try {
    const fileId = Number(req.params.fileId);
    const { rows } = await query(
      `SELECT uf.*, p.teacher_id
       FROM uploaded_files uf
       JOIN projects p ON p.id = uf.project_id
       WHERE uf.id = $1`,
      [fileId]
    );
    const fileRecord = rows[0];
    if (!fileRecord) return res.status(404).json({ error: "File not found." });

    let authorized = false;
    if (req.user.role === "teacher" && fileRecord.teacher_id === req.user.id) {
      authorized = true;
    } else if (
      req.user.role === "student" &&
      (await isStudentAssigned(fileRecord.project_id, req.user.id))
    ) {
      authorized = true;
    }

    if (!authorized) {
      return res.status(403).json({ error: "Access denied." });
    }

    const safePath = resolveSafeUploadPath(config.uploadDir, fileRecord.stored_filename);
    if (!fs.existsSync(safePath)) {
      return res.status(404).json({ error: "Stored file not found on disk." });
    }

    return res.download(safePath, fileRecord.original_filename);
  } catch (err) {
    return next(err);
  }
});

export default router;
