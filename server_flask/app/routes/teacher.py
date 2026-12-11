import secrets
from flask import Blueprint, current_app, jsonify, request
from flask_login import current_user
from sqlalchemy import func, or_
from app.extensions import db
from app.models.project import ProgressUpdate, Project, ProjectMember, UploadedFile
from app.models.stage import ProjectStage, StageSubmission, StageSubmissionFile
from app.models.user import User, serialize_dt
from app.services.audit_service import log_audit
from app.services.email_service import send_email
from app.services.project_service import get_teacher_analytics
from app.utils.decorators import teacher_required
from app.utils.security import hash_password, normalize_mobile_number, validate_email_address

teacher_bp = Blueprint("teacher", __name__, url_prefix="/api/teacher")


def _generate_student_temp_password() -> str:
    return "Tmp@" + secrets.token_hex(4)


@teacher_bp.get("/dashboard")
@teacher_required
def dashboard():
    analytics = get_teacher_analytics(current_user.id)
    recent_projects = (
        Project.query.filter_by(teacher_id=current_user.id)
        .order_by(Project.created_at.desc())
        .limit(6)
        .all()
    )
    recent_updates_rows = (
        db.session.query(ProgressUpdate, User.full_name, Project.id, Project.project_code)
        .join(Project, Project.id == ProgressUpdate.project_id)
        .join(User, User.id == ProgressUpdate.student_id)
        .filter(Project.teacher_id == current_user.id)
        .order_by(ProgressUpdate.created_at.desc())
        .limit(8)
        .all()
    )
    recent_updates = [
        {
            "id": pu.id,
            "progress": int(pu.progress),
            "status": pu.status,
            "remarks": pu.remarks,
            "created_at": serialize_dt(pu.created_at),
            "student_name": student_name,
            "project_id": proj_id,
            "project_code": proj_code,
        }
        for pu, student_name, proj_id, proj_code in recent_updates_rows
    ]

    pending_rows = (
        db.session.query(
            StageSubmission,
            ProjectStage.stage_name,
            Project.id,
            Project.project_code,
            Project.title,
            User.full_name,
            User.roll_number,
            StageSubmissionFile.original_filename,
        )
        .join(ProjectStage, ProjectStage.id == StageSubmission.project_stage_id)
        .join(Project, Project.id == ProjectStage.project_id)
        .join(User, User.id == StageSubmission.student_id)
        .outerjoin(StageSubmissionFile, StageSubmissionFile.submission_id == StageSubmission.id)
        .filter(Project.teacher_id == current_user.id, StageSubmission.status == "Submitted for Review")
        .order_by(StageSubmission.submitted_at.desc())
        .limit(10)
        .all()
    )
    pending_submissions = [
        {
            "id": sub.id,
            "submission_version": int(sub.submission_version),
            "status": sub.status,
            "submitted_at": serialize_dt(sub.submitted_at),
            "stage_name": stage_name,
            "project_id": proj_id,
            "project_code": proj_code,
            "project_title": proj_title,
            "student_name": student_name,
            "roll_number": roll_number,
            "original_filename": orig_filename,
        }
        for sub, stage_name, proj_id, proj_code, proj_title, student_name, roll_number, orig_filename in pending_rows
    ]

    return jsonify({
        "analytics": analytics,
        "recent_projects": [p.to_dict() for p in recent_projects],
        "recent_updates": recent_updates,
        "pending_stage_submissions": pending_submissions,
    })


@teacher_bp.get("/reports")
@teacher_required
def reports():
    analytics = get_teacher_analytics(current_user.id)
    raw_projects = (
        Project.query.filter_by(teacher_id=current_user.id)
        .order_by(Project.created_at.desc())
        .all()
    )
    projects = []
    for p in raw_projects:
        member_count = ProjectMember.query.filter_by(
            project_id=p.id, membership_status="active"
        ).count()
        latest = (
            ProgressUpdate.query.filter_by(project_id=p.id)
            .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc())
            .first()
        )
        projects.append({
            "id": p.id,
            "project_code": p.project_code,
            "title": p.title,
            "project_status": p.project_status,
            "evaluation_status": p.evaluation_status,
            "overall_progress": int(p.overall_progress or 0),
            "deadline": serialize_dt(p.deadline),
            "member_count": member_count,
            "latest_progress": int(latest.progress) if latest else int(p.overall_progress or 0),
        })
    return jsonify({"analytics": analytics, "projects": projects})


@teacher_bp.get("/students")
@teacher_required
def list_students():
    q = str(request.args.get("q") or "").strip()
    query = User.query.filter_by(role="student")
    if q:
        like_pat = f"%{q}%"
        query = query.filter(
            or_(
                User.full_name.like(like_pat),
                User.roll_number.like(like_pat),
                User.email.like(like_pat),
                User.mobile_number.like(like_pat),
                User.department.like(like_pat),
            )
        )
    students = query.order_by(User.created_at.desc()).all()
    return jsonify({"students": [s.to_safe_dict() for s in students]})


@teacher_bp.post("/students")
@teacher_required
def create_student():
    data = request.get_json(silent=True) or {}
    full_name = str(data.get("full_name") or "").strip()
    roll_number = str(data.get("roll_number") or "").strip()
    raw_email = str(data.get("email") or "").strip()
    raw_mobile = str(data.get("mobile_number") or "").strip()
    department = str(data.get("department") or "").strip()
    custom_temp_password = str(data.get("temporary_password") or "").strip()

    if len(full_name) < 2:
        return jsonify({"error": "Student full name is required."}), 400
    if not roll_number:
        return jsonify({"error": "Student roll number is required."}), 400

    temp_password = custom_temp_password or _generate_student_temp_password()
    email = validate_email_address(raw_email)
    mobile_number = normalize_mobile_number(raw_mobile)

    if User.query.filter(func.lower(User.roll_number) == roll_number.lower()).first():
        return jsonify({"error": f"Roll number '{roll_number}' is already registered."}), 409
    if User.query.filter(func.lower(User.email) == email).first():
        return jsonify({"error": f"Email '{email}' is already registered."}), 409
    if User.query.filter_by(mobile_number=mobile_number).first():
        return jsonify({"error": f"Mobile number '{mobile_number}' is already registered."}), 409

    student = User(
        full_name=full_name,
        roll_number=roll_number,
        department=department or None,
        email=email,
        mobile_number=mobile_number,
        password_hash=hash_password(temp_password),
        role="student",
        account_status="approved",
        must_change_password=True,
        phone_verified=False,
        is_active=True,
    )
    db.session.add(student)
    db.session.commit()

    notice_message = ""
    client_origin = current_app.config["CLIENT_ORIGIN"]
    try:
        send_email(
            to=email,
            subject="APM Portal - Your Student Account Credentials",
            text=(
                f"Hello {full_name},\n\n"
                "Your student account has been created on the Academic Project Management portal.\n\n"
                f"Roll Number: {roll_number}\nLogin Email: {email}\nTemporary Password: {temp_password}\n\n"
                f"Please log in at {client_origin}/login. You will be prompted to set a new password upon first login, "
                "followed by phone verification.\n\nBest regards,\nAcademic Project Management Team"
            ),
            html=(
                f"<p>Hello <strong>{full_name}</strong>,</p>"
                "<p>Your student account has been created on the Academic Project Management portal.</p>"
                f"<ul><li><strong>Roll Number:</strong> {roll_number}</li>"
                f"<li><strong>Login Email:</strong> {email}</li>"
                f"<li><strong>Temporary Password:</strong> <code>{temp_password}</code></li></ul>"
                f'<p><a href="{client_origin}/login">Click here to log in</a></p>'
                "<p><em>You will be required to change your temporary password and verify your mobile number upon first login.</em></p>"
            ),
        )
    except Exception:
        notice_message = f"(SMTP not configured. Temporary password logged: {temp_password})"

    log_audit(
        actor_id=current_user.id,
        action="teacher_created_student",
        target_type="user",
        target_id=student.id,
        details={"rollNumber": roll_number, "email": email},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"Student '{student.full_name}' ({student.roll_number}) registered successfully. {notice_message}".strip(),
        "student": student.to_safe_dict(),
        "temporary_password": temp_password,
    }), 201


@teacher_bp.post("/students/<int:student_id>/reset-password")
@teacher_required
def reset_student_password(student_id: int):
    student = User.query.filter_by(id=student_id, role="student").first()
    if student is None:
        return jsonify({"error": "Student not found."}), 404

    new_temp_password = _generate_student_temp_password()
    student.password_hash = hash_password(new_temp_password)
    student.must_change_password = True
    db.session.commit()

    notice_message = ""
    client_origin = current_app.config["CLIENT_ORIGIN"]
    try:
        send_email(
            to=student.email,
            subject="APM Portal - New Temporary Password",
            text=(
                f"Hello {student.full_name},\n\n"
                "Your teacher has generated a new temporary password for your APM account:\n\n"
                f"Temporary Password: {new_temp_password}\n\n"
                f"Please log in at {client_origin}/login and change your password immediately."
            ),
            html=(
                f"<p>Hello <strong>{student.full_name}</strong>,</p>"
                "<p>Your teacher has generated a new temporary password for your APM account:</p>"
                f"<p>Temporary Password: <code>{new_temp_password}</code></p>"
                f'<p><a href="{client_origin}/login">Click here to log in</a></p>'
            ),
        )
    except Exception:
        notice_message = f"(SMTP offline. Temporary password: {new_temp_password})"

    log_audit(
        actor_id=current_user.id,
        action="teacher_reset_student_password",
        target_type="user",
        target_id=student_id,
        details={"student_email": student.email},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"New temporary password generated for {student.full_name}. {notice_message}".strip(),
        "temporary_password": new_temp_password,
    })


@teacher_bp.get("/students/<int:student_id>")
@teacher_required
def get_student_detail(student_id: int):
    student = User.query.filter_by(id=student_id, role="student").first()
    if student is None:
        return jsonify({"error": "Student not found."}), 404

    assigned_rows = (
        db.session.query(Project, ProjectMember.assigned_at, ProjectMember.membership_status)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .filter(ProjectMember.student_id == student_id)
        .order_by(ProjectMember.assigned_at.desc())
        .all()
    )
    assigned_projects = [
        {
            "id": p.id,
            "project_code": p.project_code,
            "title": p.title,
            "project_status": p.project_status,
            "evaluation_status": p.evaluation_status,
            "overall_progress": int(p.overall_progress or 0),
            "assigned_at": serialize_dt(assigned_at),
            "membership_status": m_status,
        }
        for p, assigned_at, m_status in assigned_rows
    ]

    pu_rows = (
        db.session.query(ProgressUpdate, Project.id, Project.project_code, Project.title)
        .join(Project, Project.id == ProgressUpdate.project_id)
        .filter(ProgressUpdate.student_id == student_id)
        .order_by(ProgressUpdate.created_at.desc())
        .all()
    )
    progress_updates = [
        {
            "id": pu.id,
            "progress": int(pu.progress),
            "status": pu.status,
            "remarks": pu.remarks,
            "created_at": serialize_dt(pu.created_at),
            "project_id": pid,
            "project_code": pcode,
            "project_title": ptitle,
        }
        for pu, pid, pcode, ptitle in pu_rows
    ]

    uf_rows = (
        db.session.query(UploadedFile, Project.id, Project.project_code, Project.title)
        .join(Project, Project.id == UploadedFile.project_id)
        .filter(UploadedFile.student_id == student_id)
        .order_by(UploadedFile.uploaded_at.desc())
        .all()
    )
    uploaded_files = [
        {
            "id": uf.id,
            "original_filename": uf.original_filename,
            "file_size": int(uf.file_size),
            "uploaded_at": serialize_dt(uf.uploaded_at),
            "project_id": pid,
            "project_code": pcode,
            "project_title": ptitle,
        }
        for uf, pid, pcode, ptitle in uf_rows
    ]

    return jsonify({
        "student": student.to_safe_dict(),
        "assigned_projects": assigned_projects,
        "progress_history": progress_updates,
        "progress_updates": progress_updates,
        "uploaded_files": uploaded_files,
    })


@teacher_bp.put("/students/<int:student_id>")
@teacher_required
def update_student(student_id: int):
    student = User.query.filter_by(id=student_id, role="student").first()
    if student is None:
        return jsonify({"error": "Student not found."}), 404

    data = request.get_json(silent=True) or {}
    full_name = str(data.get("full_name") or "").strip()
    roll_number = str(data.get("roll_number") or "").strip()
    department = str(data.get("department") or "").strip()
    raw_email = str(data.get("email") or "").strip()
    raw_mobile = str(data.get("mobile_number") or "").strip()
    is_active = data.get("is_active") is not False

    if len(full_name) < 2:
        return jsonify({"error": "Full name is required."}), 400
    if not roll_number:
        return jsonify({"error": "Roll number is required."}), 400

    email = validate_email_address(raw_email)
    mobile_number = normalize_mobile_number(raw_mobile)

    if User.query.filter(func.lower(User.roll_number) == roll_number.lower(), User.id != student_id).first():
        return jsonify({"error": f"Roll number '{roll_number}' is already used."}), 409
    if User.query.filter(func.lower(User.email) == email, User.id != student_id).first():
        return jsonify({"error": f"Email '{email}' is already used."}), 409
    if User.query.filter(User.mobile_number == mobile_number, User.id != student_id).first():
        return jsonify({"error": f"Mobile number '{mobile_number}' is already used."}), 409

    phone_changed = mobile_number != student.mobile_number
    student.full_name = full_name
    student.roll_number = roll_number
    student.department = department or None
    student.email = email
    student.mobile_number = mobile_number
    student.is_active = is_active
    if phone_changed:
        student.phone_verified = False
        student.firebase_uid = None
    db.session.commit()

    return jsonify({
        "ok": True,
        "message": "Student record updated.",
        "student": student.to_safe_dict(),
    })


@teacher_bp.delete("/students/<int:student_id>")
@teacher_required
def delete_student(student_id: int):
    student = User.query.filter_by(id=student_id, role="student").first()
    if student is None:
        return jsonify({"error": "Student not found."}), 404

    full_name = student.full_name
    roll_number = student.roll_number
    db.session.delete(student)
    db.session.commit()

    log_audit(
        actor_id=current_user.id,
        action="teacher_deleted_student",
        target_type="user",
        target_id=student_id,
        details={"roll_number": roll_number, "full_name": full_name},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"Student '{full_name}' ({roll_number}) has been removed successfully.",
    })
