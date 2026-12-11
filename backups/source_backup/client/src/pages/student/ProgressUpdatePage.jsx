import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { apiRequest } from "../../services/api.js";
import {
  confirmPhoneOtpAndGetToken,
  isFirebaseWebReady,
  sendFreshPhoneOtp,
} from "../../services/firebase.js";

const ALLOWED_STATUSES = ["Not Started", "In Progress", "Submitted", "Under Review"];

export function ProgressUpdatePage() {
  const { projectId } = useParams();
  const { user, firebaseAdminReady } = useAuth();
  const navigate = useNavigate();

  const [project, setProject] = useState(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("In Progress");
  const [remarks, setRemarks] = useState("");
  const [freshnessSeconds, setFreshnessSeconds] = useState(120);
  const [notice, setNotice] = useState(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [busy, setBusy] = useState(false);

  const challengeNonceRef = useRef("");
  const confirmationRef = useRef(null);
  const verifierRef = useRef(null);

  useEffect(() => {
    apiRequest(`/api/student/projects/${projectId}`)
      .then((data) => {
        setProject(data.project);
        setFreshnessSeconds(data.freshness_seconds || 120);
        if (data.latest_update) {
          setProgress(data.latest_update.progress);
          if (ALLOWED_STATUSES.includes(data.latest_update.status)) {
            setStatus(data.latest_update.status);
          }
        }
      })
      .catch((err) => setNotice({ level: "danger", text: err.message }));
  }, [projectId]);

  const webReady = isFirebaseWebReady();

  const handleRequestOtp = async () => {
    const pct = Number(progress);
    if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
      setNotice({ level: "danger", text: "Progress percentage must be a whole number from 0 to 100." });
      return;
    }
    if (remarks.trim().length < 5) {
      setNotice({ level: "danger", text: "Please enter at least 5 characters of progress remarks." });
      return;
    }

    setBusy(true);
    setNotice({ level: "info", text: "Requesting one-time server challenge and sending fresh OTP..." });
    try {
      const challenge = await apiRequest(`/api/student/projects/${projectId}/otp-challenge`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      challengeNonceRef.current = challenge.challenge_nonce;

      if (verifierRef.current) {
        verifierRef.current.clear();
        verifierRef.current = null;
      }
      const { confirmationResult, verifier } = await sendFreshPhoneOtp(
        user.mobile_number,
        "recaptcha-progress-update"
      );
      confirmationRef.current = confirmationResult;
      verifierRef.current = verifier;
      setOtpSent(true);
      setNotice({
        level: "success",
        text: `Fresh OTP sent to ${user.mobile_number}. Enter the code below to save your progress update.`,
      });
    } catch (err) {
      setNotice({ level: "danger", text: `Could not start OTP verification: ${err.message}` });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAndSubmit = async () => {
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setNotice({ level: "warning", text: "Please enter the 6-digit OTP code." });
      return;
    }
    if (!confirmationRef.current || !challengeNonceRef.current) {
      setNotice({ level: "warning", text: "Please request a fresh OTP verification first." });
      return;
    }

    setBusy(true);
    setNotice({ level: "info", text: "Verifying fresh OTP and saving progress update..." });
    try {
      const idToken = await confirmPhoneOtpAndGetToken(confirmationRef.current, otpCode.trim());
      await apiRequest(`/api/student/projects/${projectId}/progress`, {
        method: "POST",
        body: JSON.stringify({
          progress: Number(progress),
          status,
          remarks: remarks.trim(),
          challenge_nonce: challengeNonceRef.current,
          idToken,
          request_id: crypto.randomUUID(),
        }),
      });
      navigate(`/student/projects/${projectId}`);
    } catch (err) {
      setNotice({ level: "danger", text: `Update failed: ${err.message}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Layout title={`Submit Progress Update ${project ? `(${project.project_code})` : ""}`}>
      <div className="card" style={{ maxWidth: 720 }}>
        <div className="card-header">
          <div>
            <h2 className="card-title">{project?.title || "Loading project..."}</h2>
            <span className="text-muted">
              Registered Phone for OTP: <strong>{user?.mobile_number}</strong>
            </span>
          </div>
          <Link to={`/student/projects/${projectId}`} className="btn btn-secondary btn-sm">
            Back to Project
          </Link>
        </div>

        <div className="alert alert-info">
          <strong>Security Rule:</strong> Every progress or status update requires a fresh Firebase
          Phone OTP verification (valid within {freshnessSeconds} seconds) tied to a one-time server challenge.
        </div>

        {(!webReady || !firebaseAdminReady) && (
          <div className="alert alert-warning">
            Firebase configuration is incomplete. Check client/.env and server/firebase-service-account.json.
          </div>
        )}

        {notice && <div className={`alert alert-${notice.level}`}>{notice.text}</div>}

        <div className="form-group">
          <label className="form-label">Progress Percentage (0 - 100)</label>
          <input
            type="number"
            min={0}
            max={100}
            className="form-control"
            value={progress}
            onChange={(e) => setProgress(e.target.value)}
            required
          />
        </div>

        <div className="form-group">
          <label className="form-label">Project Status</label>
          <select className="form-control" value={status} onChange={(e) => setStatus(e.target.value)}>
            {ALLOWED_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <div className="form-hint">
            Final "Completed" approval is granted by your teacher after reviewing your submission.
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">Progress Remarks</label>
          <textarea
            rows={4}
            className="form-control"
            placeholder="Describe the work completed since your last update..."
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            required
          />
        </div>

        <div id="recaptcha-progress-update" className="mb-2" />

        {!otpSent && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!webReady || busy}
            onClick={handleRequestOtp}
          >
            {busy ? "Sending Fresh OTP..." : "Request Fresh Phone OTP to Submit Update"}
          </button>
        )}

        {otpSent && (
          <div className="mt-2" style={{ borderTop: "1px solid var(--border-color)", paddingTop: "1rem" }}>
            <div className="form-group">
              <label className="form-label">Enter 6-Digit Fresh OTP</label>
              <input
                type="text"
                maxLength={6}
                className="form-control"
                placeholder="6-digit OTP code"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-success"
              disabled={busy}
              onClick={handleConfirmAndSubmit}
            >
              {busy ? "Verifying & Saving..." : "Verify OTP & Save Progress Update"}
            </button>
          </div>
        )}
      </div>
    </Layout>
  );
}
