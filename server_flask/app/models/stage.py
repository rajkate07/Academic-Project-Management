from app.extensions import db
from app.models.user import serialize_dt


class UpdateChallenge(db.Model):
    __tablename__ = "update_challenges"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    student_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    nonce_hash = db.Column(db.String(64), nullable=False)
    purpose = db.Column(db.String(50), nullable=False, default="progress_update")
    expires_at_epoch = db.Column(db.BigInteger, nullable=False)
    consumed_at_epoch = db.Column(db.BigInteger, nullable=True)
    created_at_epoch = db.Column(db.BigInteger, nullable=False)
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())


class ProjectStage(db.Model):
    __tablename__ = "project_stages"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    stage_name = db.Column(db.String(120), nullable=False)
    description = db.Column(db.Text, nullable=True)
    stage_order = db.Column(db.Integer, nullable=False, default=1)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())
    updated_at = db.Column(
        db.TIMESTAMP,
        nullable=False,
        server_default=db.func.current_timestamp(),
        onupdate=db.func.current_timestamp(),
    )

    def to_dict(self):
        return {
            "id": self.id,
            "project_id": self.project_id,
            "stage_name": self.stage_name,
            "description": self.description,
            "stage_order": int(self.stage_order),
            "is_active": bool(self.is_active),
            "created_at": serialize_dt(self.created_at),
            "updated_at": serialize_dt(self.updated_at),
        }


class StudentStageProgress(db.Model):
    __tablename__ = "student_stage_progress"
    __table_args__ = (db.UniqueConstraint("project_stage_id", "student_id", name="uq_ssp_stage_student"),)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_stage_id = db.Column(
        db.Integer, db.ForeignKey("project_stages.id", ondelete="CASCADE"), nullable=False
    )
    student_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    current_status = db.Column(
        db.Enum(
            "Not Started",
            "In Progress",
            "Submitted for Review",
            "Approved",
            "Changes Requested",
            name="ssp_status_enum",
        ),
        nullable=False,
        default="Not Started",
    )
    latest_submission_id = db.Column(db.Integer, nullable=True)
    updated_at = db.Column(
        db.TIMESTAMP,
        nullable=False,
        server_default=db.func.current_timestamp(),
        onupdate=db.func.current_timestamp(),
    )

    def to_dict(self):
        return {
            "id": self.id,
            "project_stage_id": self.project_stage_id,
            "student_id": self.student_id,
            "current_status": self.current_status,
            "latest_submission_id": self.latest_submission_id,
            "updated_at": serialize_dt(self.updated_at),
        }


class StageSubmission(db.Model):
    __tablename__ = "stage_submissions"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_stage_id = db.Column(
        db.Integer, db.ForeignKey("project_stages.id", ondelete="CASCADE"), nullable=False
    )
    student_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    submission_version = db.Column(db.Integer, nullable=False, default=1)
    status = db.Column(
        db.Enum(
            "In Progress",
            "Submitted for Review",
            "Approved",
            "Changes Requested",
            "Rejected",
            name="ss_status_enum",
        ),
        nullable=False,
    )
    remarks = db.Column(db.Text, nullable=True)
    submitted_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())
    reviewed_at = db.Column(db.TIMESTAMP, nullable=True)
    reviewed_by = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    faculty_feedback = db.Column(db.Text, nullable=True)

    def to_dict(self):
        return {
            "id": self.id,
            "project_stage_id": self.project_stage_id,
            "student_id": self.student_id,
            "submission_version": int(self.submission_version),
            "status": self.status,
            "remarks": self.remarks,
            "submitted_at": serialize_dt(self.submitted_at),
            "reviewed_at": serialize_dt(self.reviewed_at),
            "reviewed_by": self.reviewed_by,
            "faculty_feedback": self.faculty_feedback,
        }


class StageSubmissionFile(db.Model):
    __tablename__ = "stage_submission_files"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    submission_id = db.Column(
        db.Integer, db.ForeignKey("stage_submissions.id", ondelete="CASCADE"), nullable=False
    )
    original_filename = db.Column(db.String(255), nullable=False)
    stored_filename = db.Column(db.String(255), nullable=False, unique=True)
    file_path = db.Column(db.String(500), nullable=False)
    file_size = db.Column(db.Integer, nullable=False)
    mime_type = db.Column(db.String(120), nullable=True)
    uploaded_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())


class StageStatusHistory(db.Model):
    __tablename__ = "stage_status_history"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_stage_id = db.Column(
        db.Integer, db.ForeignKey("project_stages.id", ondelete="CASCADE"), nullable=False
    )
    student_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    submission_id = db.Column(db.Integer, nullable=True)
    previous_status = db.Column(db.String(40), nullable=False)
    new_status = db.Column(db.String(40), nullable=False)
    changed_by = db.Column(db.Integer, nullable=True)
    remarks = db.Column(db.Text, nullable=True)
    changed_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())
