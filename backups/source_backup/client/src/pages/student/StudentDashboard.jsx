import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { ProgressBar } from "../../components/ProgressBar.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { apiRequest } from "../../services/api.js";

export function StudentDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [cards, setCards] = useState([]);
  const [projectCode, setProjectCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest("/api/student/dashboard")
      .then((data) => setCards(data.project_cards || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const handleOpenByCode = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const data = await apiRequest("/api/student/access-project", {
        method: "POST",
        body: JSON.stringify({ project_code: projectCode }),
      });
      navigate(`/student/projects/${data.project_id}`);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Layout title="Student Dashboard">
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Welcome, {user?.full_name}</h2>
            <span className="text-muted">
              Roll Number: <strong>{user?.roll_number}</strong>
            </span>
          </div>
          <span className="badge badge-success">Verified Mobile: {user?.mobile_number}</span>
        </div>

        {error && <div className="alert alert-danger">{error}</div>}

        <form onSubmit={handleOpenByCode} className="d-flex gap-1 flex-wrap align-center">
          <label htmlFor="projectCode" className="form-label mb-0" style={{ minWidth: 150 }}>
            Open by Project ID:
          </label>
          <input
            id="projectCode"
            type="text"
            className="form-control"
            style={{ maxWidth: 260 }}
            placeholder="e.g. APM-2026-0001"
            value={projectCode}
            onChange={(e) => setProjectCode(e.target.value)}
            required
          />
          <button type="submit" className="btn btn-primary">
            Open Assigned Project
          </button>
        </form>
        <p className="form-hint mt-1 mb-0">
          Note: A Project ID identifies your project; access is granted only if your teacher assigned you to it.
        </p>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">My Assigned Academic Projects ({cards.length})</h2>
        </div>

        {loading ? (
          <p className="text-muted">Loading assigned projects...</p>
        ) : cards.length === 0 ? (
          <p className="text-muted mb-0">
            You have not been assigned to any academic project yet. Please check with your teacher.
          </p>
        ) : (
          <div className="grid-2">
            {cards.map((item) => {
              const p = item.project;
              return (
                <div key={p.id} className="card mb-0" style={{ borderColor: "#cbd5e1" }}>
                  <div className="d-flex justify-between align-center mb-1">
                    <span className="badge badge-primary">{p.project_code}</span>
                    <span className="badge badge-info">{item.latest_status}</span>
                  </div>
                  <h3 style={{ margin: "0.25rem 0 0.25rem" }}>{p.title}</h3>
                  {p.teacher_name && (
                    <div className="text-muted mb-1" style={{ fontSize: "0.86rem" }}>
                      Guide: <strong>{p.teacher_name}</strong>
                    </div>
                  )}
                  <p className="text-muted" style={{ fontSize: "0.9rem" }}>
                    {p.description.length > 150 ? `${p.description.slice(0, 150)}...` : p.description}
                  </p>
                  <div className="mb-1">
                    <div className="d-flex justify-between mb-1" style={{ fontSize: "0.85rem" }}>
                      <span>Overall Progress</span>
                      <strong>{item.latest_progress}%</strong>
                    </div>
                    <ProgressBar value={item.latest_progress} />
                  </div>
                  <div className="d-flex justify-between align-center mt-2 flex-wrap gap-1" style={{ fontSize: "0.85rem" }}>
                    <span className="text-muted">
                      Deadline: <strong>{String(p.deadline).slice(0, 10)}</strong>
                    </span>
                    <span
                      className={`badge ${
                        p.evaluation_status === "Approved"
                          ? "badge-success"
                          : p.evaluation_status === "Rejected"
                          ? "badge-danger"
                          : "badge-warning"
                      }`}
                    >
                      {p.evaluation_status}
                    </span>
                  </div>
                  {item.latest_feedback && (
                    <div className="alert alert-info mt-2 mb-1" style={{ fontSize: "0.84rem" }}>
                      <strong>Recent Feedback:</strong> {item.latest_feedback.comments}
                    </div>
                  )}
                  <div className="d-flex gap-1 mt-2 flex-wrap">
                    <Link to={`/student/projects/${p.id}`} className="btn btn-primary btn-sm">
                      Open Workspace
                    </Link>
                    <Link to={`/student/projects/${p.id}/progress`} className="btn btn-secondary btn-sm">
                      Update Progress (OTP)
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Layout>
  );
}
