import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "../components/Layout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest } from "../services/api.js";

export function ProfilePage() {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [notice, setNotice] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectSearch, setProjectSearch] = useState("");

  useEffect(() => {
    if (user?.role === "teacher" || user?.role === "admin") {
      apiRequest("/api/projects")
        .then((res) => setProjects(res.projects || []))
        .catch(() => {});
    }
  }, [user]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setNotice(null);
    try {
      const data = await apiRequest("/api/auth/profile/password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      setNotice({ level: "success", text: data.message });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setNotice({ level: "danger", text: err.message });
    }
  };

  return (
    <Layout title="My Profile">
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Account Information</h2>
            <span className="badge badge-primary">{user?.role}</span>
          </div>
          <table className="table">
            <tbody>
              <tr>
                <th>Full Name</th>
                <td>{user?.full_name}</td>
              </tr>
              {user?.roll_number && (
                <tr>
                  <th>Roll Number</th>
                  <td>{user.roll_number}</td>
                </tr>
              )}
              <tr>
                <th>Email</th>
                <td>{user?.email}</td>
              </tr>
              <tr>
                <th>Registered Mobile</th>
                <td>
                  {user?.mobile_number}{" "}
                  {user?.role === "student" && (
                    <span className={`badge ${user.phone_verified ? "badge-success" : "badge-warning"}`}>
                      {user.phone_verified ? "Verified" : "Not Verified"}
                    </span>
                  )}
                </td>
              </tr>
            </tbody>
          </table>
          {user?.role === "student" && (
            <p className="form-hint mt-1">
              Students cannot change their registered mobile number directly. Contact your teacher if it needs updating.
            </p>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Change Password</h2>
          </div>
          {notice && <div className={`alert alert-${notice.level}`}>{notice.text}</div>}
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label">Current Password</label>
              <input
                type="password"
                className="form-control"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">New Password</label>
              <input
                type="password"
                className="form-control"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Confirm New Password</label>
              <input
                type="password"
                className="form-control"
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary">
              Update Password
            </button>
          </form>
        </div>
      </div>

      {(user?.role === "teacher" || user?.role === "admin") && (
        <div className="card mt-2">
          <div className="card-header">
            <h2 className="card-title">Search Guided Projects</h2>
            <input
              type="text"
              className="form-control"
              style={{ maxWidth: 320 }}
              placeholder="Search by Project ID or Title..."
              value={projectSearch}
              onChange={(e) => setProjectSearch(e.target.value)}
            />
          </div>
          {projects.filter((p) => {
            const q = projectSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              p.project_code.toLowerCase().includes(q) ||
              p.title.toLowerCase().includes(q)
            );
          }).length === 0 ? (
            <p className="text-muted mb-0">No matching projects found.</p>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Project ID</th>
                    <th>Title</th>
                    <th>Status</th>
                    <th>Progress</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {projects
                    .filter((p) => {
                      const q = projectSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        p.project_code.toLowerCase().includes(q) ||
                        p.title.toLowerCase().includes(q)
                      );
                    })
                    .map((p) => (
                      <tr key={p.id}>
                        <td><strong>{p.project_code}</strong></td>
                        <td>{p.title}</td>
                        <td><span className="badge badge-primary">{p.project_status}</span></td>
                        <td>{p.overall_progress ?? p.latest_progress}%</td>
                        <td>
                          <Link to={`/teacher/projects/${p.id}`} className="btn btn-secondary btn-sm">
                            Open
                          </Link>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Layout>
  );
}
