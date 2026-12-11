import os
import uuid
from flask import Blueprint, current_app, jsonify, request, send_file
from flask_login import current_user
from app.extensions import db
from app.models.project import Project, UploadedFile
from app.services.otp_service import is_student_assigned
from app.utils.decorators import auth_required, phone_verified_required, student_required
from app.utils.security import resolve_safe_upload_path, validate_file_buffer

uploads_bp = Blueprint("uploads", __name__, url_prefix="/api")


@uploads_bp.post("/projects/<int:project_id>/upload")
@student_required
@phone_verified_required
def upload_project_file(project_id: int):
    project = db.session.get(Project, project_id)
    if project is None:
        return jsonify({"error": "Project not found."}), 404
    if not is_student_assigned(project_id, current_user.id):
        return jsonify({"error": "You are not assigned to this project."}), 403

    uploaded_file = request.files.get("file")
    if not uploaded_file or not uploaded_file.filename:
        return jsonify({"error": "Please select a file to upload."}), 400

    file_bytes = uploaded_file.read()
    validated = validate_file_buffer(
        uploaded_file.filename,
        file_bytes,
        current_app.config["MAX_CONTENT_LENGTH"],
    )

    upload_dir = current_app.config["UPLOAD_DIR"]
    os.makedirs(upload_dir, exist_ok=True)
    stored_filename = f"{uuid.uuid4().hex}.{validated['ext']}"
    dest_path = resolve_safe_upload_path(upload_dir, stored_filename)
    dest_path.write_bytes(file_bytes)

    record = UploadedFile(
        project_id=project_id,
        student_id=current_user.id,
        original_filename=validated["original_filename"],
        stored_filename=stored_filename,
        file_path=str(dest_path),
        file_size=validated["file_size"],
    )
    db.session.add(record)
    db.session.commit()

    return jsonify({
        "ok": True,
        "message": f"File '{validated['original_filename']}' uploaded successfully.",
        "file": record.to_dict(),
    }), 201


@uploads_bp.get("/uploads/<int:file_id>/download")
@auth_required
@phone_verified_required
def download_project_file(file_id: int):
    row = (
        db.session.query(UploadedFile, Project.teacher_id)
        .join(Project, Project.id == UploadedFile.project_id)
        .filter(UploadedFile.id == file_id)
        .first()
    )
    if row is None:
        return jsonify({"error": "File not found."}), 404
    file_record, teacher_id = row

    authorized = False
    if current_user.role == "admin":
        authorized = True
    elif current_user.role == "teacher" and teacher_id == current_user.id:
        authorized = True
    elif current_user.role == "student" and is_student_assigned(
        file_record.project_id, current_user.id
    ):
        authorized = True

    if not authorized:
        return jsonify({"error": "Access denied."}), 403

    safe_path = resolve_safe_upload_path(current_app.config["UPLOAD_DIR"], file_record.stored_filename)
    if not safe_path.exists():
        return jsonify({"error": "Stored file not found on disk."}), 404

    return send_file(safe_path, as_attachment=True, download_name=file_record.original_filename)
