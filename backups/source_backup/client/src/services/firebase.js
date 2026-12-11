import { initializeApp, getApps } from "firebase/app";
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
} from "firebase/auth";

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "",
};

export function isFirebaseWebReady() {
  const required = ["apiKey", "authDomain", "projectId", "appId"];
  return required.every((k) => {
    const val = (firebaseConfig[k] || "").trim();
    return Boolean(val) && !val.startsWith("your-");
  });
}

export function getFirebaseAuth() {
  const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  return getAuth(app);
}

export async function sendFreshPhoneOtp(phoneNumber, recaptchaContainerId) {
  const auth = getFirebaseAuth();
  await signOut(auth).catch(() => {});
  const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, { size: "normal" });
  try {
    const confirmationResult = await signInWithPhoneNumber(auth, phoneNumber, verifier);
    return { confirmationResult, verifier };
  } catch (err) {
    verifier.clear();
    throw err;
  }
}

export async function confirmPhoneOtpAndGetToken(confirmationResult, code) {
  const credential = await confirmationResult.confirm(code);
  return credential.user.getIdToken(true);
}
