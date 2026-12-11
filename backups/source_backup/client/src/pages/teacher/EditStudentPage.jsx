import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function EditStudentPage() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest(`/api/teacher/students/${studentId}`)
      .then((res) => {
        const s = res.student;
        setForm({
          full_name: s.full_name,
          roll_number: s.roll_number,
          email: s.email,
          mobile_number: s.mobile_number,
          new_password: "",
          is_active: s.is_active,
        });
      })
      .catch((err) => setError(err.message));
  }, [studentId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await apiRequest(`/api/teacher/students/${studentId}`, {
        method: "PUT",
        body: JSON.stringify(form),
      });
      navigate(`/teacher/students/${studentId}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!form) {
    return (
      <Layout title="Edit Student Account">
        {error ? <div className="alert alert-danger">{error}</div> : <div className="card">Loading...</div>}
      </Layout>
    );
  }

  return (
    <Layout title="Edit Student Account">
      <div className="card" style={{ maxWidth: 660 }}>
        <div className="card-header">
          <h2 className="card-title">Edit {form.full_name}</h2>
          <Link to={`/teacher/students/${studentId}`} className="btn btn-secondary btn-sm">
            Back
          </Link>
        </div>
        {error && <div className="alert alert-danger">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Full Name</label>
            <input
              type="text"
              className="form-control"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Roll Number</label>
            <input
              type="text"
              className="form-control"
              value={form.roll_number}
              onChange={(e) => setForm({ ...form, roll_number: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              type="email"
              className="form-control"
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
              value={form.mobile_number}
              onChange={(e) => setForm({ ...form, mobile_number: e.target.value })}
              required
            />
            <div className="form-hint">
              Changing the mobile number resets phone verification so the student must verify the new number via OTP.
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Reset Password (Optional)</label>
            <input
              type="password"
              className="form-control"
              minLength={6}
              placeholder="Leave blank to keep existing password"
              value={form.new_password}
              onChange={(e) => setForm({ ...form, new_password: e.target.value })}
            />
          </div>
          <div className="form-group">
            <label className="d-flex align-center gap-1" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              <span>Account is Active</span>
            </label>
          </div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </form>
      </div>
    </Layout>
  );
}
