import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export function ProtectedRoute({ role, requireVerifiedPhone = true, children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="auth-page">
        <div className="card">Loading session...</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (role && user.role !== role && !(role === "teacher" && user.role === "admin")) {
    if (user.role === "admin") return <Navigate to="/admin/faculty" replace />;
    if (user.role === "teacher") return <Navigate to="/teacher/dashboard" replace />;
    return <Navigate to="/student/dashboard" replace />;
  }

  // Force mandatory password change if flagged
  if (user.must_change_password && window.location.pathname !== "/change-password") {
    return <Navigate to="/change-password" replace />;
  }

  if (requireVerifiedPhone && user.role === "student" && !user.phone_verified) {
    return <Navigate to="/verify-phone" replace />;
  }

  return children;
}
