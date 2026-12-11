import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { ProgressBar } from "../../components/ProgressBar.jsx";
import { apiRequest } from "../../services/api.js";

export function ProjectsListPage() {
  const [projects, setProjects] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState(null);

  const loadProjects = useCallback((status = "") => {
    const query = status ? `?status=${encodeURIComponent(status)}` : "";
    apiRequest(`/api/projects${query}`)
      .then((res) => setProjects(res.projects || []))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    loadProjects(statusFilter);
  }, [loadProjects, statusFilter]);

  const handleRevokeAll = async (project) => {
    if (
      !window.confirm(
        `Take back "${project.title}" (${project.project_code}) from all ${project.member_count} assigned student(s)?`
      )
    ) {
      return;
    }
    setBusyId(project.id);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest(`/api/projects/${project.id}/members`, {
        method: "DELETE",
      });
      setNotice(res.message);
      loadProjects(statusFilter);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProject = async (project) => {
    if (
      !window.confirm(
        `Are you sure you want to permanently delete "${project.title}" (${project.project_code})? This will remove all tasks, student assignments, progress updates, and uploaded files for this project.`
      )
    ) {
      return;
    }
    setBusyId(project.id);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest(`/api/projects/${project.id}`, {
        method: "DELETE",
      });
      setNotice(res.message);
      loadProjects(statusFilter);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Layout title="Managed Projects">
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">All Projects ({projects.length})</h2>
          <Link to="/teacher/projects/create" className="btn btn-primary btn-sm">
            + Create Project
          </Link>
        </div>

        {error && <div className="alert alert-danger">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <div className="d-flex justify-between align-center gap-1 mb-2 flex-wrap">
          <div className="d-flex gap-1 flex-wrap">
            {["", "Active", "Completed", "Archived"].map((st) => (
              <button
                key={st || "all"}
                type="button"
                className={`btn btn-sm ${statusFilter === st ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setStatusFilter(st)}
              >
                {st || "All"}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="form-control"
            style={{ maxWidth: 300 }}
            placeholder="Search by Project ID or Title..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {projects.filter((p) => {
          const q = searchQuery.trim().toLowerCase();
          if (!q) return true;
          return (
            p.project_code.toLowerCase().includes(q) ||
            p.title.toLowerCase().includes(q)
          );
        }).length === 0 ? (
          <p className="text-muted mb-0">No projects match this filter.</p>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Project ID</th>
                  <th>Title</th>
                  <th>Students</th>
                  <th>Progress</th>
                  <th>Status</th>
                  <th>Evaluation</th>
                  <th>Deadline</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {projects
                  .filter((p) => {
                    const q = searchQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.project_code.toLowerCase().includes(q) ||
                      p.title.toLowerCase().includes(q)
                    );
                  })
                  .map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.project_code}</strong></td>
                    <td>
                      <Link to={`/teacher/projects/${p.id}`}>{p.title}</Link>
                    </td>
                    <td>{p.member_count}</td>
                    <td style={{ minWidth: 130 }}>
                      <ProgressBar value={p.latest_progress} />
                      <small className="text-muted">{p.latest_progress}%</small>
                    </td>
                    <td><span className="badge badge-primary">{p.project_status}</span></td>
                    <td>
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
                    </td>
                    <td>{String(p.deadline).slice(0, 10)}</td>
                    <td>
                      <div className="d-flex gap-1 flex-wrap">
                        <Link to={`/teacher/projects/${p.id}`} className="btn btn-secondary btn-sm">
                          Open
                        </Link>
                        <Link to={`/teacher/projects/${p.id}/assign`} className="btn btn-secondary btn-sm">
                          Assign
                        </Link>
                        {p.member_count > 0 && (
                          <button
                            type="button"
                            className="btn btn-warning btn-sm"
                            disabled={busyId === p.id}
                            onClick={() => handleRevokeAll(p)}
                          >
                            Revoke Students
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={busyId === p.id}
                          onClick={() => handleDeleteProject(p)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  );
}
