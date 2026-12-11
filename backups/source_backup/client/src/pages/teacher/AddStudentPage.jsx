import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function AddStudentPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    full_name: "",
    roll_number: "",
    department: "",
    email: "",
    mobile_number: "",
    temporary_password: "",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiRequest("/api/teacher/students", {
        method: "POST",
        body: JSON.stringify(form),
      });
      navigate(`/teacher/students/${res.student.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Layout title="Register New Student">
      <div className="card" style={{ maxWidth: 660 }}>
        <div className="card-header">
          <h2 className="card-title">Student Account Details</h2>
          <Link to="/teacher/students" className="btn btn-secondary btn-sm">
            Back to Students
          </Link>
        </div>

        {error && <div className="alert alert-danger">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Full Name</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Aarav Sharma"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">College Roll Number</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. MCA2026001"
              value={form.roll_number}
              onChange={(e) => setForm({ ...form, roll_number: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Department / Class</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. MCA Sem 1 - Div A"
              value={form.department}
              onChange={(e) => setForm({ ...form, department: e.target.value })}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              type="email"
              className="form-control"
              placeholder="e.g. aarav.sharma@college.edu"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Mobile Number (International Format)</label>
            <input
              type="tel"
              className="form-control"
              placeholder="e.g. +919876543210"
              value={form.mobile_number}
              onChange={(e) => setForm({ ...form, mobile_number: e.target.value })}
              required
            />
            <div className="form-hint">Include country code starting with + (required for Firebase Phone OTP).</div>
          </div>
          <div className="form-group">
            <label className="form-label">Temporary Password (Optional)</label>
            <input
              type="password"
              className="form-control"
              minLength={6}
              placeholder="Leave blank to automatically generate a secure random password"
              value={form.temporary_password}
              onChange={(e) => setForm({ ...form, temporary_password: e.target.value })}
            />
            <div className="form-hint">
              A random temporary password will be created, emailed to the student, and must be changed on their first login.
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Registering..." : "Register Student"}
          </button>
        </form>
      </div>
    </Layout>
  );
}
