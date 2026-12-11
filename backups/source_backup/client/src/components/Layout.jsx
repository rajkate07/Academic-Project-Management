import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { LogoutConfirmModal } from "./LogoutConfirmModal.jsx";

export function Layout({ title, children }) {
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const navigate = useNavigate();

  const handleConfirmLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      setLogoutModalOpen(false);
      navigate("/", { replace: true, state: { loggedOut: true } });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-badge">APM</div>
          <div className="brand-text">
            <strong>Academic Projects Management</strong>
          </div>
        </div>

        <nav className="sidebar-nav" onClick={() => setSidebarOpen(false)}>
          {user?.role === "admin" && (
            <>
              <div className="nav-section-label">Admin Control Panel</div>
              <NavLink to="/admin/faculty" className="nav-link">
                Faculty Registrations
              </NavLink>
            </>
          )}

          {(user?.role === "teacher" || user?.role === "admin") && (
            <>
              <div className="nav-section-label">Teacher Workspace</div>
              <NavLink to="/teacher/dashboard" className="nav-link">
                Dashboard
              </NavLink>
              <NavLink to="/teacher/projects" className="nav-link">
                Projects
              </NavLink>
              <NavLink to="/teacher/stages" className="nav-link">
                Development Stages
              </NavLink>
              <NavLink to="/teacher/projects/create" className="nav-link">
                Create Project
              </NavLink>
              <NavLink to="/teacher/students" className="nav-link">
                Students
              </NavLink>
              <NavLink to="/teacher/students/add" className="nav-link">
                Add Student
              </NavLink>
              <NavLink to="/teacher/reports" className="nav-link">
                Reports &amp; Analytics
              </NavLink>
            </>
          )}

          {user?.role === "student" && (
            <>
              <div className="nav-section-label">Student Workspace</div>
              <NavLink to="/student/dashboard" className="nav-link">
                Dashboard
              </NavLink>
              {!user.phone_verified && (
                <NavLink to="/verify-phone" className="nav-link">
                  Verify Phone (Required)
                </NavLink>
              )}
            </>
          )}

          <div className="nav-section-label">Account</div>
          <Link to="/profile" className="nav-link">
            My Profile
          </Link>
          <button
            type="button"
            onClick={() => setLogoutModalOpen(true)}
            className="btn btn-secondary btn-sm btn-block mt-1"
          >
            Log Out
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <span className="user-name">{user?.full_name}</span>
            <span className="user-role">{user?.role}</span>
          </div>
        </div>
      </aside>

      <div className="main-wrapper">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="menu-toggle"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle navigation"
            >
              &#9776;
            </button>
            <h1 className="page-title">{title}</h1>
          </div>
          <div>
            {user?.role === "student" ? (
              user.phone_verified ? (
                <span className="badge badge-success">Phone Verified</span>
              ) : (
                <span className="badge badge-warning">Phone Unverified</span>
              )
            ) : (
              <span className="badge badge-primary">Teacher Admin</span>
            )}
          </div>
        </header>

        <main className="main-content">{children}</main>
      </div>

      <LogoutConfirmModal
        isOpen={logoutModalOpen}
        busy={loggingOut}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleConfirmLogout}
      />
    </div>
  );
}
