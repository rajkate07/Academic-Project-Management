import { useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../../services/api.js";

export function RegisterFacultyPage() {
  const [formData, setFormData] = useState({
    full_name: "",
    email: "",
    mobile_number: "",
    department: "",
    password: "",
    confirm_password: "",
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (formData.password !== formData.confirm_password) {
      setError("Password and confirmation password do not match.");
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest("/api/auth/register-faculty", {
        method: "POST",
        body: JSON.stringify(formData),
      });
      setSuccess(res.message || "Registration submitted for admin approval.");
      setFormData({
        full_name: "",
        email: "",
        mobile_number: "",
        department: "",
        password: "",
        confirm_password: "",
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ maxWidth: 520 }}>
        <h1 className="auth-title">Register as Faculty</h1>
        <p className="auth-subtitle">
          Submit your faculty details. Access will be activated upon administrator review.
        </p>

        {error && <div className="alert alert-danger">{error}</div>}
        {success && (
          <div className="alert alert-success">
            <strong>Registration Submitted!</strong>
            <p>{success}</p>
            <p style={{ marginTop: 10 }}>
              <Link to="/login" className="btn btn-primary btn-sm">Return to Login</Link>
            </p>
          </div>
        )}

        {!success && (
          <form onSubmit={handleSubmit} className="form-grid">
            <div className="form-group">
              <label>Full Name *</label>
              <input
                type="text"
                required
                value={formData.full_name}
                onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                placeholder="e.g. Dr. Poonam Sawant"
              />
            </div>

            <div className="form-group">
              <label>Department *</label>
              <input
                type="text"
                required
                value={formData.department}
                onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                placeholder="e.g. Computer Science / MCA"
              />
            </div>

            <div className="form-group">
              <label>Official Email Address *</label>
              <input
                type="email"
                required
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="faculty@college.edu"
              />
            </div>

            <div className="form-group">
              <label>Mobile Number *</label>
              <input
                type="tel"
                required
                value={formData.mobile_number}
                onChange={(e) => setFormData({ ...formData, mobile_number: e.target.value })}
                placeholder="+919876543210"
              />
            </div>

            <div className="form-group">
              <label>Password (min 6 chars) *</label>
              <input
                type="password"
                required
                minLength={6}
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label>Confirm Password *</label>
              <input
                type="password"
                required
                minLength={6}
                value={formData.confirm_password}
                onChange={(e) => setFormData({ ...formData, confirm_password: e.target.value })}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? "Submitting Application..." : "Register Faculty Account"}
            </button>
          </form>
        )}

        <div style={{ marginTop: 20, textAlign: "center", fontSize: "0.9rem" }}>
          Already have an account? <Link to="/login">Sign in here</Link>
        </div>
      </div>
    </div>
  );
}
