import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../services/api.js";

function statusBadgeClass(status) {
  switch (status) {
    case "Approved":
      return "badge-success";
    case "Changes Requested":
    case "Rejected":
      return "badge-danger";
    case "Submitted for Review":
      return "badge-info";
    case "In Progress":
      return "badge-warning";
    default:
      return "badge-secondary";
  }
}

export function ProjectStagesPanel({ projectId, showConfig = true, showSubmissions = true }) {
  const [stageData, setStageData] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const [newStage, setNewStage] = useState({ stage_name: "", description: "" });
  const [reviewingId, setReviewingId] = useState(null);
  const [reviewForm, setReviewForm] = useState({ decision: "Approved", faculty_feedback: "" });

  const loadStages = useCallback(async () => {
    try {
      const res = await apiRequest(`/api/stages/project/${projectId}`);
      setStageData(res);
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    }
  }, [projectId]);

  useEffect(() => {
    loadStages();
  }, [loadStages]);

  const handleApplyDefaults = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest(`/api/stages/project/${projectId}/apply-defaults`, {
        method: "POST",
      });
      setNotice({ level: "success", text: res.message });
      await loadStages();
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleAddStage = async (e) => {
    e.preventDefault();
    if (!newStage.stage_name.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest(`/api/stages/project/${projectId}`, {
        method: "POST",
        body: JSON.stringify(newStage),
      });
      setNewStage({ stage_name: "", description: "" });
      setNotice({ level: "success", text: res.message });
      await loadStages();
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (stage) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest(`/api/stages/${stage.id}`, {
        method: "PUT",
        body: JSON.stringify({ is_active: !stage.is_active }),
      });
      setNotice({ level: "success", text: res.message });
      await loadStages();
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleMoveStage = async (index, direction) => {
    if (!stageData?.stages) return;
    const list = [...stageData.stages];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    [list[index], list[targetIdx]] = [list[targetIdx], list[index]];
    setBusy(true);
    try {
      await apiRequest(`/api/stages/project/${projectId}/reorder`, {
        method: "PUT",
        body: JSON.stringify({ stage_ids: list.map((s) => s.id) }),
      });
      await loadStages();
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteStage = async (stage) => {
    if (!window.confirm(`Delete stage "${stage.stage_name}"?`)) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest(`/api/stages/${stage.id}`, { method: "DELETE" });
      setNotice({ level: "success", text: res.message });
      await loadStages();
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReview = async (submissionId) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest(`/api/stages/submissions/${submissionId}/review`, {
        method: "POST",
        body: JSON.stringify(reviewForm),
      });
      setReviewingId(null);
      setReviewForm({ decision: "Approved", faculty_feedback: "" });
      setNotice({ level: "success", text: res.message });
      await loadStages();
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  if (!stageData) {
    return <div className="card">Loading development stages...</div>;
  }

  const { stages, assigned_students, progress_map, submissions, summary } = stageData;
  const activeStages = stages.filter((s) => Boolean(s.is_active));

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Development Stages &amp; Submissions</h3>
          <span className="text-muted">
            Active Stages: <strong>{summary.active_stages}</strong> &middot; Pending Review:{" "}
            <strong>{summary.pending_review_count}</strong> &middot; Approved:{" "}
            <strong>{summary.approved_count}</strong> &middot; Changes Requested:{" "}
            <strong>{summary.changes_requested_count}</strong>
          </span>
        </div>
        {stages.length === 0 && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={handleApplyDefaults}
          >
            Apply Default 9 Stages
          </button>
        )}
      </div>

      {notice && <div className={`alert alert-${notice.level}`}>{notice.text}</div>}

      {/* Add Custom Stage */}
      {showConfig && (
      <form onSubmit={handleAddStage} className="d-flex gap-1 flex-wrap mb-2">
        <input
          type="text"
          className="form-control"
          style={{ flex: 1, minWidth: 180 }}
          placeholder="New stage name (e.g. Literature Survey)"
          value={newStage.stage_name}
          onChange={(e) => setNewStage({ ...newStage, stage_name: e.target.value })}
          required
        />
        <input
          type="text"
          className="form-control"
          style={{ flex: 2, minWidth: 220 }}
          placeholder="Stage description (optional)"
          value={newStage.description}
          onChange={(e) => setNewStage({ ...newStage, description: e.target.value })}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          + Add Stage
        </button>
      </form>
      )}

      {/* Stage Sequence Table */}
      {showConfig && stages.length > 0 && (
        <div className="table-responsive mb-2">
          <table className="table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Stage Name</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {stages.map((st, idx) => (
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
                  <td>
                    <span className={`badge ${st.is_active ? "badge-success" : "badge-secondary"}`}>
                      {st.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td>
                    <div className="d-flex gap-1 flex-wrap">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy || idx === 0}
                        onClick={() => handleMoveStage(idx, -1)}
                      >
                        &uarr;
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy || idx === stages.length - 1}
                        onClick={() => handleMoveStage(idx, 1)}
                      >
                        &darr;
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => handleToggleActive(st)}
                      >
                        {st.is_active ? "Deactivate" : "Activate"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={busy}
                        onClick={() => handleDeleteStage(st)}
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

      {/* Student-wise Stage Progress Matrix */}
      {showSubmissions && assigned_students.length > 0 && activeStages.length > 0 && (
        <div className="mt-2 mb-2">
          <h4>Student-wise Stage Progress</h4>
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  {activeStages.map((st) => (
                    <th key={st.id}>{st.stage_name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {assigned_students.map((stu) => (
                  <tr key={stu.id}>
                    <td>
                      <strong>{stu.full_name}</strong>
                      <br />
                      <small className="text-muted">{stu.roll_number}</small>
                    </td>
                    {activeStages.map((st) => {
                      const cell = progress_map[`${st.id}:${stu.id}`];
                      const stText = cell?.current_status || "Not Started";
                      return (
                        <td key={st.id}>
                          <span className={`badge ${statusBadgeClass(stText)}`}>{stText}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stage Submissions & Review Queue */}
      {showSubmissions && (
      <div className="mt-2">
        <h4>Stage Submissions ({submissions.length})</h4>
        {submissions.length === 0 ? (
          <p className="text-muted mb-0">No stage submissions yet.</p>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Student</th>
                  <th>Stage</th>
                  <th>Ver</th>
                  <th>Status</th>
                  <th>Document &amp; Remarks</th>
                  <th>Review</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((sub) => (
                  <tr key={sub.id}>
                    <td>{new Date(sub.submitted_at).toLocaleString()}</td>
                    <td>
                      <strong>{sub.student_name}</strong>
                      <br />
                      <small className="text-muted">{sub.roll_number}</small>
                    </td>
                    <td>{sub.stage_name}</td>
                    <td>v{sub.submission_version}</td>
                    <td>
                      <span className={`badge ${statusBadgeClass(sub.status)}`}>{sub.status}</span>
                    </td>
                    <td>
                      {sub.original_filename && (
                        <div>
                          <a href={`/api/stages/files/${sub.file_id}/download`}>
                            {sub.original_filename}
                          </a>{" "}
                          <small className="text-muted">({(sub.file_size / 1024).toFixed(1)} KB)</small>
                        </div>
                      )}
                      {sub.remarks && <div style={{ fontSize: "0.86rem" }}>{sub.remarks}</div>}
                      {sub.faculty_feedback && (
                        <div className="text-muted" style={{ fontSize: "0.82rem" }}>
                          Feedback: {sub.faculty_feedback}
                        </div>
                      )}
                    </td>
                    <td>
                      {reviewingId === sub.id ? (
                        <div style={{ minWidth: 220 }}>
                          <select
                            className="form-control mb-1"
                            value={reviewForm.decision}
                            onChange={(e) =>
                              setReviewForm({ ...reviewForm, decision: e.target.value })
                            }
                          >
                            <option value="Approved">Approve</option>
                            <option value="Changes Requested">Request Changes</option>
                            <option value="Rejected">Reject</option>
                          </select>
                          <textarea
                            rows={2}
                            className="form-control mb-1"
                            placeholder="Feedback (required for Reject / Request Changes)"
                            value={reviewForm.faculty_feedback}
                            onChange={(e) =>
                              setReviewForm({ ...reviewForm, faculty_feedback: e.target.value })
                            }
                          />
                          <div className="d-flex gap-1">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busy}
                              onClick={() => handleSubmitReview(sub.id)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busy}
                              onClick={() => setReviewingId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setReviewingId(sub.id);
                            setReviewForm({
                              decision: "Approved",
                              faculty_feedback: sub.faculty_feedback || "",
                            });
                          }}
                        >
                          Review
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
