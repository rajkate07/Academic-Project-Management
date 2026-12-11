import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

const DEVELOPERS = [
  {
    initials: "RK",
    name: "Rajnandan Umesh Kate",
    role: "MCA Student | Full-Stack Developer",
    photo: "/images/Raj Photo.jpeg",
  },
  {
    initials: "RG",
    name: "Rushikesh Sunil Gaikwad",
    role: "MCA Student | Full-Stack Developer",
    photo: "/images/rushi Photo.jpeg",
  },
];

export function HomePage() {
  const { user } = useAuth();

  const getDashboardPath = () => {
    if (!user) return "/login";
    if (user.must_change_password) return "/change-password";
    if (user.role === "admin") return "/admin/faculty";
    if (user.role === "teacher") return "/teacher/dashboard";
    return user.phone_verified ? "/student/dashboard" : "/verify-phone";
  };

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className="editorial-home">
      {/* Header */}
      <header className="editorial-header">
        <div className="editorial-container editorial-header-inner">
          <Link to="/" className="editorial-brand">
            <span className="editorial-brand-title">A P M</span>
            <span className="editorial-brand-sub"><b>ACADEMIC PROJECT MANAGEMENT</b></span>
          </Link>

          <nav className="editorial-nav" aria-label="Primary Navigation">
            {user ? (
              <Link to={getDashboardPath()} className="editorial-nav-cta">
                Dashboard
              </Link>
            ) : (
              <>
                <Link to="/login?role=student" className="editorial-nav-link">
                  Student Login
                </Link>
                <Link to="/login?role=faculty" className="editorial-nav-link">
                  Faculty Login
                </Link>
                <button
                  type="button"
                  className="editorial-nav-link editorial-nav-btn"
                  onClick={() => scrollToSection("about")}
                >
                  About
                </button>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section
        className="editorial-hero"
        style={{ backgroundImage: "url('/images/hero-workspace.jpg')" }}
      >
        <div className="editorial-hero-overlay" />
        <div className="editorial-container editorial-hero-content">
          <h1 className="editorial-hero-title">

            <br />
            Projects Into Progress.
          </h1>
          <p className="editorial-hero-desc">
            A smarter way for students and faculty to collaborate, manage academic projects and track progress.
          </p>
          <button
            type="button"
            className="editorial-btn-dark"
            onClick={() => scrollToSection("platform")}
          >
            <span>Explore the Platform</span>
            <span aria-hidden="true">&rarr;</span>
          </button>
        </div>
      </section>

      {/* Platform Introduction */}
      <section id="platform" className="editorial-section editorial-platform">
        <div className="editorial-container">
          <div className="editorial-section-head">
            <h2>One Platform. Two Perspectives.</h2>
            <p>
              Academic Project Management brings students and faculty together in one organized space to plan projects, monitor progress and manage academic work.
            </p>
          </div>

          <div className="editorial-cards-grid">
            <article className="editorial-card">
              <div className="editorial-card-icon" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                  <path d="M6 12v5c3 3 9 3 12 0v-5" />
                </svg>
              </div>
              <h3>For Students</h3>
              <p>
                Access assigned projects, submit progress updates, upload reports and collaborate with project members.
              </p>
              <Link to="/login?role=student" className="editorial-btn-dark editorial-card-btn">
                Student Login
              </Link>
            </article>

            <article className="editorial-card">
              <div className="editorial-card-icon" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                  <line x1="8" y1="21" x2="16" y2="21" />
                  <line x1="12" y1="17" x2="12" y2="21" />
                </svg>
              </div>
              <h3>For Faculty</h3>
              <p>
                Create projects, assign students, monitor individual contributions, provide feedback and evaluate submissions.
              </p>
              <Link to="/login?role=faculty" className="editorial-btn-dark editorial-card-btn">
                Faculty Login
              </Link>
            </article>
          </div>
        </div>
      </section>

      {/* About the Developers */}
      <section id="about" className="editorial-section editorial-about">
        <div className="editorial-container">
          <div className="editorial-section-head">
            <span className="editorial-eyebrow">The people behind the project</span>
            <h2>About the Developers</h2>
            <p>
              Academic Project Management is developed as an academic project to simplify collaboration between students and faculty through organized project tracking and progress management.
            </p>
          </div>

          <div className="editorial-devs-grid">
            {DEVELOPERS.map((dev) => (
              <div key={dev.name} className="editorial-dev-card">
                <div className="editorial-dev-avatar" aria-hidden="true">
                  {dev.photo ? (
                    <img src={dev.photo} alt={dev.name} />
                  ) : (
                    <span>{dev.initials}</span>
                  )}
                </div>
                <div className="editorial-dev-info">
                  <h3>{dev.name}</h3>
                  <p className="editorial-dev-role">{dev.role}</p>
                  <div className="editorial-skills">
                    {["React", "Node.js", "MySQL", "Python"].map((skill) => (
                      <span key={skill} className="editorial-skill-tag">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Minimal Footer */}
      <footer className="editorial-footer">
        <div className="editorial-container editorial-footer-inner">
          <span className="editorial-footer-brand">Academic Project Management</span>
          <span className="editorial-footer-copy">
            &copy; {new Date().getFullYear()} Academic Project Management. All rights reserved.
          </span>
        </div>
      </footer>
    </div>
  );
}
