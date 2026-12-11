import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function TeacherDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/api/teacher/dashboard")
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  return (
    <Layout title="Teacher Dashboard">
      {error && <div className="alert alert-danger">{error}</div>}
      {!data ? (
        <div className="card">Loading teacher dashboard...</div>
      ) : (
        <>
          {data.pending_stage_submissions?.length > 0 && (
            <div className="alert alert-info mb-2" role="status">
              <div className="d-flex justify-between align-center flex-wrap gap-1 mb-1">
                <strong>
                  New Student Submissions Awaiting Review ({data.pending_stage_submissions.length})
                </strong>
                <Link to="/teacher/stages" className="btn btn-primary btn-sm">
                  Open Development Stages
                </Link>
              </div>
              <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.2rem" }}>
                {data.pending_stage_submissions.slice(0, 5).map((sub) => (
                  <li key={sub.id} style={{ fontSize: "0.9rem", marginBottom: "0.25rem" }}>
                    <strong>{sub.student_name}</strong> ({sub.roll_number}) uploaded{" "}
                    <strong>{sub.original_filename || "stage update"}</strong> for{" "}
                    <Link to={`/teacher/projects/${sub.project_id}`}>
                      <strong>{sub.project_code}</strong> — {sub.stage_name} (v{sub.submission_version})
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid-stats">
            <div className="stat-card">
              <div className="stat-label">Total Projects</div>
              <div className="stat-value">{data.analytics.total_projects}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Active Projects</div>
              <div className="stat-value">{data.analytics.active_projects}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Completed Projects</div>
              <div className="stat-value">{data.analytics.completed_projects}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Registered Students</div>
              <div className="stat-value">{data.analytics.student_count}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Average Progress</div>
              <div className="stat-value">{data.analytics.average_progress}%</div>
            </div>
          </div>

          <div className="d-flex gap-1 flex-wrap mb-2">
            <Link to="/teacher/projects/create" className="btn btn-primary">
              + Create New Project
            </Link>
            <Link to="/teacher/students/add" className="btn btn-secondary">
              + Register Student
            </Link>
            <Link to="/teacher/reports" className="btn btn-secondary">
              View Analytics &amp; Charts
            </Link>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Recent Projects</h2>
                <Link to="/teacher/projects" className="btn btn-secondary btn-sm">
                  View All
                </Link>
              </div>
              {data.recent_projects.length === 0 ? (
                <p className="text-muted mb-0">No projects created yet.</p>
              ) : (
                <div className="table-responsive">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Project ID</th>
                        <th>Title</th>
                        <th>Status</th>
                        <th>Deadline</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent_projects.map((p) => (
                        <tr key={p.id}>
                          <td><strong>{p.project_code}</strong></td>
                          <td>
                            <Link to={`/teacher/projects/${p.id}`}>{p.title}</Link>
                          </td>
                          <td><span className="badge badge-primary">{p.project_status}</span></td>
                          <td>{String(p.deadline).slice(0, 10)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Recent Student Progress Updates</h2>
              </div>
              {data.recent_updates.length === 0 ? (
                <p className="text-muted mb-0">No student progress updates submitted yet.</p>
              ) : (
                <div className="table-responsive">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Project</th>
                        <th>Progress</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent_updates.map((u) => (
                        <tr key={u.id}>
                          <td>{u.student_name}</td>
                          <td>
                            <Link to={`/teacher/projects/${u.project_id}`}>{u.project_code}</Link>
                          </td>
                          <td><strong>{u.progress}%</strong></td>
                          <td><span className="badge badge-info">{u.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </Layout>
  );
}
