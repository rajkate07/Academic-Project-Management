import crypto from "crypto";
import { config } from "../config/env.js";
import { query } from "../config/db.js";
import { rateLimiter } from "../middleware/rateLimit.js";
import { AppError } from "../utils/security.js";
import { verifyFirebaseIdToken } from "./firebaseService.js";

function hashNonce(rawNonce) {
  return crypto.createHash("sha256").update(rawNonce).digest("hex");
}

function enforceOtpRateLimit(studentId, action) {
  const key = `otp:${action}:${studentId}`;
  const { allowed, retryAfter } = rateLimiter.checkAndRecord(
    key,
    config.otpRateLimitMax,
    config.otpRateLimitWindowSeconds
  );
  if (!allowed) {
    throw new AppError(
      `Too many OTP verification attempts. Please try again in ${retryAfter} seconds.`,
      429
    );
  }
}

export async function verifyFirstLoginPhone(student, idToken) {
  if (student.role !== "student") {
    throw new AppError("Only student accounts require mobile OTP verification.", 403);
  }

  enforceOtpRateLimit(student.id, "first_login");
  const claims = await verifyFirebaseIdToken(idToken);

  if (claims.phone_number !== student.mobile_number) {
    throw new AppError(
      "Verified mobile number does not match the registered student mobile number.",
      403
    );
  }

  const nowEpoch = Date.now() / 1000;
  if (nowEpoch - claims.auth_time > config.otpFreshnessSeconds) {
    throw new AppError(
      "OTP verification has expired. Please request a fresh OTP and try again.",
      400
    );
  }

  const { rows: conflicts } = await query(
    "SELECT id FROM users WHERE firebase_uid = $1 AND id <> $2",
    [claims.uid, student.id]
  );
  if (conflicts.length > 0) {
    throw new AppError("This Firebase phone account is already linked to another user.", 409);
  }

  await query(
    "UPDATE users SET phone_verified = TRUE, firebase_uid = $1 WHERE id = $2",
    [claims.uid, student.id]
  );

  return claims;
}

export async function isStudentAssigned(projectId, studentId) {
  const { rows } = await query(
    "SELECT id FROM project_members WHERE project_id = $1 AND student_id = $2",
    [projectId, studentId]
  );
  return rows.length > 0;
}

export async function issueUpdateChallenge(student, projectId) {
  if (student.role !== "student") {
    throw new AppError("Only students can request progress update challenges.", 403);
  }
  if (!student.phone_verified) {
    throw new AppError("First-login phone verification must be completed first.", 403);
  }
  if (!(await isStudentAssigned(projectId, student.id))) {
    throw new AppError("You are not assigned to this project.", 403);
  }

  enforceOtpRateLimit(student.id, `challenge:${projectId}`);

  const rawNonce = crypto.randomBytes(32).toString("base64url");
  const nonceHash = hashNonce(rawNonce);
  const nowMs = Date.now();
  const expiresAtMs = nowMs + config.otpChallengeTtlSeconds * 1000;
  const expiresAt = new Date(expiresAtMs);

  await query(
    `INSERT INTO update_challenges (student_id, project_id, nonce_hash, purpose, expires_at_epoch, created_at_epoch)
     VALUES ($1, $2, $3, 'progress_update', $4, $5)`,
    [student.id, projectId, nonceHash, expiresAtMs, nowMs]
  );

  return { rawNonce, expiresAt };
}

export async function verifyAndConsumeUpdateOtp(client, student, projectId, rawNonce, idToken) {
  if (student.role !== "student") {
    throw new AppError("Only students can submit progress updates.", 403);
  }
  if (!student.phone_verified) {
    throw new AppError("Complete first-login phone verification first.", 403);
  }
  if (!(await isStudentAssigned(projectId, student.id))) {
    throw new AppError("You are not assigned to this project.", 403);
  }
  if (!rawNonce || typeof rawNonce !== "string") {
    throw new AppError("Missing update verification challenge.", 400);
  }

  enforceOtpRateLimit(student.id, `verify_update:${projectId}`);

  const nonceHash = hashNonce(rawNonce.trim());
  const { rows } = await client.query(
    `SELECT id, created_at_epoch, expires_at_epoch, consumed_at_epoch
     FROM update_challenges
     WHERE nonce_hash = $1 AND student_id = $2 AND project_id = $3 AND purpose = 'progress_update'`,
    [nonceHash, student.id, projectId]
  );
  const challenge = rows[0];

  if (!challenge) {
    throw new AppError("Invalid verification challenge for this student and project.", 400);
  }
  if (challenge.consumed_at_epoch) {
    throw new AppError(
      "This verification challenge has already been used. Please verify with a new OTP.",
      400
    );
  }

  const nowMs = Date.now();
  const expiresMs = Number(challenge.expires_at_epoch);
  if (nowMs > expiresMs) {
    throw new AppError(
      "The update verification challenge has expired. Please request a new OTP.",
      400
    );
  }

  const claims = await verifyFirebaseIdToken(idToken);
  if (claims.phone_number !== student.mobile_number) {
    throw new AppError(
      "Verified mobile number does not match your registered student number.",
      403
    );
  }

  const nowEpoch = nowMs / 1000;
  const challengeCreatedEpoch = Number(challenge.created_at_epoch) / 1000;

  if (nowEpoch - claims.auth_time > config.otpFreshnessSeconds) {
    throw new AppError(
      "OTP authentication is too old. Please complete a fresh OTP verification for this update.",
      400
    );
  }

  if (claims.auth_time < challengeCreatedEpoch - 5) {
    throw new AppError(
      "A new OTP verification is required after starting this update. Previous tokens cannot be reused.",
      400
    );
  }

  await client.query(
    "UPDATE update_challenges SET consumed_at_epoch = $1 WHERE id = $2",
    [nowMs, challenge.id]
  );

  return challenge;
}
