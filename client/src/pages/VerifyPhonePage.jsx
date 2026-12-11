import { useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Layout } from "../components/Layout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest } from "../services/api.js";
import {
  confirmPhoneOtpAndGetToken,
  isFirebaseWebReady,
  sendFreshPhoneOtp,
} from "../services/firebase.js";

export function VerifyPhonePage() {
  const { user, firebaseAdminReady, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmationRef = useRef(null);
  const verifierRef = useRef(null);

  if (!user) return <Navigate to="/login" replace />;
  if (user.role === "teacher") return <Navigate to="/teacher/dashboard" replace />;
  if (user.phone_verified) return <Navigate to="/student/dashboard" replace />;

  const webReady = isFirebaseWebReady();

  const handleSendOtp = async () => {
    setBusy(true);
    setStatus({ level: "info", text: "Initializing reCAPTCHA and sending OTP..." });
    try {
      if (verifierRef.current) {
        verifierRef.current.clear();
        verifierRef.current = null;
      }
      const { confirmationResult, verifier } = await sendFreshPhoneOtp(
        user.mobile_number,
        "recaptcha-first-login"
      );
      confirmationRef.current = confirmationResult;
      verifierRef.current = verifier;
      setOtpSent(true);
      setStatus({
        level: "success",
        text: `OTP sent to ${user.mobile_number}. Enter the 6-digit code below.`,
      });
    } catch (err) {
      setStatus({ level: "danger", text: `Failed to send OTP: ${err.message}` });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setStatus({ level: "warning", text: "Please enter a valid 6-digit OTP code." });
      return;
    }
    if (!confirmationRef.current) {
      setStatus({ level: "warning", text: "Please request an OTP first." });
      return;
    }
    setBusy(true);
    setStatus({ level: "info", text: "Verifying OTP with Firebase and server..." });
    try {
      const idToken = await confirmPhoneOtpAndGetToken(confirmationRef.current, otpCode.trim());
      await apiRequest("/api/auth/verify-first-phone", {
        method: "POST",
        body: JSON.stringify({ idToken }),
      });
      await refreshUser();
      navigate("/student/dashboard");
    } catch (err) {
      setStatus({ level: "danger", text: `Verification failed: ${err.message}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Layout title="First-Login Mobile Verification">
      <div className="card" style={{ maxWidth: 640 }}>
        <div className="card-header">
          <h2 className="card-title">Verify Your Registered Mobile Number</h2>
          <span className="badge badge-warning">Required on First Login</span>
        </div>

        <p>
          Before accessing your assigned projects, verify your registered mobile number via Firebase
          Phone OTP: <strong>{user.mobile_number}</strong>
        </p>

        {(!webReady || !firebaseAdminReady) && (
          <div className="alert alert-warning">
            <strong>Firebase Configuration Pending:</strong>{" "}
            {!webReady && "Configure VITE_FIREBASE_* keys in client/.env. "}
            {!firebaseAdminReady && "Place server/firebase-service-account.json."}
          </div>
        )}

        {status && <div className={`alert alert-${status.level}`}>{status.text}</div>}

        <div id="recaptcha-first-login" className="mb-2" />

        {!otpSent && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!webReady || busy}
            onClick={handleSendOtp}
          >
            {busy ? "Sending..." : `Send OTP to ${user.mobile_number}`}
          </button>
        )}

        {otpSent && (
          <div className="mt-2">
            <div className="form-group">
              <label className="form-label" htmlFor="otpCode">
                Enter 6-digit OTP
              </label>
              <input
                id="otpCode"
                type="text"
                maxLength={6}
                className="form-control"
                placeholder="Enter 6-digit SMS code"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-success"
              disabled={busy}
              onClick={handleVerifyOtp}
            >
              {busy ? "Verifying..." : "Verify OTP & Continue"}
            </button>
          </div>
        )}
      </div>
    </Layout>
  );
}
