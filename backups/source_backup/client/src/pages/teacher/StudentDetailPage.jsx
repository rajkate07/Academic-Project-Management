import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function StudentDetailPage() {
  const { studentId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [resetNotice, setResetNotice] = useState(null);
  const [resetting, setResetting] = useState(false);

  const fetchStudent = () => {
    apiRequest(`/api/teacher/students/${studentId}`)
      .then(setData)
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    fetchStudent();
  }, [studentId]);

  const handleTriggerPasswordReset = async () => {
    if (!window.confirm("Generate a new temporary password for this student? Their current login session will be invalidated.")) {
      return;
    }
    setResetting(true);
    setResetNotice(null);
    try {
      const res = await apiRequest(`/api/teacher/students/${studentId}/reset-password`, {
        method: "POST",
      });
      setResetNotice({
        level: "success",
        text: res.message,
        tempPass: res.temporary_password,
      });
      fetchStudent();
    } catch (err) {
      setResetNotice({ level: "danger", text: err.message });
    } finally {
      setResetting(false);
    }
  };

  if (error) {
    return (
      <Layout title="Student Details">
        <div className="alert alert-danger">{error}</div>
      </Layout>
    );
  }
  if (!data) {
    return (
      <Layout title="Student Details">
        <div className="card">Loading student...</div>
      </Layout>
    );
  }

  const student = data.student;
  const assigned_projects = data.assigned_projects || [];
  const progress_history = data.progress_history || data.progress_updates || [];
  const uploaded_files = data.uploaded_files || [];

  return (
    <Layout title="Student Details">
      {resetNotice && (
        <div className={`alert alert-${resetNotice.level}`}>
          <div>{resetNotice.text}</div>
          {resetNotice.tempPass && (
            <div style={{ marginTop: 8 }}>
              <strong>New Temporary Password:</strong>{" "}
              <code style={{ fontSize: "1.1rem", padding: "2px 8px" }}>{resetNotice.tempPass}</code>
              <div style={{ fontSize: "0.85rem", marginTop: 4 }}>
                Provide this temporary password to the student. They will be prompted to create their own password on login.
              </div>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              {student.full_name} ({student.roll_number})
            </h2>
            <span className="text-muted">
              {student.email} &middot; {student.mobile_number} &middot; {student.department || "No Department"}
            </span>
          </div>
          <div className="d-flex gap-1">
            <button
              onClick={handleTriggerPasswordReset}
              className="btn btn-warning btn-sm"
              disabled={resetting}
            >
              {resetting ? "Generating..." : "Generate Temp Password"}
            </button>
            <Link to={`/teacher/students/${student.id}/edit`} className="btn btn-secondary btn-sm">
              Edit Student
            </Link>
            <Link to="/teacher/students" className="btn btn-secondary btn-sm">
              All Students
            </Link>
          </div>
        </div>
        <div className="d-flex gap-2 flex-wrap">
          <div>
            <strong>Phone Verification:</strong>{" "}
            <span className={`badge ${student.phone_verified ? "badge-success" : "badge-warning"}`}>
              {student.phone_verified ? "Verified" : "Pending First-Login OTP"}
            </span>
          </div>
          <div>
            <strong>Account Status:</strong>{" "}
            <span className={`badge ${student.is_active ? "badge-primary" : "badge-danger"}`}>
              {student.is_active ? "Active" : "Inactive"}
            </span>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Assigned Projects ({assigned_projects.length})</h3>
          </div>
          {assigned_projects.length === 0 ? (
            <p className="text-muted mb-0">Not assigned to any of your projects yet.</p>
          ) : (
            <ul style={{ paddingLeft: "1.2rem", margin: 0 }}>
              {assigned_projects.map((p) => (
                <li key={p.id} className="mb-1">
                  <Link to={`/teacher/projects/${p.id}`}>
                    <strong>{p.project_code}</strong> - {p.title}
                  </Link>{" "}
                  <span className="badge badge-primary">{p.project_status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Uploaded Files ({uploaded_files.length})</h3>
          </div>
          {uploaded_files.length === 0 ? (
            <p className="text-muted mb-0">No files uploaded yet.</p>
          ) : (
            <ul style={{ paddingLeft: "1.2rem", margin: 0 }}>
              {uploaded_files.map((f) => (
                <li key={f.id} className="mb-1">
                  <a href={`/api/uploads/${f.id}/download`}>{f.original_filename}</a>{" "}
                  <span className="text-muted">
                    ({f.project_code} &middot; {(f.file_size / 1024).toFixed(1)} KB)
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Progress Update History</h3>
        </div>
        {progress_history.length === 0 ? (
          <p className="text-muted mb-0">No progress updates submitted yet.</p>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Project</th>
                  <th>Progress</th>
                  <th>Status</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {progress_history.map((u) => (
                  <tr key={u.id}>
                    <td>{new Date(u.created_at).toLocaleString()}</td>
                    <td>{u.project_code}</td>
                    <td><strong>{u.progress}%</strong></td>
                    <td><span className="badge badge-primary">{u.status}</span></td>
                    <td>{u.remarks}</td>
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
