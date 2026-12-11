import { useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../../services/api.js";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [devNotice, setDevNotice] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setDevNotice(null);
    setBusy(true);

    try {
      const res = await apiRequest("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setMessage(res.message);
      if (res.dev_notice) {
        setDevNotice(res.dev_notice);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ maxWidth: 480 }}>
        <h1 className="auth-title">Password Recovery</h1>
        <p className="auth-subtitle">
          Enter your registered email address to receive a secure, single-use password reset link.
        </p>

        {error && <div className="alert alert-danger">{error}</div>}
        {message && (
          <div className="alert alert-success">
            {message}
          </div>
        )}

        {devNotice && (
          <div className="alert alert-warning" style={{ fontSize: "0.88rem" }}>
            <strong>Development Notice:</strong> {devNotice.message}
            <div style={{ marginTop: 6, wordBreak: "break-all" }}>
              <a href={devNotice.reset_link}>Click to Open Reset Link</a>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="form-grid">
          <div className="form-group">
            <label>Registered Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@college.edu"
            />
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? "Sending Reset Link..." : "Send Reset Link"}
          </button>
        </form>

        <div style={{ marginTop: 20, textAlign: "center", fontSize: "0.9rem" }}>
          Remember your password? <Link to="/login">Back to Login</Link>
        </div>
      </div>
    </div>
  );
}
