import re
from datetime import datetime, timezone
from app.models.project import ProgressUpdate, Project, ProjectMember
from app.models.user import User


def generate_unique_project_code() -> str:
    year = datetime.now(timezone.utc).year
    prefix = f"APM-{year}-"
    rows = Project.query.with_entities(Project.project_code).filter(
        Project.project_code.like(f"{prefix}%")
    ).all()

    pattern = re.compile(rf"^APM-{year}-(\d+)$")
    max_seq = 0
    for (code,) in rows:
        match = pattern.match(code or "")
        if match:
            max_seq = max(max_seq, int(match.group(1)))

    next_seq = max_seq + 1
    while True:
        candidate = f"{prefix}{next_seq:04d}"
        exists = Project.query.with_entities(Project.id).filter_by(project_code=candidate).first()
        if exists is None:
            return candidate
        next_seq += 1


def get_teacher_analytics(teacher_id: int) -> dict:
    projects = (
        Project.query.filter_by(teacher_id=teacher_id)
        .order_by(Project.created_at.desc())
        .all()
    )

    total_projects = len(projects)
    active_projects = sum(1 for p in projects if p.project_status == "Active")
    completed_projects = sum(1 for p in projects if p.project_status == "Completed")
    archived_projects = sum(1 for p in projects if p.project_status == "Archived")
    pending_projects = sum(
        1 for p in projects if p.project_status == "Active" and p.evaluation_status == "Pending"
    )

    student_count = User.query.filter_by(role="student").count()
    assigned_student_count = (
        ProjectMember.query.join(Project, Project.id == ProjectMember.project_id)
        .filter(Project.teacher_id == teacher_id)
        .with_entities(ProjectMember.student_id)
        .distinct()
        .count()
    )

    progress_values = []
    chart_project_labels = []
    chart_project_progress = []

    status_counts = {
        "Not Started": 0,
        "In Progress": 0,
        "Submitted": 0,
        "Under Review": 0,
        "Completed": 0,
    }

    for project in projects:
        latest = (
            ProgressUpdate.query.filter_by(project_id=project.id)
            .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc())
            .first()
        )
        pct = int(latest.progress) if latest else 0
        progress_values.append(pct)
        chart_project_labels.append(project.project_code)
        chart_project_progress.append(pct)

        if project.project_status == "Completed":
            status_counts["Completed"] += 1
        elif latest and latest.status in status_counts:
            status_counts[latest.status] += 1
        else:
            status_counts["Not Started"] += 1

    average_progress = (
        round(sum(progress_values) / len(progress_values), 1) if progress_values else 0
    )

    return {
        "total_projects": total_projects,
        "active_projects": active_projects,
        "completed_projects": completed_projects,
        "archived_projects": archived_projects,
        "pending_projects": pending_projects,
        "student_count": student_count,
        "assigned_student_count": assigned_student_count,
        "average_progress": average_progress,
        "chart_project_labels": chart_project_labels,
        "chart_project_progress": chart_project_progress,
        "chart_status_labels": list(status_counts.keys()),
        "chart_status_values": list(status_counts.values()),
    }
