import { useEffect, useState } from "react";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

export function AdminFacultyPage() {
  const [faculty, setFaculty] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  // Add Faculty Form State
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState({
    full_name: "",
    department: "",
    email: "",
    mobile_number: "",
    password: "",
  });
  const [addError, setAddError] = useState("");
  const [addSuccessNotice, setAddSuccessNotice] = useState(null);
  const [addingFaculty, setAddingFaculty] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const facRes = await apiRequest("/api/admin/faculty");
      setFaculty(facRes.faculty || []);
      const logsRes = await apiRequest("/api/admin/audit-logs");
      setAuditLogs(logsRes.logs || []);
    } catch (err) {
      setStatusMessage("Error loading admin data: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCreateFaculty = async (e) => {
    e.preventDefault();
    setAddError("");
    setAddSuccessNotice(null);
    setAddingFaculty(true);

    try {
      const res = await apiRequest("/api/admin/faculty", {
        method: "POST",
        body: JSON.stringify(addForm),
      });
      setAddSuccessNotice({
        message: res.message,
        tempPass: res.temporary_password,
      });
      setAddForm({
        full_name: "",
        department: "",
        email: "",
        mobile_number: "",
        password: "",
      });
      fetchData();
    } catch (err) {
      setAddError(err.message);
    } finally {
      setAddingFaculty(false);
    }
  };

  const handleUpdateStatus = async (facultyId, newStatus) => {
    setActionBusy(true);
    setStatusMessage("");
    try {
      const res = await apiRequest(`/api/admin/faculty/${facultyId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: newStatus }),
      });
      setStatusMessage(res.message);
      fetchData();
    } catch (err) {
      setStatusMessage("Failed to update status: " + err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteFaculty = async (facultyMember) => {
    if (
      !window.confirm(
        `Are you sure you want to permanently delete faculty "${facultyMember.full_name}" (${facultyMember.email}) from the database? This will also delete any projects created by this faculty member.`
      )
    ) {
      return;
    }
    setActionBusy(true);
    setStatusMessage("");
    try {
      const res = await apiRequest(`/api/admin/faculty/${facultyMember.id}`, {
        method: "DELETE",
      });
      setStatusMessage(res.message);
      fetchData();
    } catch (err) {
      setStatusMessage("Failed to delete faculty: " + err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case "approved":
        return <span className="badge badge-success">Approved</span>;
      case "pending_approval":
        return <span className="badge badge-warning">Pending Approval</span>;
      case "rejected":
        return <span className="badge badge-danger">Rejected</span>;
      case "suspended":
        return <span className="badge badge-secondary">Suspended</span>;
      default:
        return <span className="badge">{status}</span>;
    }
  };

  return (
    <Layout title="Administrator Control Panel">
      {/* Top Banner with Add Faculty Button */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Faculty Management</h2>
            <p className="text-muted" style={{ margin: "4px 0 0" }}>
              Approve pending registrations or directly onboard faculty/teachers.
            </p>
          </div>
          <button
            className={`btn ${showAddForm ? "btn-secondary" : "btn-primary"} btn-sm`}
            onClick={() => setShowAddForm(!showAddForm)}
          >
            {showAddForm ? "Close Form" : "+ Add Faculty Directly"}
          </button>
        </div>

        {/* Add Faculty Form Collapsible */}
        {showAddForm && (
          <div style={{ marginTop: 16, padding: 16, background: "var(--surface-alt, #f8fafc)", borderRadius: 8, border: "1px solid var(--border)" }}>
            <h3 style={{ margin: "0 0 12px" }}>Add New Faculty Member</h3>
            <p className="text-muted" style={{ fontSize: "0.9rem", marginTop: 0 }}>
              Faculty members added by Admin are <strong>automatically approved</strong> and can immediately log in to manage projects.
            </p>

            {addError && <div className="alert alert-danger">{addError}</div>}
            {addSuccessNotice && (
              <div className="alert alert-success">
                <div><strong>Success:</strong> {addSuccessNotice.message}</div>
                {addSuccessNotice.tempPass && (
                  <div style={{ marginTop: 6 }}>
                    Generated Password: <code style={{ fontSize: "1.05rem" }}>{addSuccessNotice.tempPass}</code>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleCreateFaculty} className="form-grid">
              <div className="form-group">
                <label>Full Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Dr. Rajesh Gavali"
                  value={addForm.full_name}
                  onChange={(e) => setAddForm({ ...addForm, full_name: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Department *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Master of Computer Applications (MCA)"
                  value={addForm.department}
                  onChange={(e) => setAddForm({ ...addForm, department: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Official Email Address *</label>
                <input
                  type="email"
                  required
                  placeholder="rajeshgawali@sinhgad.edu"
                  value={addForm.email}
                  onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Mobile Number *</label>
                <input
                  type="tel"
                  required
                  placeholder="+919876543210"
                  value={addForm.mobile_number}
                  onChange={(e) => setAddForm({ ...addForm, mobile_number: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Custom Password (Optional)</label>
                <input
                  type="password"
                  placeholder="Leave blank to auto-generate a secure random password"
                  value={addForm.password}
                  onChange={(e) => setAddForm({ ...addForm, password: e.target.value })}
                />
              </div>

              <button type="submit" className="btn btn-primary" disabled={addingFaculty}>
                {addingFaculty ? "Creating Faculty..." : "Create & Approve Faculty Account"}
              </button>
            </form>
          </div>
        )}

        {statusMessage && <div className="alert alert-info mt-2">{statusMessage}</div>}

        {/* Faculty List Table */}
        <div style={{ marginTop: 20 }}>
          {loading ? (
            <div>Loading faculty accounts...</div>
          ) : faculty.length === 0 ? (
            <div className="empty-state">No faculty accounts found.</div>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Faculty Name</th>
                    <th>Department</th>
                    <th>Email</th>
                    <th>Mobile</th>
                    <th>Status</th>
                    <th>Registered</th>
                    <th>Admin Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {faculty.map((f) => (
                    <tr key={f.id}>
                      <td><strong>{f.full_name}</strong></td>
                      <td>{f.department || "—"}</td>
                      <td>{f.email}</td>
                      <td>{f.mobile_number}</td>
                      <td>{getStatusBadge(f.account_status)}</td>
                      <td>{new Date(f.created_at).toLocaleDateString()}</td>
                      <td>
                        <div className="btn-group" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {f.account_status !== "approved" && (
                            <button
                              className="btn btn-success btn-sm"
                              disabled={actionBusy}
                              onClick={() => handleUpdateStatus(f.id, "approved")}
                            >
                              Approve
                            </button>
                          )}
                          {f.account_status !== "rejected" && f.account_status !== "approved" && (
                            <button
                              className="btn btn-warning btn-sm"
                              disabled={actionBusy}
                              onClick={() => handleUpdateStatus(f.id, "rejected")}
                            >
                              Reject
                            </button>
                          )}
                          {f.account_status === "approved" && (
                            <button
                              className="btn btn-secondary btn-sm"
                              disabled={actionBusy}
                              onClick={() => handleUpdateStatus(f.id, "suspended")}
                            >
                              Suspend
                            </button>
                          )}
                          <button
                            className="btn btn-danger btn-sm"
                            disabled={actionBusy}
                            onClick={() => handleDeleteFaculty(f)}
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
      </div>

      {/* Audit Logs */}
      <div className="card" style={{ marginTop: 24 }}>
        <div className="card-header">
          <h2 className="card-title">System Audit Log</h2>
          <span className="badge badge-secondary">{auditLogs.length} Entries</span>
        </div>
        {auditLogs.length === 0 ? (
          <div className="empty-state">No audit logs recorded yet.</div>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.slice(0, 15).map((log) => (
                  <tr key={log.id}>
                    <td>{new Date(log.created_at).toLocaleString()}</td>
                    <td>{log.actor_name ? `${log.actor_name} (${log.actor_email})` : "System / Self"}</td>
                    <td><code>{log.action}</code></td>
                    <td>{log.target_type} #{log.target_id}</td>
                    <td>{log.ip_address || "—"}</td>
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
