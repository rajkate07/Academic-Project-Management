import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SERVER_ROOT = path.resolve(__dirname, "..", "..");

dotenv.config({ path: path.join(SERVER_ROOT, ".env") });

const fallbackDevSecret = crypto.randomBytes(32).toString("hex");

export const config = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || "development",
  clientOrigin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
  jwtSecret: process.env.JWT_SECRET || fallbackDevSecret,
  databaseUrl: process.env.DATABASE_URL || "",
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 10),
  get maxUploadBytes() {
    return this.maxUploadMb * 1024 * 1024;
  },
  uploadDir: path.resolve(SERVER_ROOT, process.env.UPLOAD_DIR || "uploads"),
  otpFreshnessSeconds: Number(process.env.OTP_FRESHNESS_SECONDS || 120),
  otpChallengeTtlSeconds: Number(process.env.OTP_CHALLENGE_TTL_SECONDS || 300),
  otpRateLimitMax: Number(process.env.OTP_RATE_LIMIT_MAX_ATTEMPTS || 5),
  otpRateLimitWindowSeconds: Number(process.env.OTP_RATE_LIMIT_WINDOW_SECONDS || 300),
  loginRateLimitMax: Number(process.env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS || 10),
  loginRateLimitWindowSeconds: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_SECONDS || 300),
  firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "",
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID || "",
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE === "true",
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFrom: process.env.SMTP_FROM || "no-reply@apm-system.local",
  passwordResetTtlMinutes: Number(process.env.PASSWORD_RESET_TTL_MINUTES || 15),
};
