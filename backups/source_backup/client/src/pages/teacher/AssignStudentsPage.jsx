import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function AssignStudentsPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [students, setStudents] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest(`/api/projects/${projectId}/assign`)
      .then((res) => {
        setProject(res.project);
        setStudents(res.all_students || []);
        setSelectedIds(new Set(res.assigned_ids || []));
      })
      .catch((err) => setError(err.message));
  }, [projectId]);

  const toggleStudent = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await apiRequest(`/api/projects/${projectId}/assign`, {
        method: "PUT",
        body: JSON.stringify({ student_ids: Array.from(selectedIds) }),
      });
      navigate(`/teacher/projects/${projectId}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout title={`Assign Students ${project ? `to ${project.project_code}` : ""}`}>
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="card-header">
          <div>
            <h2 className="card-title">{project?.title || "Loading..."}</h2>
            {project && (
              <span className="text-muted">
                Project ID: <strong>{project.project_code}</strong>
              </span>
            )}
          </div>
          <Link to={`/teacher/projects/${projectId}`} className="btn btn-secondary btn-sm">
            Back to Project
          </Link>
        </div>

        {error && <div className="alert alert-danger">{error}</div>}

        {students.length === 0 ? (
          <p className="text-muted">
            No active student accounts exist yet.{" "}
            <Link to="/teacher/students/add">Register a student first</Link>.
          </p>
        ) : (
          <form onSubmit={handleSave}>
            <div className="table-responsive mb-2">
              <table className="table">
                <thead>
                  <tr>
                    <th>Assign</th>
                    <th>Roll No.</th>
                    <th>Student Name</th>
                    <th>Email</th>
                    <th>Phone Status</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(s.id)}
                          onChange={() => toggleStudent(s.id)}
                        />
                      </td>
                      <td><strong>{s.roll_number}</strong></td>
                      <td>{s.full_name}</td>
                      <td>{s.email}</td>
                      <td>
                        <span className={`badge ${s.phone_verified ? "badge-success" : "badge-warning"}`}>
                          {s.phone_verified ? "Verified" : "Unverified"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : "Save Student Assignments"}
            </button>
          </form>
        )}
      </div>
    </Layout>
  );
}
