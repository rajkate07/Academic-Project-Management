import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const roleHint = searchParams.get("role");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    if (user.role === "admin") return <Navigate to="/admin/faculty" replace />;
    if (user.role === "teacher") return <Navigate to="/teacher/dashboard" replace />;
    if (user.must_change_password) return <Navigate to="/change-password" replace />;
    return <Navigate to={user.phone_verified ? "/student/dashboard" : "/verify-phone"} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const loggedIn = await login(identifier, password);
      if (loggedIn.must_change_password) {
        navigate("/change-password");
      } else if (loggedIn.role === "admin") {
        navigate("/admin/faculty");
      } else if (loggedIn.role === "teacher") {
        navigate("/teacher/dashboard");
      } else if (!loggedIn.phone_verified) {
        navigate("/verify-phone");
      } else {
        navigate("/student/dashboard");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-header">
          <div className="brand-badge">APM</div>
          <h1>Academic Project Management</h1>
          <p>
            {roleHint === "student"
              ? "Sign in with your Student account"
              : roleHint === "faculty"
              ? "Sign in with your Faculty account"
              : "Sign in with your Teacher or Student account"}
          </p>
        </div>

        {error && <div className="alert alert-danger">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="identifier">
              Email Address or Roll Number
            </label>
            <input
              id="identifier"
              type="text"
              className="form-control"
              placeholder="e.g. teacher@college.edu or MCA2026001"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              className="form-control"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
            {submitting ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14, fontSize: "0.88rem" }}>
          <Link to="/forgot-password">Forgot Password?</Link>
          <Link to="/register-faculty">Register as Faculty</Link>
        </div>

        <div style={{ textAlign: "center", marginTop: 10, fontSize: "0.85rem" }}>
          <Link to="/">Back to Home</Link>
        </div>

        <p className="form-hint mt-2" style={{ textAlign: "center" }}>
          Students: Log in with your Roll Number or Email. If this is your first login, you will update your password and verify your phone via OTP.
        </p>
      </div>
    </div>
  );
}
