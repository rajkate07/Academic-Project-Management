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

const STAGE_STATUS_OPTIONS = ["In Progress", "Submitted for Review"];

export function StageSubmissionPage() {
  const { projectId, stageId } = useParams();
  const { user, firebaseAdminReady } = useAuth();
  const navigate = useNavigate();

  const [project, setProject] = useState(null);
  const [stages, setStages] = useState([]);
  const [selectedStageId, setSelectedStageId] = useState(stageId || "");
  const [status, setStatus] = useState("Submitted for Review");
  const [remarks, setRemarks] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [maxUploadMb, setMaxUploadMb] = useState(10);
  const [freshnessSeconds, setFreshnessSeconds] = useState(120);

  const [notice, setNotice] = useState(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [busy, setBusy] = useState(false);

  const challengeNonceRef = useRef("");
  const confirmationRef = useRef(null);
  const verifierRef = useRef(null);

  useEffect(() => {
    apiRequest(`/api/stages/student/project/${projectId}`)
      .then((res) => {
        setProject(res.project);
        const activeStages = res.stages || [];
        setStages(activeStages);
        setMaxUploadMb(res.max_upload_mb || 10);
        setFreshnessSeconds(res.freshness_seconds || 120);
        if (!stageId && activeStages.length > 0) {
          const firstEditable = activeStages.find((s) => s.current_status !== "Approved") || activeStages[0];
          setSelectedStageId(String(firstEditable.id));
        }
      })
      .catch((err) => setNotice({ level: "danger", text: err.message }));
  }, [projectId, stageId]);

  const webReady = isFirebaseWebReady();
  const currentStage = stages.find((s) => String(s.id) === String(selectedStageId));
  const isAlreadyApproved = currentStage?.current_status === "Approved";

  const handleRequestOtp = async () => {
    if (!selectedStageId) {
      setNotice({ level: "danger", text: "Please select a development stage." });
      return;
    }
    if (isAlreadyApproved) {
      setNotice({
        level: "warning",
        text: "This stage is already Approved by faculty and cannot be modified.",
      });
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
        "recaptcha-stage-submit"
      );
      confirmationRef.current = confirmationResult;
      verifierRef.current = verifier;
      setOtpSent(true);
      setNotice({
        level: "success",
        text: `Fresh OTP sent to ${user.mobile_number}. Enter the 6-digit code below to submit your stage work.`,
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
    setNotice({ level: "info", text: "Verifying fresh OTP and saving stage submission..." });
    try {
      const idToken = await confirmPhoneOtpAndGetToken(confirmationRef.current, otpCode.trim());

      const formData = new FormData();
      formData.append("project_stage_id", selectedStageId);
      formData.append("status", status);
      formData.append("remarks", remarks.trim());
      formData.append("challenge_nonce", challengeNonceRef.current);
      formData.append("idToken", idToken);
      if (selectedFile) {
        formData.append("file", selectedFile);
      }

      await apiRequest(`/api/stages/student/project/${projectId}/submit`, {
        method: "POST",
        body: formData,
      });

      navigate(`/student/projects/${projectId}`);
    } catch (err) {
      setNotice({ level: "danger", text: `Submission failed: ${err.message}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Layout title={`Stage Submission ${project ? `(${project.project_code})` : ""}`}>
      <div className="card" style={{ maxWidth: 740 }}>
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
          <strong>Security Rule:</strong> Every stage status update or work submission requires a fresh
          Firebase Phone OTP verification (valid within {freshnessSeconds} seconds) tied to a one-time server challenge.
        </div>

        {(!webReady || !firebaseAdminReady) && (
          <div className="alert alert-warning">
            Firebase configuration is incomplete. Check client/.env and server/firebase-service-account.json.
          </div>
        )}

        {notice && <div className={`alert alert-${notice.level}`}>{notice.text}</div>}

        <div className="form-group">
          <label className="form-label">Project</label>
          <input
            type="text"
            className="form-control"
            value={project ? `${project.project_code} - ${project.title}` : "Loading..."}
            readOnly
          />
        </div>

        <div className="form-group">
          <label className="form-label">Development Stage *</label>
          <select
            className="form-control"
            value={selectedStageId}
            onChange={(e) => setSelectedStageId(e.target.value)}
            disabled={otpSent}
          >
            <option value="">-- Select Stage --</option>
            {stages.map((st) => (
              <option key={st.id} value={st.id}>
                {st.stage_order}. {st.stage_name} ({st.current_status})
              </option>
            ))}
          </select>
          {currentStage?.description && (
            <div className="form-hint">{currentStage.description}</div>
          )}
        </div>

        <div className="form-group">
          <label className="form-label">Stage Status *</label>
          <select
            className="form-control"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            disabled={otpSent || isAlreadyApproved}
          >
            {STAGE_STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">
            Upload Supporting Document (Optional &middot; Max {maxUploadMb} MB)
          </label>
          <input
            type="file"
            className="form-control"
            disabled={otpSent || isAlreadyApproved}
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
          />
          {selectedFile && (
            <div className="form-hint">
              Selected: <strong>{selectedFile.name}</strong> ({(selectedFile.size / 1024).toFixed(1)} KB)
            </div>
          )}
        </div>

        <div className="form-group">
          <label className="form-label">Remarks (Optional)</label>
          <textarea
            rows={4}
            className="form-control"
            placeholder="Describe the work completed or changes made for this stage..."
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            disabled={otpSent || isAlreadyApproved}
          />
        </div>

        <div id="recaptcha-stage-submit" className="mb-2" />

        {!otpSent && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!webReady || busy || isAlreadyApproved || !selectedStageId}
            onClick={handleRequestOtp}
          >
            {busy ? "Sending Fresh OTP..." : "Request Fresh Phone OTP to Submit"}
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
              {busy ? "Verifying & Submitting..." : "Verify OTP & Submit Stage Work"}
            </button>
          </div>
        )}
      </div>
    </Layout>
  );
}
