import os
import time
import uuid
from flask import Blueprint, current_app, jsonify, request, send_file
from flask_login import current_user
from app.extensions import db
from app.models.project import ProgressUpdate, Project, ProjectMember
from app.models.stage import (
    ProjectStage,
    StageStatusHistory,
    StageSubmission,
    StageSubmissionFile,
    StudentStageProgress,
)
from app.models.user import User, serialize_dt
from app.services.audit_service import log_audit
from app.services.otp_service import is_student_assigned, verify_and_consume_update_otp
from app.services.stage_service import apply_default_stages_for_project
from app.utils.decorators import auth_required, phone_verified_required, student_required, teacher_required
from app.utils.security import resolve_safe_upload_path, validate_file_buffer

stages_bp = Blueprint("stages", __name__, url_prefix="/api/stages")

STUDENT_STAGE_STATUSES = ("In Progress", "Submitted for Review")
FACULTY_REVIEW_DECISIONS = ("Approved", "Changes Requested", "Rejected")


def _get_teacher_project_or_403(project_id: int, user: User):
    project = db.session.get(Project, project_id)
    if project is None:
        return None, (jsonify({"error": "Project not found."}), 404)
    if user.role != "admin" and project.teacher_id != user.id:
        return None, (jsonify({"error": "Access denied."}), 403)
    return project, None


@stages_bp.get("/project/<int:project_id>")
@teacher_required
def get_project_stages(project_id: int):
    project, err = _get_teacher_project_or_403(project_id, current_user)
    if err is not None:
        return err

    stages = (
        ProjectStage.query.filter_by(project_id=project_id)
        .order_by(ProjectStage.stage_order.asc(), ProjectStage.id.asc())
        .all()
    )

    assigned_rows = (
        db.session.query(User)
        .join(ProjectMember, ProjectMember.student_id == User.id)
        .filter(ProjectMember.project_id == project_id)
        .order_by(User.full_name.asc())
        .all()
    )
    assigned_students = [
        {
            "id": u.id,
            "full_name": u.full_name,
            "roll_number": u.roll_number,
            "email": u.email,
        }
        for u in assigned_rows
    ]

    progress_rows = (
        StudentStageProgress.query.join(
            ProjectStage, ProjectStage.id == StudentStageProgress.project_stage_id
        )
        .filter(ProjectStage.project_id == project_id)
        .all()
    )
    progress_map = {
        f"{r.project_stage_id}:{r.student_id}": r.to_dict() for r in progress_rows
    }

    StudentAlias = db.aliased(User)
    ReviewerAlias = db.aliased(User)
    sub_rows = (
        db.session.query(
            StageSubmission,
            ProjectStage.stage_name,
            ProjectStage.stage_order,
            StudentAlias.full_name,
            StudentAlias.roll_number,
            ReviewerAlias.full_name,
            StageSubmissionFile.id,
            StageSubmissionFile.original_filename,
            StageSubmissionFile.file_size,
            StageSubmissionFile.mime_type,
        )
        .join(ProjectStage, ProjectStage.id == StageSubmission.project_stage_id)
        .join(StudentAlias, StudentAlias.id == StageSubmission.student_id)
        .outerjoin(ReviewerAlias, ReviewerAlias.id == StageSubmission.reviewed_by)
        .outerjoin(StageSubmissionFile, StageSubmissionFile.submission_id == StageSubmission.id)
        .filter(ProjectStage.project_id == project_id)
        .order_by(StageSubmission.submitted_at.desc(), StageSubmission.id.desc())
        .all()
    )

    submissions = []
    for sub, st_name, st_order, s_name, roll_no, rev_name, fid, orig_name, fsize, mime in sub_rows:
        d = sub.to_dict()
        d.update({
            "stage_name": st_name,
            "stage_order": int(st_order),
            "student_name": s_name,
            "roll_number": roll_no,
            "reviewer_name": rev_name,
            "file_id": fid,
            "original_filename": orig_name,
            "file_size": int(fsize) if fsize is not None else None,
            "mime_type": mime,
        })
        submissions.append(d)

    active_stages = [s for s in stages if s.is_active]
    pending_count = sum(1 for s in submissions if s["status"] == "Submitted for Review")
    approved_count = sum(1 for s in submissions if s["status"] == "Approved")
    changes_count = sum(
        1 for s in submissions if s["status"] in ("Changes Requested", "Rejected")
    )

    return jsonify({
        "project": project.to_dict(),
        "stages": [s.to_dict() for s in stages],
        "assigned_students": assigned_students,
        "progress_map": progress_map,
        "submissions": submissions,
        "summary": {
            "total_stages": len(stages),
            "active_stages": len(active_stages),
            "pending_review_count": pending_count,
            "approved_count": approved_count,
            "changes_requested_count": changes_count,
        },
    })


@stages_bp.post("/project/<int:project_id>/apply-defaults")
@teacher_required
def apply_defaults(project_id: int):
    project, err = _get_teacher_project_or_403(project_id, current_user)
    if err is not None:
        return err

    result = apply_default_stages_for_project(project_id)
    if result["already_existed"]:
        return jsonify({"error": "This project already has development stages configured."}), 409

    return jsonify({
        "ok": True,
        "message": f"Applied {result['created']} default academic development stages.",
    }), 201


@stages_bp.post("/project/<int:project_id>")
@teacher_required
def add_stage(project_id: int):
    project, err = _get_teacher_project_or_403(project_id, current_user)
    if err is not None:
        return err

    data = request.get_json(silent=True) or {}
    stage_name = str(data.get("stage_name") or "").strip()
    description = str(data.get("description") or "").strip()
    if len(stage_name) < 2:
        return jsonify({"error": "Stage name is required (at least 2 characters)."}), 400

    max_ord = (
        db.session.query(db.func.coalesce(db.func.max(ProjectStage.stage_order), 0))
        .filter_by(project_id=project_id)
        .scalar()
    )
    stage = ProjectStage(
        project_id=project_id,
        stage_name=stage_name,
        description=description or None,
        stage_order=int(max_ord or 0) + 1,
        is_active=True,
    )
    db.session.add(stage)
    db.session.commit()

    return jsonify({"ok": True, "message": f"Stage '{stage_name}' added.", "stage": stage.to_dict()}), 201


@stages_bp.put("/project/<int:project_id>/reorder")
@teacher_required
def reorder_stages(project_id: int):
    project, err = _get_teacher_project_or_403(project_id, current_user)
    if err is not None:
        return err

    data = request.get_json(silent=True) or {}
    raw_ids = data.get("stage_ids") if isinstance(data.get("stage_ids"), list) else []
    stage_ids = []
    for val in raw_ids:
        try:
            stage_ids.append(int(val))
        except (TypeError, ValueError):
            pass

    if not stage_ids:
        return jsonify({"error": "stage_ids array is required."}), 400

    for idx, st_id in enumerate(stage_ids, start=1):
        stage = ProjectStage.query.filter_by(id=st_id, project_id=project_id).first()
        if stage is not None:
            stage.stage_order = idx
    db.session.commit()

    return jsonify({"ok": True, "message": "Stage order updated."})


@stages_bp.put("/<int:stage_id>")
@teacher_required
def update_stage(stage_id: int):
    row = (
        db.session.query(ProjectStage, Project.teacher_id)
        .join(Project, Project.id == ProjectStage.project_id)
        .filter(ProjectStage.id == stage_id)
        .first()
    )
    if row is None:
        return jsonify({"error": "Stage not found."}), 404
    stage, teacher_id = row
    if current_user.role != "admin" and teacher_id != current_user.id:
        return jsonify({"error": "Access denied."}), 403

    data = request.get_json(silent=True) or {}
    stage_name = str(data.get("stage_name") if data.get("stage_name") is not None else stage.stage_name).strip()
    description = (
        str(data.get("description") or "").strip() if "description" in data else stage.description
    )
    is_active = bool(data["is_active"]) if "is_active" in data else bool(stage.is_active)

    if len(stage_name) < 2:
        return jsonify({"error": "Stage name must be at least 2 characters."}), 400

    stage.stage_name = stage_name
    stage.description = description or None
    stage.is_active = is_active
    db.session.commit()

    return jsonify({"ok": True, "message": "Stage updated.", "stage": stage.to_dict()})


@stages_bp.delete("/<int:stage_id>")
@teacher_required
def delete_stage(stage_id: int):
    row = (
        db.session.query(ProjectStage, Project.teacher_id)
        .join(Project, Project.id == ProjectStage.project_id)
        .filter(ProjectStage.id == stage_id)
        .first()
    )
    if row is None:
        return jsonify({"error": "Stage not found."}), 404
    stage, teacher_id = row
    if current_user.role != "admin" and teacher_id != current_user.id:
        return jsonify({"error": "Access denied."}), 403

    if StageSubmission.query.filter_by(project_stage_id=stage_id).first() is not None:
        return jsonify({
            "error": (
                "Cannot delete this stage because students already have submission history for it. "
                "You can deactivate it instead."
            )
        }), 409

    name = stage.stage_name
    db.session.delete(stage)
    db.session.commit()
    return jsonify({"ok": True, "message": f"Stage '{name}' deleted."})


@stages_bp.post("/submissions/<int:submission_id>/review")
@teacher_required
def review_submission(submission_id: int):
    data = request.get_json(silent=True) or {}
    decision = str(data.get("decision") or "").strip()
    feedback = str(data.get("faculty_feedback") or "").strip()

    if decision not in FACULTY_REVIEW_DECISIONS:
        return jsonify({
            "error": f"Invalid decision. Allowed: {', '.join(FACULTY_REVIEW_DECISIONS)}."
        }), 400
    if decision in ("Changes Requested", "Rejected") and len(feedback) < 3:
        return jsonify({
            "error": "Faculty feedback is required when requesting changes or rejecting a submission."
        }), 400

    row = (
        db.session.query(StageSubmission, ProjectStage.project_id, ProjectStage.stage_name, Project.teacher_id)
        .join(ProjectStage, ProjectStage.id == StageSubmission.project_stage_id)
        .join(Project, Project.id == ProjectStage.project_id)
        .filter(StageSubmission.id == submission_id)
        .first()
    )
    if row is None:
        return jsonify({"error": "Submission not found."}), 404
    submission, project_id, stage_name, teacher_id = row
    if current_user.role != "admin" and teacher_id != current_user.id:
        return jsonify({"error": "Access denied."}), 403

    progress_status = "Approved" if decision == "Approved" else "Changes Requested"

    try:
        submission.status = decision
        submission.reviewed_at = db.func.current_timestamp()
        submission.reviewed_by = current_user.id
        submission.faculty_feedback = feedback or None

        ssp = StudentStageProgress.query.filter_by(
            project_stage_id=submission.project_stage_id,
            student_id=submission.student_id,
        ).first()
        prev_status = ssp.current_status if ssp else submission.status

        if ssp is not None:
            ssp.current_status = progress_status
            ssp.latest_submission_id = submission_id
        else:
            ssp = StudentStageProgress(
                project_stage_id=submission.project_stage_id,
                student_id=submission.student_id,
                current_status=progress_status,
                latest_submission_id=submission_id,
            )
            db.session.add(ssp)

        db.session.add(
            StageStatusHistory(
                project_stage_id=submission.project_stage_id,
                student_id=submission.student_id,
                submission_id=submission_id,
                previous_status=prev_status,
                new_status=progress_status,
                changed_by=current_user.id,
                remarks=feedback or f"Faculty marked submission as {decision}",
            )
        )

        if decision == "Approved":
            db.session.flush()
            total_active = ProjectStage.query.filter_by(
                project_id=project_id, is_active=True
            ).count()
            approved_count = (
                db.session.query(db.func.count(db.func.distinct(StudentStageProgress.project_stage_id)))
                .join(ProjectStage, ProjectStage.id == StudentStageProgress.project_stage_id)
                .filter(
                    ProjectStage.project_id == project_id,
                    ProjectStage.is_active.is_(True),
                    StudentStageProgress.student_id == submission.student_id,
                    StudentStageProgress.current_status == "Approved",
                )
                .scalar()
                or 0
            )
            auto_progress = (
                min(100, round((approved_count / total_active) * 100)) if total_active > 0 else 0
            )
            db.session.add(
                ProgressUpdate(
                    project_id=project_id,
                    student_id=submission.student_id,
                    progress=auto_progress,
                    status="Completed" if auto_progress == 100 else "In Progress",
                    remarks=f"Auto-updated after faculty approved stage: {stage_name}",
                    request_id=f"stage-auto-{submission_id}-{int(time.time() * 1000)}",
                )
            )
            project = db.session.get(Project, project_id)
            if project is not None:
                project.overall_progress = auto_progress

        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    log_audit(
        actor_id=current_user.id,
        action=f"stage_submission_{decision.lower().replace(' ', '_')}",
        target_type="stage_submission",
        target_id=submission_id,
        details={"stage_name": stage_name, "student_id": submission.student_id},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": f"Submission marked as {decision}.",
        "decision": decision,
        "current_status": progress_status,
    })


@stages_bp.get("/student/project/<int:project_id>")
@student_required
@phone_verified_required
def get_student_project_stages(project_id: int):
    project = db.session.get(Project, project_id)
    if project is None:
        return jsonify({"error": "Project not found."}), 404
    if not is_student_assigned(project_id, current_user.id):
        return jsonify({"error": "Access denied: You are not assigned to this project."}), 403

    stages = (
        ProjectStage.query.filter_by(project_id=project_id, is_active=True)
        .order_by(ProjectStage.stage_order.asc(), ProjectStage.id.asc())
        .all()
    )

    progress_rows = (
        StudentStageProgress.query.join(
            ProjectStage, ProjectStage.id == StudentStageProgress.project_stage_id
        )
        .filter(
            ProjectStage.project_id == project_id,
            StudentStageProgress.student_id == current_user.id,
        )
        .all()
    )
    progress_by_stage = {p.project_stage_id: p for p in progress_rows}

    ReviewerAlias = db.aliased(User)
    sub_rows = (
        db.session.query(
            StageSubmission,
            ProjectStage.stage_name,
            ReviewerAlias.full_name,
            StageSubmissionFile.id,
            StageSubmissionFile.original_filename,
            StageSubmissionFile.file_size,
        )
        .join(ProjectStage, ProjectStage.id == StageSubmission.project_stage_id)
        .outerjoin(ReviewerAlias, ReviewerAlias.id == StageSubmission.reviewed_by)
        .outerjoin(StageSubmissionFile, StageSubmissionFile.submission_id == StageSubmission.id)
        .filter(
            ProjectStage.project_id == project_id,
            StageSubmission.student_id == current_user.id,
        )
        .order_by(StageSubmission.submitted_at.desc(), StageSubmission.id.desc())
        .all()
    )

    subs_by_stage = {}
    for sub, st_name, rev_name, fid, orig_name, fsize in sub_rows:
        d = sub.to_dict()
        d.update({
            "stage_name": st_name,
            "reviewer_name": rev_name,
            "file_id": fid,
            "original_filename": orig_name,
            "file_size": int(fsize) if fsize is not None else None,
        })
        subs_by_stage.setdefault(sub.project_stage_id, []).append(d)

    enriched_stages = []
    for st in stages:
        prog = progress_by_stage.get(st.id)
        st_subs = subs_by_stage.get(st.id, [])
        d = st.to_dict()
        d["current_status"] = prog.current_status if prog else "Not Started"
        d["latest_submission"] = st_subs[0] if st_subs else None
        d["submissions"] = st_subs
        enriched_stages.append(d)

    return jsonify({
        "project": project.to_dict(),
        "stages": enriched_stages,
        "max_upload_mb": current_app.config["MAX_UPLOAD_MB"],
        "freshness_seconds": current_app.config["OTP_FRESHNESS_SECONDS"],
    })


@stages_bp.post("/student/project/<int:project_id>/submit")
@student_required
@phone_verified_required
def submit_student_stage_work(project_id: int):
    project = db.session.get(Project, project_id)
    if project is None:
        return jsonify({"error": "Project not found."}), 404
    if not is_student_assigned(project_id, current_user.id):
        return jsonify({"error": "You are not assigned to this project."}), 403

    try:
        stage_id = int(request.form.get("project_stage_id") or 0)
    except (TypeError, ValueError):
        stage_id = 0

    status = str(request.form.get("status") or "").strip()
    remarks = str(request.form.get("remarks") or "").strip()
    challenge_nonce = str(request.form.get("challenge_nonce") or "").strip()
    id_token = str(request.form.get("idToken") or "").strip()

    stage = ProjectStage.query.filter_by(id=stage_id, project_id=project_id).first()
    if stage is None or not stage.is_active:
        return jsonify({"error": "Active development stage not found for this project."}), 404

    if status not in STUDENT_STAGE_STATUSES:
        return jsonify({
            "error": f"Invalid stage status. Allowed: {', '.join(STUDENT_STAGE_STATUSES)}."
        }), 400

    existing_prog = StudentStageProgress.query.filter_by(
        project_stage_id=stage_id, student_id=current_user.id
    ).first()
    if existing_prog is not None and existing_prog.current_status == "Approved":
        return jsonify({
            "error": "This stage is already Approved by faculty. Contact your faculty guide to reopen it."
        }), 403

    uploaded_file = request.files.get("file")
    validated_file = None
    file_bytes = None
    if uploaded_file and uploaded_file.filename:
        file_bytes = uploaded_file.read()
        validated_file = validate_file_buffer(
            uploaded_file.filename,
            file_bytes,
            current_app.config["MAX_CONTENT_LENGTH"],
        )

    try:
        verify_and_consume_update_otp(current_user, project_id, challenge_nonce, id_token)

        max_ver = (
            db.session.query(db.func.coalesce(db.func.max(StageSubmission.submission_version), 0))
            .filter_by(project_stage_id=stage_id, student_id=current_user.id)
            .scalar()
        )
        next_version = int(max_ver or 0) + 1

        submission = StageSubmission(
            project_stage_id=stage_id,
            student_id=current_user.id,
            submission_version=next_version,
            status=status,
            remarks=remarks or None,
        )
        db.session.add(submission)
        db.session.flush()

        if validated_file and file_bytes is not None:
            upload_dir = current_app.config["UPLOAD_DIR"]
            os.makedirs(upload_dir, exist_ok=True)
            stored_filename = f"{uuid.uuid4().hex}.{validated_file['ext']}"
            dest_path = resolve_safe_upload_path(upload_dir, stored_filename)
            dest_path.write_bytes(file_bytes)

            db.session.add(
                StageSubmissionFile(
                    submission_id=submission.id,
                    original_filename=validated_file["original_filename"],
                    stored_filename=stored_filename,
                    file_path=str(dest_path),
                    file_size=validated_file["file_size"],
                    mime_type=uploaded_file.mimetype or None,
                )
            )

        prev_status = existing_prog.current_status if existing_prog else "Not Started"
        if existing_prog is not None:
            existing_prog.current_status = status
            existing_prog.latest_submission_id = submission.id
        else:
            db.session.add(
                StudentStageProgress(
                    project_stage_id=stage_id,
                    student_id=current_user.id,
                    current_status=status,
                    latest_submission_id=submission.id,
                )
            )

        db.session.add(
            StageStatusHistory(
                project_stage_id=stage_id,
                student_id=current_user.id,
                submission_id=submission.id,
                previous_status=prev_status,
                new_status=status,
                changed_by=current_user.id,
                remarks=remarks or None,
            )
        )

        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return jsonify({
        "ok": True,
        "message": f"Stage '{stage.stage_name}' updated to '{status}' (Version {submission.submission_version}).",
        "submission": submission.to_dict(),
    }), 201


@stages_bp.get("/files/<int:file_id>/download")
@auth_required
@phone_verified_required
def download_stage_file(file_id: int):
    row = (
        db.session.query(
            StageSubmissionFile,
            StageSubmission.student_id,
            ProjectStage.project_id,
            Project.teacher_id,
        )
        .join(StageSubmission, StageSubmission.id == StageSubmissionFile.submission_id)
        .join(ProjectStage, ProjectStage.id == StageSubmission.project_stage_id)
        .join(Project, Project.id == ProjectStage.project_id)
        .filter(StageSubmissionFile.id == file_id)
        .first()
    )
    if row is None:
        return jsonify({"error": "File not found."}), 404

    file_row, student_id, project_id, teacher_id = row
    authorized = False
    if current_user.role == "admin":
        authorized = True
    elif current_user.role == "teacher" and teacher_id == current_user.id:
        authorized = True
    elif (
        current_user.role == "student"
        and student_id == current_user.id
        and is_student_assigned(project_id, current_user.id)
    ):
        authorized = True

    if not authorized:
        return jsonify({"error": "Access denied for this file."}), 403

    disk_path = resolve_safe_upload_path(current_app.config["UPLOAD_DIR"], file_row.stored_filename)
    if not disk_path.exists():
        return jsonify({"error": "File no longer exists on server storage."}), 404

    return send_file(disk_path, as_attachment=True, download_name=file_row.original_filename)
