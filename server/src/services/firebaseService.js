import fs from "fs";
import path from "path";
import admin from "firebase-admin";
import { config, SERVER_ROOT } from "../config/env.js";
import { AppError } from "../utils/security.js";

let customTokenVerifier = null;

export function setTokenVerifierForTesting(fn) {
  customTokenVerifier = fn;
}

function getServiceAccountPath() {
  const raw = (config.firebaseServiceAccountPath || "").trim();
  if (!raw) return null;
  const resolved = path.isAbsolute(raw) ? raw : path.resolve(SERVER_ROOT, raw);
  return fs.existsSync(resolved) ? resolved : null;
}

export function isFirebaseAdminConfigured() {
  return getServiceAccountPath() !== null;
}

function ensureFirebaseApp() {
  if (admin.apps.length > 0) {
    return admin.apps[0];
  }
  const saPath = getServiceAccountPath();
  if (!saPath) {
    throw new AppError(
      "Firebase Admin SDK is not configured. Place your service-account JSON at server/firebase-service-account.json.",
      500
    );
  }
  const serviceAccount = JSON.parse(fs.readFileSync(saPath, "utf8"));
  return admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: config.firebaseProjectId || serviceAccount.project_id,
  });
}

export async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== "string") {
    throw new AppError("Missing Firebase ID token.", 400);
  }

  let decoded;
  if (customTokenVerifier) {
    decoded = await customTokenVerifier(idToken.trim());
  } else {
    const fbApp = ensureFirebaseApp();
    try {
      decoded = await admin.auth(fbApp).verifyIdToken(idToken.trim());
    } catch (err) {
      const code = err?.code || "";
      if (code === "auth/id-token-expired") {
        throw new AppError("Firebase verification token has expired. Please request a new OTP.", 400);
      }
      if (code === "auth/id-token-revoked") {
        throw new AppError("Firebase token has been revoked.", 400);
      }
      const detail = config.nodeEnv === "development" && err?.message ? ` (${err.message})` : "";
      throw new AppError(`Invalid Firebase verification token${detail}.`, 400);
    }
  }

  const uid = decoded?.uid || decoded?.sub;
  const phoneNumber = decoded?.phone_number;
  const authTime = decoded?.auth_time;

  if (!uid) {
    throw new AppError("Firebase token is missing user identifier.", 400);
  }
  if (!phoneNumber) {
    throw new AppError("Firebase token does not contain a verified phone number.", 400);
  }
  if (typeof authTime !== "number" || Number.isNaN(authTime)) {
    throw new AppError("Firebase token is missing authentication timestamp (auth_time).", 400);
  }

  return { ...decoded, uid, phone_number: phoneNumber, auth_time: authTime };
}
