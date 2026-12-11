import os
import secrets
from flask import Blueprint, current_app, jsonify, request
from flask_login import current_user
from sqlalchemy import func
from app.extensions import db
from app.models.project import Project, UploadedFile
from app.models.user import AuditLog, User, serialize_dt
from app.services.audit_service import log_audit
from app.services.email_service import send_email
from app.utils.decorators import admin_required
from app.utils.security import hash_password, normalize_mobile_number, resolve_safe_upload_path, validate_email_address

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


def _generate_faculty_temp_password() -> str:
    return "Fac@" + secrets.token_hex(4)


@admin_bp.post("/faculty")
@admin_required
def create_faculty():
    data = request.get_json(silent=True) or {}
    full_name = str(data.get("full_name") or "").strip()
    department = str(data.get("department") or "").strip()
    raw_email = str(data.get("email") or "").strip()
    raw_mobile = str(data.get("mobile_number") or "").strip()
    custom_password = str(data.get("password") or "").strip()

    if len(full_name) < 2:
        return jsonify({"error": "Faculty full name is required."}), 400
    if not department:
        return jsonify({"error": "Department is required."}), 400

    email = validate_email_address(raw_email)
    mobile_number = normalize_mobile_number(raw_mobile)

    if User.query.filter(func.lower(User.email) == email).first():
        return jsonify({"error": f"Email '{email}' is already registered."}), 409
    if User.query.filter_by(mobile_number=mobile_number).first():
        return jsonify({"error": f"Mobile number '{mobile_number}' is already registered."}), 409

    temp_password = custom_password or _generate_faculty_temp_password()
    faculty = User(
        full_name=full_name,
        department=department,
        email=email,
        mobile_number=mobile_number,
        password_hash=hash_password(temp_password),
        role="teacher",
        account_status="approved",
        phone_verified=True,
        is_active=True,
    )
    db.session.add(faculty)
    db.session.commit()

    notice = ""
    client_origin = current_app.config["CLIENT_ORIGIN"]
    try:
        send_email(
            to=email,
            subject="APM Portal - Faculty Account Created",
            text=(
                f"Hello {full_name},\n\n"
                "An administrator has created a faculty account for you on the Academic Project Management portal.\n\n"
                f"Login Email: {email}\nPassword: {temp_password}\n\n"
                f"Please sign in at {client_origin}/login."
            ),
            html=(
                f"<p>Hello <strong>{full_name}</strong>,</p>"
                "<p>An administrator has created a faculty account for you on the Academic Project Management portal.</p>"
                f"<ul><li><strong>Email:</strong> {email}</li>"
                f"<li><strong>Password:</strong> <code>{temp_password}</code></li></ul>"
                f'<p><a href="{client_origin}/login">Click here to log in</a></p>'
            ),
        )
    except Exception:
        notice = f"(Temporary password: {temp_password})"

    log_audit(
        actor_id=current_user.id,
        action="admin_created_faculty",
        target_type="user",
        target_id=faculty.id,
        details={"email": email, "department": department},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"Faculty account created and approved for {full_name}. {notice}".strip(),
        "faculty": faculty.to_safe_dict(),
        "temporary_password": temp_password,
    }), 201


@admin_bp.get("/faculty")
@admin_required
def list_faculty():
    rows = User.query.filter_by(role="teacher").order_by(User.created_at.desc()).all()
    return jsonify({"faculty": [u.to_safe_dict() for u in rows]})


@admin_bp.patch("/faculty/<int:faculty_id>/status")
@admin_required
def update_faculty_status(faculty_id: int):
    data = request.get_json(silent=True) or {}
    status = str(data.get("status") or "").strip()
    allowed = ("approved", "rejected", "suspended", "pending_approval")
    if status not in allowed:
        return jsonify({"error": f"Invalid status. Allowed: {', '.join(allowed)}"}), 400

    faculty = User.query.filter_by(id=faculty_id, role="teacher").first()
    if faculty is None:
        return jsonify({"error": "Faculty account not found."}), 404

    prev_status = faculty.account_status
    faculty.account_status = status
    faculty.is_active = status in ("approved", "pending_approval")
    db.session.commit()

    log_audit(
        actor_id=current_user.id,
        action=f"faculty_status_changed_to_{status}",
        target_type="user",
        target_id=faculty_id,
        details={"previous_status": prev_status, "new_status": status},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"Faculty account for {faculty.full_name} is now {status}.",
        "status": status,
    })


@admin_bp.delete("/faculty/<int:faculty_id>")
@admin_required
def delete_faculty(faculty_id: int):
    faculty = User.query.filter_by(id=faculty_id, role="teacher").first()
    if faculty is None:
        return jsonify({"error": "Faculty account not found."}), 404

    files = (
        UploadedFile.query.join(Project, Project.id == UploadedFile.project_id)
        .filter(Project.teacher_id == faculty_id)
        .all()
    )
    upload_dir = current_app.config["UPLOAD_DIR"]
    files_to_delete = [(f.stored_filename, f.file_path) for f in files]

    full_name = faculty.full_name
    email = faculty.email
    db.session.delete(faculty)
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
        action="admin_deleted_faculty",
        target_type="user",
        target_id=faculty_id,
        details={"full_name": full_name, "email": email},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"Faculty account '{full_name}' ({email}) has been deleted from the database.",
    })


@admin_bp.get("/audit-logs")
@admin_required
def get_audit_logs():
    rows = (
        db.session.query(AuditLog, User.full_name, User.email)
        .outerjoin(User, User.id == AuditLog.actor_id)
        .order_by(AuditLog.created_at.desc())
        .limit(100)
        .all()
    )
    logs = []
    for log_row, actor_name, actor_email in rows:
        logs.append({
            "id": log_row.id,
            "actor_id": log_row.actor_id,
            "action": log_row.action,
            "target_type": log_row.target_type,
            "target_id": log_row.target_id,
            "details": log_row.details,
            "ip_address": log_row.ip_address,
            "created_at": serialize_dt(log_row.created_at),
            "actor_name": actor_name,
            "actor_email": actor_email,
        })
    return jsonify({"logs": logs})
