import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function EditProjectPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(null);
  const [projectCode, setProjectCode] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest(`/api/projects/${projectId}`)
      .then((res) => {
        const p = res.project;
        setProjectCode(p.project_code);
        setForm({
          title: p.title,
          description: p.description,
          deadline: String(p.deadline).slice(0, 10),
          project_status: p.project_status,
          overall_progress: p.overall_progress || 0,
        });
      })
      .catch((err) => setError(err.message));
  }, [projectId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await apiRequest(`/api/projects/${projectId}`, {
        method: "PUT",
        body: JSON.stringify(form),
      });
      navigate(`/teacher/projects/${projectId}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!form) {
    return (
      <Layout title="Edit Project">
        {error ? <div className="alert alert-danger">{error}</div> : <div className="card">Loading...</div>}
      </Layout>
    );
  }

  return (
    <Layout title={`Edit Project ${projectCode}`}>
      <div className="card" style={{ maxWidth: 720 }}>
        <div className="card-header">
          <h2 className="card-title">Edit Project Information</h2>
          <Link to={`/teacher/projects/${projectId}`} className="btn btn-secondary btn-sm">
            Back
          </Link>
        </div>
        {error && <div className="alert alert-danger">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Project Title</label>
            <input
              type="text"
              className="form-control"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Description</label>
            <textarea
              rows={5}
              className="form-control"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Deadline</label>
            <input
              type="date"
              className="form-control"
              value={form.deadline}
              onChange={(e) => setForm({ ...form, deadline: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Project Status</label>
            <select
              className="form-control"
              value={form.project_status}
              onChange={(e) => setForm({ ...form, project_status: e.target.value })}
            >
              <option value="Active">Active</option>
              <option value="Completed">Completed</option>
              <option value="Archived">Archived</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Official Project Progress (0 - 100%)</label>
            <input
              type="number"
              min={0}
              max={100}
              className="form-control"
              value={form.overall_progress}
              onChange={(e) => setForm({ ...form, overall_progress: Number(e.target.value) })}
            />
            <small className="form-text text-muted">
              Teachers explicitly set or approve the overall project progress. It is not automatically averaged.
            </small>
          </div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Project Changes"}
          </button>
        </form>
      </div>
    </Layout>
  );
}
