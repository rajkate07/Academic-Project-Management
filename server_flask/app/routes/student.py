import uuid
from flask import Blueprint, current_app, jsonify, request
from flask_login import current_user
from app.extensions import db
from app.models.project import Feedback, ProgressUpdate, Project, ProjectMember, Task, UploadedFile
from app.models.user import User, serialize_dt
from app.services.otp_service import is_student_assigned, issue_update_challenge, verify_and_consume_update_otp
from app.utils.decorators import phone_verified_required, student_required

student_bp = Blueprint("student", __name__, url_prefix="/api/student")

STUDENT_ALLOWED_STATUSES = ("Not Started", "In Progress", "Submitted", "Under Review")


@student_bp.get("/dashboard")
@student_required
@phone_verified_required
def dashboard():
    rows = (
        db.session.query(Project, User.full_name)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .join(User, User.id == Project.teacher_id)
        .filter(ProjectMember.student_id == current_user.id)
        .order_by(Project.created_at.desc())
        .all()
    )

    project_cards = []
    for p, teacher_name in rows:
        latest = (
            ProgressUpdate.query.filter_by(project_id=p.id, student_id=current_user.id)
            .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc())
            .first()
        )
        fb = (
            Feedback.query.filter_by(project_id=p.id, student_id=current_user.id)
            .order_by(Feedback.created_at.desc())
            .first()
        )
        p_dict = p.to_dict()
        p_dict["teacher_name"] = teacher_name
        project_cards.append({
            "project": p_dict,
            "latest_progress": int(latest.progress) if latest else 0,
            "latest_status": latest.status if latest else "Not Started",
            "latest_feedback": (
                {
                    "comments": fb.comments,
                    "decision": fb.decision,
                    "created_at": serialize_dt(fb.created_at),
                }
                if fb
                else None
            ),
        })

    return jsonify({"project_cards": project_cards})


@student_bp.post("/access-project")
@student_required
@phone_verified_required
def access_project():
    data = request.get_json(silent=True) or {}
    project_code = str(data.get("project_code") or "").strip().upper()
    if not project_code:
        return jsonify({
            "error": "Please enter your assigned Project ID (e.g. APM-2026-0001)."
        }), 400

    project = Project.query.filter(db.func.upper(Project.project_code) == project_code).first()
    if project is None:
        return jsonify({"error": f"No project found with Project ID '{project_code}'."}), 404

    if not is_student_assigned(project.id, current_user.id):
        return jsonify({
            "error": f"Access denied: You are not assigned to project '{project.project_code}'."
        }), 403

    return jsonify({"ok": True, "project_id": project.id, "project_code": project.project_code})


@student_bp.get("/projects/<int:project_id>")
@student_required
@phone_verified_required
def get_project_workspace(project_id: int):
    row = (
        db.session.query(Project, User.full_name)
        .join(User, User.id == Project.teacher_id)
        .filter(Project.id == project_id)
        .first()
    )
    if row is None:
        return jsonify({"error": "Project not found."}), 404
    project, teacher_name = row

    if not is_student_assigned(project_id, current_user.id):
        return jsonify({"error": "Access denied: You are not assigned to this project."}), 403

    team_rows = (
        db.session.query(User, ProjectMember.assigned_at, ProjectMember.membership_status)
        .join(ProjectMember, ProjectMember.student_id == User.id)
        .filter(
            ProjectMember.project_id == project_id,
            ProjectMember.membership_status == "active",
        )
        .order_by(User.full_name.asc())
        .all()
    )
    team_members = [
        {
            "id": u.id,
            "full_name": u.full_name,
            "roll_number": u.roll_number,
            "email": u.email,
            "assigned_at": serialize_dt(assigned_at),
            "membership_status": m_status,
        }
        for u, assigned_at, m_status in team_rows
    ]

    tasks = Task.query.filter_by(project_id=project_id).order_by(Task.id.asc()).all()
    progress_history = (
        ProgressUpdate.query.filter_by(project_id=project_id, student_id=current_user.id)
        .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc())
        .all()
    )
    uploaded_files = (
        UploadedFile.query.filter_by(project_id=project_id, student_id=current_user.id)
        .order_by(UploadedFile.uploaded_at.desc())
        .all()
    )
    fb_rows = (
        db.session.query(Feedback, User.full_name)
        .join(User, User.id == Feedback.teacher_id)
        .filter(Feedback.project_id == project_id, Feedback.student_id == current_user.id)
        .order_by(Feedback.created_at.desc())
        .all()
    )
    feedback_items = []
    for fb, t_name in fb_rows:
        d = fb.to_dict()
        d["teacher_name"] = t_name
        feedback_items.append(d)

    p_dict = project.to_dict()
    p_dict["teacher_name"] = teacher_name

    return jsonify({
        "project": p_dict,
        "team_members": team_members,
        "tasks": [t.to_dict() for t in tasks],
        "latest_update": progress_history[0].to_dict() if progress_history else None,
        "progress_history": [pu.to_dict() for pu in progress_history],
        "uploaded_files": [
            {
                "id": uf.id,
                "original_filename": uf.original_filename,
                "file_size": int(uf.file_size),
                "uploaded_at": serialize_dt(uf.uploaded_at),
            }
            for uf in uploaded_files
        ],
        "feedback_items": feedback_items,
        "max_upload_mb": current_app.config["MAX_UPLOAD_MB"],
        "freshness_seconds": current_app.config["OTP_FRESHNESS_SECONDS"],
    })


@student_bp.post("/projects/<int:project_id>/otp-challenge")
@student_required
@phone_verified_required
def create_otp_challenge(project_id: int):
    project = db.session.get(Project, project_id)
    if project is None:
        return jsonify({"error": "Project not found."}), 404

    result = issue_update_challenge(current_user, project_id)
    return jsonify({
        "challenge_nonce": result["raw_nonce"],
        "expires_at": result["expires_at"].isoformat(),
        "expires_in_seconds": current_app.config["OTP_CHALLENGE_TTL_SECONDS"],
        "mobile_number": current_user.mobile_number,
    })


@student_bp.post("/projects/<int:project_id>/progress")
@student_required
@phone_verified_required
def submit_progress_update(project_id: int):
    project = db.session.get(Project, project_id)
    if project is None:
        return jsonify({"error": "Project not found."}), 404
    if not is_student_assigned(project_id, current_user.id):
        return jsonify({"error": "You are not assigned to this project."}), 403

    data = request.get_json(silent=True) or {}
    raw_progress = data.get("progress")
    status = str(data.get("status") or "").strip()
    remarks = str(data.get("remarks") or "").strip()
    challenge_nonce = str(data.get("challenge_nonce") or "").strip()
    id_token = str(data.get("idToken") or "").strip()
    request_id = str(data.get("request_id") or uuid.uuid4()).strip()

    try:
        if isinstance(raw_progress, bool):
            raise ValueError()
        progress_val = int(raw_progress)
        if isinstance(raw_progress, float) and not raw_progress.is_integer():
            raise ValueError()
    except (TypeError, ValueError):
        return jsonify({"error": "Progress percentage must be a whole number between 0 and 100."}), 400

    if progress_val < 0 or progress_val > 100:
        return jsonify({"error": "Progress percentage must be a whole number between 0 and 100."}), 400
    if status not in STUDENT_ALLOWED_STATUSES:
        return jsonify({
            "error": f"Invalid status. Allowed values: {', '.join(STUDENT_ALLOWED_STATUSES)}."
        }), 400
    if len(remarks) < 5 or len(remarks) > 2000:
        return jsonify({"error": "Progress remarks must be between 5 and 2000 characters."}), 400
    if len(request_id) > 64:
        return jsonify({"error": "Invalid request identifier."}), 400

    if ProgressUpdate.query.filter_by(request_id=request_id).first():
        return jsonify({"error": "Duplicate submission detected (request_id already used)."}), 409

    try:
        verify_and_consume_update_otp(current_user, project_id, challenge_nonce, id_token)
        pu = ProgressUpdate(
            project_id=project_id,
            student_id=current_user.id,
            progress=progress_val,
            status=status,
            remarks=remarks,
            request_id=request_id,
        )
        db.session.add(pu)
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return jsonify({
        "ok": True,
        "message": "Progress update verified and saved.",
        "progress_update": pu.to_dict(),
    }), 201
