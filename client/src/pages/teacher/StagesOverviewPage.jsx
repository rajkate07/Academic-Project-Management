import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "../../components/Layout.jsx";
import { ProjectStagesPanel } from "../../components/ProjectStagesPanel.jsx";
import { apiRequest } from "../../services/api.js";

export function StagesOverviewPage() {
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/api/projects")
      .then((res) => {
        const list = res.projects || [];
        setProjects(list);
        if (list.length > 0) {
          setSelectedProjectId(String(list[0].id));
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const filteredProjects = projects.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return p.project_code.toLowerCase().includes(q) || p.title.toLowerCase().includes(q);
  });

  return (
    <Layout title="Development Stages & Submissions">
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Select Project to Manage Stages &amp; Reviews</h2>
            <span className="text-muted">
              Configure stages, track student progress, and review uploaded documents directly.
            </span>
          </div>
          <Link to="/teacher/projects" className="btn btn-secondary btn-sm">
            All Projects
          </Link>
        </div>

        {loading ? (
          <p className="text-muted mb-0">Loading projects...</p>
        ) : projects.length === 0 ? (
          <p className="text-muted mb-0">
            No projects found. <Link to="/teacher/projects/create">Create a project first</Link>.
          </p>
        ) : (
          <div className="d-flex gap-1 flex-wrap align-center">
            <input
              type="text"
              className="form-control"
              style={{ maxWidth: 260 }}
              placeholder="Filter by Project ID or Title..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="form-control"
              style={{ flex: 1, minWidth: 260 }}
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
            >
              {filteredProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_code} — {p.title} ({p.project_status})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {selectedProjectId && (
        <ProjectStagesPanel projectId={Number(selectedProjectId)} showSubmissions={false} />
      )}
    </Layout>
  );
}
