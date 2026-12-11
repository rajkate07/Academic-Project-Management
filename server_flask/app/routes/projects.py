import os
import re
from datetime import date
from flask import Blueprint, current_app, jsonify, request
from flask_login import current_user
from app.extensions import db
from app.models.project import Feedback, ProgressUpdate, Project, ProjectMember, Task, UploadedFile
from app.models.user import User, serialize_dt
from app.services.audit_service import log_audit
from app.services.otp_service import is_student_assigned
from app.services.project_service import generate_unique_project_code
from app.services.stage_service import apply_default_stages_for_project
from app.utils.decorators import auth_required, phone_verified_required, teacher_required
from app.utils.security import resolve_safe_upload_path

projects_bp = Blueprint("projects", __name__, url_prefix="/api/projects")

VALID_PROJECT_STATUSES = ("Active", "Completed", "Archived")
VALID_TASK_STATUSES = ("Pending", "In Progress", "Completed")
VALID_FEEDBACK_DECISIONS = ("Comment", "Approved", "Rejected")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _parse_iso_date(raw: str):
    if not DATE_RE.match(raw):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


def _get_owned_project_or_403(project_id: int, user: User):
    project = db.session.get(Project, project_id)
    if project is None:
        return None, (jsonify({"error": "Project not found."}), 404)
    if user.role != "admin" and project.teacher_id != user.id:
        return None, (jsonify({"error": "Access denied."}), 403)
    return project, None


@projects_bp.get("/")
@teacher_required
def list_projects():
    status_filter = str(request.args.get("status") or "").strip()
    query = Project.query
    if current_user.role != "admin":
        query = query.filter_by(teacher_id=current_user.id)
    if status_filter in VALID_PROJECT_STATUSES:
        query = query.filter_by(project_status=status_filter)
    raw_projects = query.order_by(Project.created_at.desc()).all()

    projects = []
    for p in raw_projects:
        member_count = ProjectMember.query.filter_by(project_id=p.id).count()
        latest = (
            ProgressUpdate.query.filter_by(project_id=p.id)
            .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc())
            .first()
        )
        d = p.to_dict()
        d["member_count"] = member_count
        d["latest_progress"] = int(latest.progress) if latest else 0
        projects.append(d)

    return jsonify({"projects": projects})


@projects_bp.post("/")
@teacher_required
def create_project():
    data = request.get_json(silent=True) or {}
    title = str(data.get("title") or "").strip()
    description = str(data.get("description") or "").strip()
    deadline_str = str(data.get("deadline") or "").strip()
    student_ids = data.get("student_ids") if isinstance(data.get("student_ids"), list) else []

    if len(title) < 3:
        return jsonify({"error": "Project title is required (at least 3 characters)."}), 400
    if not description:
        return jsonify({"error": "Project description is required."}), 400
    deadline_date = _parse_iso_date(deadline_str)
    if deadline_date is None:
        return jsonify({"error": "Please provide a valid project deadline (YYYY-MM-DD)."}), 400

    project_code = generate_unique_project_code()
    project = Project(
        project_code=project_code,
        title=title,
        description=description,
        deadline=deadline_date,
        teacher_id=current_user.id,
        project_status="Active",
        evaluation_status="Pending",
        overall_progress=0,
    )
    db.session.add(project)
    db.session.flush()

    seen = set()
    for raw_sid in student_ids:
        try:
            sid = int(raw_sid)
        except (TypeError, ValueError):
            continue
        if sid in seen:
            continue
        seen.add(sid)
        db.session.add(
            ProjectMember(project_id=project.id, student_id=sid, membership_status="active")
        )

    if data.get("use_default_stages") is not False:
        apply_default_stages_for_project(project.id, commit=False)

    db.session.commit()

    return jsonify({
        "ok": True,
        "message": f"Project created with Project ID: {project.project_code}",
        "project": project.to_dict(),
    }), 201


@projects_bp.get("/<int:project_id>")
@teacher_required
def get_project_detail(project_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    assigned_rows = (
        db.session.query(User)
        .join(ProjectMember, ProjectMember.student_id == User.id)
        .filter(ProjectMember.project_id == project_id)
        .order_by(User.full_name.asc())
        .all()
    )
    assigned_students = [
        {
            "id": s.id,
            "full_name": s.full_name,
            "roll_number": s.roll_number,
            "email": s.email,
            "mobile_number": s.mobile_number,
            "phone_verified": bool(s.phone_verified),
        }
        for s in assigned_rows
    ]

    student_summary = []
    for s in assigned_students:
        latest = (
            ProgressUpdate.query.filter_by(project_id=project_id, student_id=s["id"])
            .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc())
            .first()
        )
        student_summary.append({
            "student": s,
            "latest_progress": int(latest.progress) if latest else 0,
            "latest_status": latest.status if latest else "Not Started",
            "latest_updated_at": serialize_dt(latest.created_at) if latest else None,
        })

    tasks = Task.query.filter_by(project_id=project_id).order_by(Task.id.asc()).all()

    pu_rows = (
        db.session.query(ProgressUpdate, User.full_name, User.roll_number)
        .join(User, User.id == ProgressUpdate.student_id)
        .filter(ProgressUpdate.project_id == project_id)
        .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc())
        .all()
    )
    progress_updates = []
    for pu, s_name, roll_no in pu_rows:
        d = pu.to_dict()
        d["student_name"] = s_name
        d["roll_number"] = roll_no
        progress_updates.append(d)

    uf_rows = (
        db.session.query(UploadedFile, User.full_name)
        .join(User, User.id == UploadedFile.student_id)
        .filter(UploadedFile.project_id == project_id)
        .order_by(UploadedFile.uploaded_at.desc())
        .all()
    )
    uploaded_files = []
    for uf, s_name in uf_rows:
        d = uf.to_dict()
        d["student_name"] = s_name
        uploaded_files.append(d)

    TeacherAlias = db.aliased(User)
    StudentAlias = db.aliased(User)
    fb_rows = (
        db.session.query(Feedback, TeacherAlias.full_name, StudentAlias.full_name)
        .join(TeacherAlias, TeacherAlias.id == Feedback.teacher_id)
        .join(StudentAlias, StudentAlias.id == Feedback.student_id)
        .filter(Feedback.project_id == project_id)
        .order_by(Feedback.created_at.desc())
        .all()
    )
    feedback_items = []
    for fb, t_name, s_name in fb_rows:
        d = fb.to_dict()
        d["teacher_name"] = t_name
        d["student_name"] = s_name
        feedback_items.append(d)

    return jsonify({
        "project": project.to_dict(),
        "assigned_students": assigned_students,
        "student_progress_summary": student_summary,
        "tasks": [t.to_dict() for t in tasks],
        "progress_updates": progress_updates,
        "uploaded_files": uploaded_files,
        "feedback_items": feedback_items,
    })


@projects_bp.put("/<int:project_id>")
@teacher_required
def update_project(project_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    data = request.get_json(silent=True) or {}
    title = str(data.get("title") or "").strip()
    description = str(data.get("description") or "").strip()
    deadline_str = str(data.get("deadline") or "").strip()
    status = str(data.get("project_status") or "").strip()
    raw_overall = data.get("overall_progress")

    if not title or not description:
        return jsonify({"error": "Project title and description are required."}), 400
    deadline_date = _parse_iso_date(deadline_str)
    if deadline_date is None:
        return jsonify({"error": "Invalid deadline date."}), 400
    if status not in VALID_PROJECT_STATUSES:
        return jsonify({"error": "Invalid project status."}), 400

    project.title = title
    project.description = description
    project.deadline = deadline_date
    project.project_status = status

    if raw_overall is not None:
        try:
            ov = int(raw_overall)
            if 0 <= ov <= 100:
                project.overall_progress = ov
        except (TypeError, ValueError):
            pass

    db.session.commit()
    return jsonify({"ok": True, "message": "Project updated.", "project": project.to_dict()})


@projects_bp.delete("/<int:project_id>")
@teacher_required
def delete_project(project_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    files = UploadedFile.query.filter_by(project_id=project_id).all()
    upload_dir = current_app.config["UPLOAD_DIR"]
    files_to_delete = [(f.stored_filename, f.file_path) for f in files]
    project_code = project.project_code
    title = project.title

    db.session.delete(project)
    db.session.commit()

    for stored_name, file_path in files_to_delete:
        try:
            disk_path = resolve_safe_upload_path(upload_dir, stored_name) if stored_name else file_path
            if disk_path and os.path.exists(disk_path):
                os.unlink(disk_path)
        except Exception:
            pass

    log_audit(
        actor_id=current_user.id,
        action="teacher_deleted_project",
        target_type="project",
        target_id=project_id,
        details={"project_code": project_code, "title": title},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"Project '{title}' ({project_code}) has been deleted.",
    })


@projects_bp.get("/<int:project_id>/assign")
@teacher_required
def get_assign_students(project_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    all_students = (
        User.query.filter_by(role="student", is_active=True)
        .order_by(User.full_name.asc())
        .all()
    )
    members = ProjectMember.query.filter_by(project_id=project_id).all()
    return jsonify({
        "project": project.to_dict(),
        "all_students": [
            {
                "id": s.id,
                "full_name": s.full_name,
                "roll_number": s.roll_number,
                "email": s.email,
                "phone_verified": bool(s.phone_verified),
            }
            for s in all_students
        ],
        "assigned_ids": [m.student_id for m in members],
    })


@projects_bp.put("/<int:project_id>/assign")
@teacher_required
def update_assign_students(project_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    data = request.get_json(silent=True) or {}
    raw_ids = data.get("student_ids") if isinstance(data.get("student_ids"), list) else []
    candidate_ids = []
    seen = set()
    for val in raw_ids:
        try:
            sid = int(val)
        except (TypeError, ValueError):
            continue
        if sid not in seen:
            seen.add(sid)
            candidate_ids.append(sid)

    if candidate_ids:
        valid_users = User.query.filter(User.id.in_(candidate_ids)).all()
        if len(valid_users) != len(candidate_ids) or any(u.role != "student" for u in valid_users):
            return jsonify({"error": "Only valid student-role accounts can be assigned to projects."}), 400

    ProjectMember.query.filter_by(project_id=project_id).delete()
    for sid in candidate_ids:
        db.session.add(
            ProjectMember(project_id=project_id, student_id=sid, membership_status="active")
        )
    db.session.commit()

    return jsonify({
        "ok": True,
        "message": "Project student assignments updated.",
        "assigned_ids": candidate_ids,
    })


@projects_bp.delete("/<int:project_id>/members")
@teacher_required
def revoke_all_members(project_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    members = ProjectMember.query.filter_by(project_id=project_id).all()
    if not members:
        return jsonify({
            "ok": True,
            "message": "No students are currently assigned to this project.",
            "removed_count": 0,
        })

    removed_ids = [m.student_id for m in members]
    ProjectMember.query.filter_by(project_id=project_id).delete()
    db.session.commit()

    log_audit(
        actor_id=current_user.id,
        action="teacher_revoked_project_students",
        target_type="project",
        target_id=project_id,
        details={"project_code": project.project_code, "removed_student_ids": removed_ids},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"Project '{project.title}' ({project.project_code}) has been taken back from {len(removed_ids)} student(s).",
        "removed_count": len(removed_ids),
    })


@projects_bp.delete("/<int:project_id>/members/<int:student_id>")
@teacher_required
def remove_single_member(project_id: int, student_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    member = ProjectMember.query.filter_by(project_id=project_id, student_id=student_id).first()
    if member is None:
        return jsonify({"error": "Student is not a member of this project."}), 404

    db.session.delete(member)
    db.session.commit()

    log_audit(
        actor_id=current_user.id,
        action="teacher_removed_project_member",
        target_type="project",
        target_id=project_id,
        details={"project_code": project.project_code, "student_id": student_id},
        ip_address=request.remote_addr,
    )

    return jsonify({"ok": True, "message": "Student removed from project successfully."})


@projects_bp.post("/<int:project_id>/tasks")
@teacher_required
def create_task(project_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    data = request.get_json(silent=True) or {}
    title = str(data.get("title") or "").strip()
    description = str(data.get("description") or "").strip()
    deadline_str = str(data.get("deadline") or "").strip()

    if not title:
        return jsonify({"error": "Task title is required."}), 400
    clean_deadline = None
    if deadline_str:
        clean_deadline = _parse_iso_date(deadline_str)
        if clean_deadline is None:
            return jsonify({"error": "Invalid task deadline date."}), 400

    task = Task(
        project_id=project_id,
        title=title,
        description=description or None,
        status="Pending",
        deadline=clean_deadline,
    )
    db.session.add(task)
    db.session.commit()
    return jsonify({"ok": True, "task": task.to_dict()}), 201


@projects_bp.patch("/<int:project_id>/tasks/<int:task_id>/status")
@auth_required
@phone_verified_required
def update_task_status(project_id: int, task_id: int):
    project = db.session.get(Project, project_id)
    if project is None:
        return jsonify({"error": "Project not found."}), 404

    if current_user.role == "teacher":
        if project.teacher_id != current_user.id:
            return jsonify({"error": "Access denied."}), 403
    elif current_user.role == "student":
        if not is_student_assigned(project_id, current_user.id):
            return jsonify({"error": "Access denied."}), 403
    elif current_user.role != "admin":
        return jsonify({"error": "Access denied."}), 403

    data = request.get_json(silent=True) or {}
    new_status = str(data.get("status") or "").strip()
    if new_status not in VALID_TASK_STATUSES:
        return jsonify({"error": "Invalid task status."}), 400

    task = Task.query.filter_by(id=task_id, project_id=project_id).first()
    if task is None:
        return jsonify({"error": "Task not found."}), 404

    task.status = new_status
    db.session.commit()
    return jsonify({"ok": True, "task": task.to_dict()})


@projects_bp.post("/<int:project_id>/feedback")
@teacher_required
def submit_feedback(project_id: int):
    project, err = _get_owned_project_or_403(project_id, current_user)
    if err is not None:
        return err

    data = request.get_json(silent=True) or {}
    try:
        student_id = int(data.get("student_id"))
    except (TypeError, ValueError):
        return jsonify({"error": "Selected student is not assigned to this project."}), 400

    if not is_student_assigned(project_id, student_id):
        return jsonify({"error": "Selected student is not assigned to this project."}), 400

    comments = str(data.get("comments") or "").strip()
    decision = str(data.get("decision") or "Comment").strip()
    if len(comments) < 3:
        return jsonify({"error": "Feedback comments are required (at least 3 characters)."}), 400
    if decision not in VALID_FEEDBACK_DECISIONS:
        return jsonify({"error": "Invalid evaluation decision."}), 400

    fb = Feedback(
        project_id=project_id,
        teacher_id=current_user.id,
        student_id=student_id,
        comments=comments,
        decision=decision,
    )
    db.session.add(fb)

    if decision == "Approved":
        project.evaluation_status = "Approved"
        project.project_status = "Completed"
    elif decision == "Rejected":
        project.evaluation_status = "Rejected"
        if project.project_status == "Completed":
            project.project_status = "Active"

    db.session.commit()
    return jsonify({"ok": True, "message": "Feedback and evaluation saved.", "feedback": fb.to_dict()}), 201
