import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "./components/ProtectedRoute.jsx";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { HomePage } from "./pages/HomePage.jsx";
import { LoginPage } from "./pages/LoginPage.jsx";
import { ProfilePage } from "./pages/ProfilePage.jsx";
import { VerifyPhonePage } from "./pages/VerifyPhonePage.jsx";
import { RegisterFacultyPage } from "./pages/auth/RegisterFacultyPage.jsx";
import { ForgotPasswordPage } from "./pages/auth/ForgotPasswordPage.jsx";
import { ResetPasswordPage } from "./pages/auth/ResetPasswordPage.jsx";
import { MandatoryChangePasswordPage } from "./pages/auth/MandatoryChangePasswordPage.jsx";
import { AdminFacultyPage } from "./pages/admin/AdminFacultyPage.jsx";
import { ProgressUpdatePage } from "./pages/student/ProgressUpdatePage.jsx";
import { StageSubmissionPage } from "./pages/student/StageSubmissionPage.jsx";
import { StudentDashboard } from "./pages/student/StudentDashboard.jsx";
import { StudentProjectPage } from "./pages/student/StudentProjectPage.jsx";
import { AddStudentPage } from "./pages/teacher/AddStudentPage.jsx";
import { AssignStudentsPage } from "./pages/teacher/AssignStudentsPage.jsx";
import { CreateProjectPage } from "./pages/teacher/CreateProjectPage.jsx";
import { EditProjectPage } from "./pages/teacher/EditProjectPage.jsx";
import { EditStudentPage } from "./pages/teacher/EditStudentPage.jsx";
import { ProjectDetailPage } from "./pages/teacher/ProjectDetailPage.jsx";
import { ProjectsListPage } from "./pages/teacher/ProjectsListPage.jsx";
import { ReportsPage } from "./pages/teacher/ReportsPage.jsx";
import { StagesOverviewPage } from "./pages/teacher/StagesOverviewPage.jsx";
import { StudentDetailPage } from "./pages/teacher/StudentDetailPage.jsx";
import { StudentsListPage } from "./pages/teacher/StudentsListPage.jsx";
import { TeacherDashboard } from "./pages/teacher/TeacherDashboard.jsx";

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.must_change_password) return <Navigate to="/change-password" replace />;
  if (user.role === "admin") return <Navigate to="/admin/faculty" replace />;
  if (user.role === "teacher") return <Navigate to="/teacher/dashboard" replace />;
  return <Navigate to={user.phone_verified ? "/student/dashboard" : "/verify-phone"} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register-faculty" element={<RegisterFacultyPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route
            path="/change-password"
            element={
              <ProtectedRoute requireVerifiedPhone={false}>
                <MandatoryChangePasswordPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/faculty"
            element={
              <ProtectedRoute role="admin" requireVerifiedPhone={false}>
                <AdminFacultyPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/verify-phone"
            element={
              <ProtectedRoute role="student" requireVerifiedPhone={false}>
                <VerifyPhonePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute requireVerifiedPhone={false}>
                <ProfilePage />
              </ProtectedRoute>
            }
          />

          {/* Teacher Routes */}
          <Route
            path="/teacher/dashboard"
            element={
              <ProtectedRoute role="teacher">
                <TeacherDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/students"
            element={
              <ProtectedRoute role="teacher">
                <StudentsListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/students/add"
            element={
              <ProtectedRoute role="teacher">
                <AddStudentPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/students/:studentId"
            element={
              <ProtectedRoute role="teacher">
                <StudentDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/students/:studentId/edit"
            element={
              <ProtectedRoute role="teacher">
                <EditStudentPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/projects"
            element={
              <ProtectedRoute role="teacher">
                <ProjectsListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/projects/create"
            element={
              <ProtectedRoute role="teacher">
                <CreateProjectPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/projects/:projectId"
            element={
              <ProtectedRoute role="teacher">
                <ProjectDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/projects/:projectId/edit"
            element={
              <ProtectedRoute role="teacher">
                <EditProjectPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/projects/:projectId/assign"
            element={
              <ProtectedRoute role="teacher">
                <AssignStudentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/reports"
            element={
              <ProtectedRoute role="teacher">
                <ReportsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher/stages"
            element={
              <ProtectedRoute role="teacher">
                <StagesOverviewPage />
              </ProtectedRoute>
            }
          />

          {/* Student Routes */}
          <Route
            path="/student/dashboard"
            element={
              <ProtectedRoute role="student">
                <StudentDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/student/projects/:projectId"
            element={
              <ProtectedRoute role="student">
                <StudentProjectPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/student/projects/:projectId/progress"
            element={
              <ProtectedRoute role="student">
                <ProgressUpdatePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/student/projects/:projectId/stages/submit"
            element={
              <ProtectedRoute role="student">
                <StageSubmissionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/student/projects/:projectId/stages/:stageId/submit"
            element={
              <ProtectedRoute role="student">
                <StageSubmissionPage />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
