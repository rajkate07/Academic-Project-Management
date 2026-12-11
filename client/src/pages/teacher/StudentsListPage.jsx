import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function StudentsListPage() {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deletingId, setDeletingId] = useState(null);

  const fetchStudents = useCallback((q = "") => {
    const query = q ? `?q=${encodeURIComponent(q)}` : "";
    apiRequest(`/api/teacher/students${query}`)
      .then((res) => setStudents(res.students || []))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    fetchStudents();
  }, [fetchStudents]);

  const handleSearch = (e) => {
    e.preventDefault();
    fetchStudents(search);
  };

  const handleDeleteStudent = async (student) => {
    if (!window.confirm(`Are you sure you want to remove student "${student.full_name}" (${student.roll_number})? This will unassign them from all projects.`)) {
      return;
    }
    setDeletingId(student.id);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest(`/api/teacher/students/${student.id}`, {
        method: "DELETE",
      });
      setNotice(res.message);
      fetchStudents(search);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Layout title="Registered Students">
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Student Directory ({students.length})</h2>
          <Link to="/teacher/students/add" className="btn btn-primary btn-sm">
            + Add Student
          </Link>
        </div>

        {error && <div className="alert alert-danger">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <form onSubmit={handleSearch} className="d-flex gap-1 mb-2 flex-wrap">
          <input
            type="text"
            className="form-control"
            style={{ maxWidth: 340 }}
            placeholder="Search by name, roll number, email, or mobile..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="submit" className="btn btn-secondary">
            Search
          </button>
          {search && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSearch("");
                fetchStudents("");
              }}
            >
              Clear
            </button>
          )}
        </form>

        {students.length === 0 ? (
          <p className="text-muted mb-0">No students found.</p>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Roll No.</th>
                  <th>Full Name</th>
                  <th>Department</th>
                  <th>Email</th>
                  <th>Mobile</th>
                  <th>Phone Verified</th>
                  <th>Account</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.roll_number}</strong></td>
                    <td>{s.full_name}</td>
                    <td>{s.department || "—"}</td>
                    <td>{s.email}</td>
                    <td>{s.mobile_number}</td>
                    <td>
                      <span className={`badge ${s.phone_verified ? "badge-success" : "badge-warning"}`}>
                        {s.phone_verified ? "Verified" : "Pending"}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${s.is_active ? "badge-primary" : "badge-danger"}`}>
                        {s.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td>
                      <div className="d-flex gap-1 flex-wrap">
                        <Link to={`/teacher/students/${s.id}`} className="btn btn-secondary btn-sm">
                          View
                        </Link>
                        <Link to={`/teacher/students/${s.id}/edit`} className="btn btn-secondary btn-sm">
                          Edit
                        </Link>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={deletingId === s.id}
                          onClick={() => handleDeleteStudent(s)}
                        >
                          {deletingId === s.id ? "Removing..." : "Remove"}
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
