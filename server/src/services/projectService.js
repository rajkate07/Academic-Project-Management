import { query } from "../config/db.js";

export async function generateUniqueProjectCode() {
  const year = new Date().getUTCFullYear();
  const prefix = `APM-${year}-`;

  const { rows } = await query(
    "SELECT project_code FROM projects WHERE project_code LIKE $1",
    [`${prefix}%`]
  );

  let maxSeq = 0;
  const regex = new RegExp(`^APM-${year}-(\\d+)$`);
  for (const row of rows) {
    const match = regex.exec(row.project_code);
    if (match) {
      maxSeq = Math.max(maxSeq, Number(match[1]));
    }
  }

  let nextSeq = maxSeq + 1;
  while (true) {
    const candidate = `${prefix}${String(nextSeq).padStart(4, "0")}`;
    const existing = await query("SELECT id FROM projects WHERE project_code = $1", [
      candidate,
    ]);
    if (existing.rows.length === 0) {
      return candidate;
    }
    nextSeq += 1;
  }
}

export async function getTeacherAnalytics(teacherId) {
  const { rows: projects } = await query(
    "SELECT id, project_code, title, project_status, evaluation_status, deadline FROM projects WHERE teacher_id = $1 ORDER BY created_at DESC",
    [teacherId]
  );

  const totalProjects = projects.length;
  const activeProjects = projects.filter((p) => p.project_status === "Active").length;
  const completedProjects = projects.filter((p) => p.project_status === "Completed").length;
  const archivedProjects = projects.filter((p) => p.project_status === "Archived").length;
  const pendingProjects = projects.filter(
    (p) => p.project_status === "Active" && p.evaluation_status === "Pending"
  ).length;

  const studentCountRes = await query("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student'");
  const studentCount = Number(studentCountRes.rows[0]?.cnt || 0);

  const assignedRes = await query(
    `SELECT COUNT(DISTINCT pm.student_id) AS cnt
     FROM project_members pm
     JOIN projects p ON p.id = pm.project_id
     WHERE p.teacher_id = $1`,
    [teacherId]
  );
  const assignedStudentCount = Number(assignedRes.rows[0]?.cnt || 0);

  const progressValues = [];
  const chartProjectLabels = [];
  const chartProjectProgress = [];

  const statusCounts = {
    "Not Started": 0,
    "In Progress": 0,
    Submitted: 0,
    "Under Review": 0,
    Completed: 0,
  };

  for (const project of projects) {
    const latestRes = await query(
      `SELECT progress, status FROM progress_updates
       WHERE project_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [project.id]
    );
    const latest = latestRes.rows[0];
    const pct = latest ? Number(latest.progress) : 0;
    progressValues.push(pct);
    chartProjectLabels.push(project.project_code);
    chartProjectProgress.push(pct);

    if (project.project_status === "Completed") {
      statusCounts.Completed += 1;
    } else if (latest && Object.hasOwn(statusCounts, latest.status)) {
      statusCounts[latest.status] += 1;
    } else {
      statusCounts["Not Started"] += 1;
    }
  }

  const averageProgress =
    progressValues.length > 0
      ? Number(
          (progressValues.reduce((sum, v) => sum + v, 0) / progressValues.length).toFixed(1)
        )
      : 0;

  return {
    total_projects: totalProjects,
    active_projects: activeProjects,
    completed_projects: completedProjects,
    archived_projects: archivedProjects,
    pending_projects: pendingProjects,
    student_count: studentCount,
    assigned_student_count: assignedStudentCount,
    average_progress: averageProgress,
    chart_project_labels: chartProjectLabels,
    chart_project_progress: chartProjectProgress,
    chart_status_labels: Object.keys(statusCounts),
    chart_status_values: Object.values(statusCounts),
  };
}
