import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import { Bar, Doughnut } from "react-chartjs-2";
import { Layout } from "../../components/Layout.jsx";
import { apiRequest } from "../../services/api.js";

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

export function ReportsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/api/teacher/reports")
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  if (error) {
    return (
      <Layout title="Reports & Analytics">
        <div className="alert alert-danger">{error}</div>
      </Layout>
    );
  }
  if (!data) {
    return (
      <Layout title="Reports & Analytics">
        <div className="card">Loading reports...</div>
      </Layout>
    );
  }

  const { analytics, projects } = data;

  const barData = {
    labels: analytics.chart_project_labels,
    datasets: [
      {
        label: "Latest Progress (%)",
        data: analytics.chart_project_progress,
        backgroundColor: "#1d4ed8",
        borderRadius: 6,
      },
    ],
  };

  const doughnutData = {
    labels: analytics.chart_status_labels,
    datasets: [
      {
        data: analytics.chart_status_values,
        backgroundColor: ["#94a3b8", "#2563eb", "#0284c7", "#d97706", "#16a34a"],
      },
    ],
  };

  return (
    <Layout title="Reports & Analytics">
      <div className="grid-stats">
        <div className="stat-card">
          <div className="stat-label">Total Projects</div>
          <div className="stat-value">{analytics.total_projects}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Active Projects</div>
          <div className="stat-value">{analytics.active_projects}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Completed Projects</div>
          <div className="stat-value">{analytics.completed_projects}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending Evaluation</div>
          <div className="stat-value">{analytics.pending_projects}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Registered Students</div>
          <div className="stat-value">{analytics.student_count}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Average Progress</div>
          <div className="stat-value">{analytics.average_progress}%</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Progress by Project (%)</h2>
          </div>
          {analytics.chart_project_labels.length > 0 ? (
            <Bar
              data={barData}
              options={{ responsive: true, scales: { y: { beginAtZero: true, max: 100 } } }}
            />
          ) : (
            <p className="text-muted mb-0">Create projects to view database-backed progress charts.</p>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Projects by Current Status</h2>
          </div>
          {analytics.total_projects > 0 ? (
            <Doughnut data={doughnutData} options={{ responsive: true }} />
          ) : (
            <p className="text-muted mb-0">No project data available yet.</p>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Project Summary Table</h2>
        </div>
        {projects.length === 0 ? (
          <p className="text-muted mb-0">No projects created yet.</p>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Project ID</th>
                  <th>Title</th>
                  <th>Assigned Students</th>
                  <th>Latest Progress</th>
                  <th>Project Status</th>
                  <th>Evaluation</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.project_code}</strong></td>
                    <td>
                      <Link to={`/teacher/projects/${p.id}`}>{p.title}</Link>
                    </td>
                    <td>{p.member_count}</td>
                    <td>{p.latest_progress}%</td>
                    <td>{p.project_status}</td>
                    <td>{p.evaluation_status}</td>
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
