import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function CreateProjectPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: "", description: "", deadline: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiRequest("/api/projects", {
        method: "POST",
        body: JSON.stringify(form),
      });
      navigate(`/teacher/projects/${res.project.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Layout title="Create Academic Project">
      <div className="card" style={{ maxWidth: 720 }}>
        <div className="card-header">
          <h2 className="card-title">New Project Details</h2>
          <Link to="/teacher/projects" className="btn btn-secondary btn-sm">
            Back to Projects
          </Link>
        </div>
        {error && <div className="alert alert-danger">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Project Title</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Smart Attendance System using Machine Learning"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Project Description</label>
            <textarea
              rows={5}
              className="form-control"
              placeholder="Describe project objectives, scope, and expected deliverables..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Submission Deadline</label>
            <input
              type="date"
              className="form-control"
              value={form.deadline}
              onChange={(e) => setForm({ ...form, deadline: e.target.value })}
              required
            />
          </div>
          <p className="form-hint">
            A unique Project ID (e.g. <code>APM-2026-0001</code>) will be generated automatically.
          </p>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Creating..." : "Create Project"}
          </button>
        </form>
      </div>
    </Layout>
  );
}
