import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { ProgressBar } from "../../components/ProgressBar.jsx";
import { ProjectStagesPanel } from "../../components/ProjectStagesPanel.jsx";
import { apiRequest } from "../../services/api.js";

export function ProjectDetailPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [taskForm, setTaskForm] = useState({ title: "", description: "", deadline: "" });
  const [feedbackForm, setFeedbackForm] = useState({
    student_id: "",
    decision: "Comment",
    comments: "",
  });

  const loadProject = useCallback(async () => {
    try {
      const res = await apiRequest(`/api/projects/${projectId}`);
      setData(res);
      setFeedbackForm((prev) => ({
        ...prev,
        student_id: prev.student_id || String(res.assigned_students?.[0]?.id || ""),
      }));
    } catch (err) {
      setError(err.message);
    }
  }, [projectId]);

  useEffect(() => {
    loadProject();
  }, [loadProject]);

  const handleAddTask = async (e) => {
    e.preventDefault();
    setNotice(null);
    try {
      await apiRequest(`/api/projects/${projectId}/tasks`, {
        method: "POST",
        body: JSON.stringify(taskForm),
      });
      setTaskForm({ title: "", description: "", deadline: "" });
      await loadProject();
      setNotice({ level: "success", text: "Task added." });
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    }
  };

  const handleRemoveMember = async (studentId, studentName) => {
    if (!window.confirm(`Remove ${studentName} from this project?`)) return;
    setNotice(null);
    setActionBusy(true);
    try {
      const res = await apiRequest(`/api/projects/${projectId}/members/${studentId}`, {
        method: "DELETE",
      });
      await loadProject();
      setNotice({ level: "success", text: res.message });
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevokeAllMembers = async () => {
    if (!window.confirm("Take back this project from all assigned students?")) return;
    setNotice(null);
    setActionBusy(true);
    try {
      const res = await apiRequest(`/api/projects/${projectId}/members`, {
        method: "DELETE",
      });
      await loadProject();
      setNotice({ level: "success", text: res.message });
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteProject = async () => {
    if (
      !window.confirm(
        "Permanently delete this project? All tasks, progress updates, assignments, and uploaded files for this project will be removed."
      )
    ) {
      return;
    }
    setNotice(null);
    setActionBusy(true);
    try {
      await apiRequest(`/api/projects/${projectId}`, {
        method: "DELETE",
      });
      navigate("/teacher/projects");
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
      setActionBusy(false);
    }
  };

  const handleTaskStatus = async (taskId, status) => {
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

  const handleAddFeedback = async (e) => {
    e.preventDefault();
    if (!window.confirm("Submit this feedback/evaluation decision?")) return;
    setNotice(null);
    try {
      const res = await apiRequest(`/api/projects/${projectId}/feedback`, {
        method: "POST",
        body: JSON.stringify({
          student_id: Number(feedbackForm.student_id),
          decision: feedbackForm.decision,
          comments: feedbackForm.comments,
        }),
      });
      setFeedbackForm((prev) => ({ ...prev, comments: "" }));
      await loadProject();
      setNotice({ level: "success", text: res.message });
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    }
  };

  if (error) {
    return (
      <Layout title="Project Details">
        <div className="alert alert-danger">{error}</div>
      </Layout>
    );
  }
  if (!data) {
    return (
      <Layout title="Project Details">
        <div className="card">Loading project...</div>
      </Layout>
    );
  }

  const {
    project,
    assigned_students,
    student_progress_summary,
    tasks,
    progress_updates,
    uploaded_files,
    feedback_items,
  } = data;

  return (
    <Layout title={`Project: ${project.project_code}`}>
      {notice && <div className={`alert alert-${notice.level}`}>{notice.text}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">{project.title}</h2>
            <span className="text-muted">
              Project ID: <strong>{project.project_code}</strong> &middot; Deadline:{" "}
              <strong>{String(project.deadline).slice(0, 10)}</strong>
            </span>
          </div>
          <div className="d-flex gap-1 flex-wrap">
            <Link to={`/teacher/projects/${project.id}/edit`} className="btn btn-secondary btn-sm">
              Edit Project
            </Link>
            <Link to={`/teacher/projects/${project.id}/assign`} className="btn btn-primary btn-sm">
              Assign Students
            </Link>
            {student_progress_summary.length > 0 && (
              <button
                type="button"
                className="btn btn-warning btn-sm"
                disabled={actionBusy}
                onClick={handleRevokeAllMembers}
              >
                Revoke From Students
              </button>
            )}
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={actionBusy}
              onClick={handleDeleteProject}
            >
              Delete Project
            </button>
          </div>
        </div>
        <p>{project.description}</p>
        <div className="d-flex gap-2 flex-wrap">
          <div>
            <strong>Project Status:</strong>{" "}
            <span className="badge badge-primary">{project.project_status}</span>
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

      <ProjectStagesPanel projectId={project.id} showConfig={false} showSubmissions={true} />

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Assigned Students ({student_progress_summary.length})</h3>
          </div>
          {student_progress_summary.length === 0 ? (
            <p className="text-muted mb-0">
              No students assigned yet.{" "}
              <Link to={`/teacher/projects/${project.id}/assign`}>Assign students</Link>.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Progress</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {student_progress_summary.map((item) => (
                    <tr key={item.student.id}>
                      <td>
                        <Link to={`/teacher/students/${item.student.id}`}>
                          {item.student.full_name}
                        </Link>
                        <br />
                        <small className="text-muted">{item.student.roll_number}</small>
                      </td>
                      <td style={{ minWidth: 120 }}>
                        <ProgressBar value={item.latest_progress} />
                        <small>{item.latest_progress}%</small>
                      </td>
                      <td><span className="badge badge-info">{item.latest_status}</span></td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          style={{ padding: "3px 8px", fontSize: "0.8rem" }}
                          onClick={() => handleRemoveMember(item.student.id, item.student.full_name)}
                        >
                          Remove
                        </button>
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
            <h3 className="card-title">Tasks &amp; Milestones ({tasks.length})</h3>
          </div>
          <form onSubmit={handleAddTask} className="mb-2">
            <div className="d-flex gap-1 flex-wrap mb-1">
              <input
                type="text"
                className="form-control"
                style={{ flex: 2, minWidth: 160 }}
                placeholder="New task or milestone title"
                value={taskForm.title}
                onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                required
              />
              <input
                type="date"
                className="form-control"
                style={{ flex: 1, minWidth: 130 }}
                value={taskForm.deadline}
                onChange={(e) => setTaskForm({ ...taskForm, deadline: e.target.value })}
              />
            </div>
            <div className="d-flex gap-1">
              <input
                type="text"
                className="form-control"
                placeholder="Optional task details"
                value={taskForm.description}
                onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
              />
              <button type="submit" className="btn btn-primary btn-sm">
                Add Task
              </button>
            </div>
          </form>

          {tasks.length === 0 ? (
            <p className="text-muted mb-0">No tasks added yet.</p>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Due</th>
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
                          onChange={(e) => handleTaskStatus(task.id, e.target.value)}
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
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Uploaded Documents ({uploaded_files.length})</h3>
          </div>
          {uploaded_files.length === 0 ? (
            <p className="text-muted mb-0">No documents uploaded by students yet.</p>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>File Name</th>
                    <th>Student</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {uploaded_files.map((f) => (
                    <tr key={f.id}>
                      <td>
                        {f.original_filename}{" "}
                        <small className="text-muted">({(f.file_size / 1024).toFixed(1)} KB)</small>
                      </td>
                      <td>{f.student_name}</td>
                      <td>
                        <a href={`/api/uploads/${f.id}/download`} className="btn btn-secondary btn-sm">
                          Download
                        </a>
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
            <h3 className="card-title">Review, Feedback &amp; Final Evaluation</h3>
          </div>
          {assigned_students.length === 0 ? (
            <p className="text-muted">Assign at least one student before submitting feedback.</p>
          ) : (
            <form onSubmit={handleAddFeedback}>
              <div className="form-group">
                <label className="form-label">Student</label>
                <select
                  className="form-control"
                  value={feedbackForm.student_id}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, student_id: e.target.value })}
                  required
                >
                  {assigned_students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.roll_number})
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Evaluation Decision</label>
                <select
                  className="form-control"
                  value={feedbackForm.decision}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, decision: e.target.value })}
                >
                  <option value="Comment">Feedback Comment Only</option>
                  <option value="Approved">Approve Final Project Completion</option>
                  <option value="Rejected">Reject / Request Revisions</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Feedback Comments</label>
                <textarea
                  rows={3}
                  className="form-control"
                  minLength={3}
                  placeholder="Write constructive feedback or evaluation remarks..."
                  value={feedbackForm.comments}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, comments: e.target.value })}
                  required
                />
              </div>
              <button type="submit" className="btn btn-primary">
                Submit Feedback
              </button>
            </form>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Student Progress History ({progress_updates.length})</h3>
          </div>
          {progress_updates.length === 0 ? (
            <p className="text-muted mb-0">No progress updates submitted yet.</p>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Student</th>
                    <th>Progress</th>
                    <th>Status</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {progress_updates.map((u) => (
                    <tr key={u.id}>
                      <td>{new Date(u.created_at).toLocaleString()}</td>
                      <td>{u.student_name}</td>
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
            <h3 className="card-title">Feedback History ({feedback_items.length})</h3>
          </div>
          {feedback_items.length === 0 ? (
            <p className="text-muted mb-0">No feedback recorded yet.</p>
          ) : (
            feedback_items.map((fb) => (
              <div
                key={fb.id}
                style={{ borderBottom: "1px solid var(--border-color)", paddingBottom: "0.75rem", marginBottom: "0.75rem" }}
              >
                <div className="d-flex justify-between align-center mb-1">
                  <strong>{fb.student_name}</strong>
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
                <small className="text-muted">
                  By {fb.teacher_name} on {new Date(fb.created_at).toLocaleString()}
                </small>
              </div>
            ))
          )}
        </div>
      </div>
    </Layout>
  );
}
