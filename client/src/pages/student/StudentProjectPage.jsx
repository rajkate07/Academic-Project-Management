import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { ProgressBar } from "../../components/ProgressBar.jsx";
import { apiRequest } from "../../services/api.js";

export function StudentProjectPage() {
  const { projectId } = useParams();
  const [data, setData] = useState(null);
  const [stages, setStages] = useState([]);
  const [expandedStageId, setExpandedStageId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const loadProject = useCallback(async () => {
    try {
      const [projRes, stageRes] = await Promise.all([
        apiRequest(`/api/student/projects/${projectId}`),
        apiRequest(`/api/stages/student/project/${projectId}`).catch(() => ({ stages: [] })),
      ]);
      setData(projRes);
      setStages(stageRes.stages || []);
    } catch (err) {
      setError(err.message);
    }
  }, [projectId]);

  useEffect(() => {
    loadProject();
  }, [loadProject]);

  const handleTaskChange = async (taskId, status) => {
    setNotice(null);
    try {
      await apiRequest(`/api/projects/${projectId}/tasks/${taskId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await loadProject();
      setNotice({ level: "success", text: `Task updated to ${status}.` });
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    }
  };

  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) return;
    setUploading(true);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      const res = await apiRequest(`/api/projects/${projectId}/upload`, {
        method: "POST",
        body: formData,
      });
      setSelectedFile(null);
      e.target.reset();
      await loadProject();
      setNotice({ level: "success", text: res.message });
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setUploading(false);
    }
  };

  if (error) {
    return (
      <Layout title="Project Access">
        <div className="alert alert-danger">{error}</div>
        <Link to="/student/dashboard" className="btn btn-secondary">
          Back to Dashboard
        </Link>
      </Layout>
    );
  }

  if (!data) {
    return (
      <Layout title="Project Workspace">
        <div className="card">Loading project...</div>
      </Layout>
    );
  }

  const { project, team_members, tasks, latest_update, progress_history, uploaded_files, feedback_items, max_upload_mb } = data;
  const pct = latest_update ? latest_update.progress : 0;
  const status = latest_update ? latest_update.status : "Not Started";
  const overallProjectProgress = project.overall_progress || 0;

  return (
    <Layout title={`Project ${project.project_code}`}>
      {notice && <div className={`alert alert-${notice.level}`}>{notice.text}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">{project.title}</h2>
            <span className="text-muted">
              Project ID: <strong>{project.project_code}</strong> &middot; Teacher:{" "}
              <strong>{project.teacher_name}</strong> &middot; Deadline:{" "}
              <strong>{String(project.deadline).slice(0, 10)}</strong>
            </span>
          </div>
          <Link to={`/student/projects/${project.id}/progress`} className="btn btn-primary">
            Submit Progress Update (Fresh OTP)
          </Link>
        </div>

        <p>{project.description}</p>

        <div className="grid-2 mt-2">
          <div>
            <div className="d-flex justify-between mb-1">
              <span><strong>Your Individual Progress</strong></span>
              <strong>{pct}%</strong>
            </div>
            <ProgressBar value={pct} />
            <div className="d-flex justify-between mb-1 mt-2">
              <span><strong>Official Project Progress</strong></span>
              <strong>{overallProjectProgress}%</strong>
            </div>
            <ProgressBar value={overallProjectProgress} />
          </div>
          <div className="d-flex gap-2 align-center flex-wrap">
            <div>
              <strong>Your Status:</strong> <span className="badge badge-info">{status}</span>
            </div>
            <div>
              <strong>Final Evaluation:</strong>{" "}
              <span
                className={`badge ${
                  project.evaluation_status === "Approved"
                    ? "badge-success"
                    : project.evaluation_status === "Rejected"
                    ? "badge-danger"
                    : "badge-warning"
                }`}
              >
                {project.evaluation_status}
              </span>
            </div>
          </div>
        </div>

        {team_members && team_members.length > 0 && (
          <div style={{ marginTop: 18, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
            <strong>Assigned Group Members:</strong>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
              {team_members.map((m) => (
                <span key={m.id} className="badge badge-secondary" style={{ fontSize: "0.88rem", padding: "6px 12px" }}>
                  👤 {m.full_name} ({m.roll_number})
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Project Development Stages ({stages.length})</h3>
            <span className="text-muted">Track and submit work stage by stage</span>
          </div>
          {stages.length > 0 && (
            <Link to={`/student/projects/${project.id}/stages/submit`} className="btn btn-primary btn-sm">
              Submit Stage Work (Fresh OTP)
            </Link>
          )}
        </div>
        {stages.length === 0 ? (
          <p className="text-muted mb-0">No development stages configured for this project yet.</p>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Stage</th>
                  <th>Status</th>
                  <th>Latest Submission</th>
                  <th>Faculty Feedback</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {stages.map((st) => {
                  const badgeClass =
                    st.current_status === "Approved"
                      ? "badge-success"
                      : st.current_status === "Changes Requested"
                      ? "badge-danger"
                      : st.current_status === "Submitted for Review"
                      ? "badge-info"
                      : st.current_status === "In Progress"
                      ? "badge-warning"
                      : "badge-secondary";
                  const latest = st.latest_submission;
                  const isExpanded = expandedStageId === st.id;
                  return (
                    <>
                      <tr key={st.id}>
                        <td><strong>{st.stage_order}</strong></td>
                        <td>
                          <strong>{st.stage_name}</strong>
                          {st.description && (
                            <div className="text-muted" style={{ fontSize: "0.82rem" }}>
                              {st.description}
                            </div>
                          )}
                        </td>
                        <td><span className={`badge ${badgeClass}`}>{st.current_status}</span></td>
                        <td>
                          {latest ? (
                            <div style={{ fontSize: "0.85rem" }}>
                              <div>v{latest.submission_version} &middot; {new Date(latest.submitted_at).toLocaleString()}</div>
                              {latest.original_filename && (
                                <a href={`/api/stages/files/${latest.file_id}/download`}>
                                  {latest.original_filename}
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td>
                          {latest?.faculty_feedback ? (
                            <span style={{ fontSize: "0.85rem" }}>{latest.faculty_feedback}</span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td>
                          <div className="d-flex gap-1 flex-wrap">
                            {st.current_status !== "Approved" && (
                              <Link
                                to={`/student/projects/${project.id}/stages/${st.id}/submit`}
                                className="btn btn-primary btn-sm"
                              >
                                Update Work
                              </Link>
                            )}
                            {st.submissions?.length > 0 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setExpandedStageId(isExpanded ? null : st.id)}
                              >
                                {isExpanded ? "Hide History" : `History (${st.submissions.length})`}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && st.submissions?.length > 0 && (
                        <tr key={`${st.id}-hist`}>
                          <td colSpan={6} style={{ background: "#f8fafc" }}>
                            <strong>Submission History — {st.stage_name}</strong>
                            <ul style={{ margin: "0.5rem 0 0", paddingLeft: "1.2rem" }}>
                              {st.submissions.map((sub) => (
                                <li key={sub.id} style={{ marginBottom: "0.35rem", fontSize: "0.86rem" }}>
                                  <strong>v{sub.submission_version}</strong> ({sub.status}) &middot;{" "}
                                  {new Date(sub.submitted_at).toLocaleString()}
                                  {sub.original_filename && (
                                    <>
                                      {" "}
                                      &middot;{" "}
                                      <a href={`/api/stages/files/${sub.file_id}/download`}>
                                        {sub.original_filename}
                                      </a>
                                    </>
                                  )}
                                  {sub.remarks && <span> — <em>{sub.remarks}</em></span>}
                                  {sub.faculty_feedback && (
                                    <div className="text-muted">
                                      Faculty Feedback ({sub.reviewer_name || "Teacher"}): {sub.faculty_feedback}
                                    </div>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Tasks &amp; Milestones ({tasks.length})</h3>
          </div>
          {tasks.length === 0 ? (
            <p className="text-muted mb-0">No tasks added by your teacher yet.</p>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Due Date</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((task) => (
                    <tr key={task.id}>
                      <td>
                        <strong>{task.title}</strong>
                        {task.description && (
                          <>
                            <br />
                            <small className="text-muted">{task.description}</small>
                          </>
                        )}
                      </td>
                      <td>{task.deadline ? String(task.deadline).slice(0, 10) : "-"}</td>
                      <td>
                        <select
                          className="form-control"
                          value={task.status}
                          onChange={(e) => handleTaskChange(task.id, e.target.value)}
                          style={{ padding: "0.25rem 0.5rem", fontSize: "0.82rem" }}
                        >
                          <option value="Pending">Pending</option>
                          <option value="In Progress">In Progress</option>
                          <option value="Completed">Completed</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Upload Project Documents</h3>
          </div>
          <form onSubmit={handleFileUpload}>
            <div className="form-group">
              <label className="form-label">Select Document</label>
              <input
                type="file"
                className="form-control"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                required
              />
              <div className="form-hint">
                Allowed: pdf, doc, docx, ppt, pptx, zip, py, java, txt, jpg, jpeg, png (max {max_upload_mb} MB).
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={uploading}>
              {uploading ? "Uploading..." : "Upload File"}
            </button>
          </form>

          <hr style={{ border: 0, borderTop: "1px solid var(--border-color)", margin: "1.25rem 0" }} />
          <h4 style={{ marginTop: 0 }}>Your Uploaded Files ({uploaded_files.length})</h4>
          {uploaded_files.length === 0 ? (
            <p className="text-muted mb-0">No files uploaded yet.</p>
          ) : (
            <ul style={{ paddingLeft: "1.2rem", margin: 0 }}>
              {uploaded_files.map((f) => (
                <li key={f.id} className="mb-1">
                  <a href={`/api/uploads/${f.id}/download`}>{f.original_filename}</a>{" "}
                  <small className="text-muted">({(f.file_size / 1024).toFixed(1)} KB)</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Your Progress History ({progress_history.length})</h3>
          </div>
          {progress_history.length === 0 ? (
            <p className="text-muted mb-0">No progress updates submitted yet.</p>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Progress</th>
                    <th>Status</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {progress_history.map((u) => (
                    <tr key={u.id}>
                      <td>{new Date(u.created_at).toLocaleString()}</td>
                      <td><strong>{u.progress}%</strong></td>
                      <td><span className="badge badge-info">{u.status}</span></td>
                      <td>{u.remarks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Teacher Feedback &amp; Evaluation ({feedback_items.length})</h3>
          </div>
          {feedback_items.length === 0 ? (
            <p className="text-muted mb-0">No feedback from your teacher yet.</p>
          ) : (
            feedback_items.map((fb) => (
              <div
                key={fb.id}
                style={{ borderBottom: "1px solid var(--border-color)", paddingBottom: "0.75rem", marginBottom: "0.75rem" }}
              >
                <div className="d-flex justify-between align-center mb-1">
                  <strong>{fb.teacher_name}</strong>
                  <span
                    className={`badge ${
                      fb.decision === "Approved"
                        ? "badge-success"
                        : fb.decision === "Rejected"
                        ? "badge-danger"
                        : "badge-primary"
                    }`}
                  >
                    {fb.decision}
                  </span>
                </div>
                <p className="mb-1">{fb.comments}</p>
                <small className="text-muted">{new Date(fb.created_at).toLocaleString()}</small>
              </div>
            ))
          )}
        </div>
      </div>
    </Layout>
  );
}
