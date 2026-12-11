from app.extensions import db
from app.models.user import serialize_dt


class Project(db.Model):
    __tablename__ = "projects"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_code = db.Column(db.String(30), nullable=False, unique=True)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=False)
    deadline = db.Column(db.Date, nullable=False)
    teacher_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    project_status = db.Column(
        db.Enum("Active", "Completed", "Archived", name="project_status_enum"),
        nullable=False,
        default="Active",
    )
    evaluation_status = db.Column(
        db.Enum("Pending", "Approved", "Rejected", name="evaluation_status_enum"),
        nullable=False,
        default="Pending",
    )
    overall_progress = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())

    def to_dict(self):
        return {
            "id": self.id,
            "project_code": self.project_code,
            "title": self.title,
            "description": self.description,
            "deadline": serialize_dt(self.deadline),
            "teacher_id": self.teacher_id,
            "project_status": self.project_status,
            "evaluation_status": self.evaluation_status,
            "overall_progress": int(self.overall_progress or 0),
            "created_at": serialize_dt(self.created_at),
        }


class ProjectMember(db.Model):
    __tablename__ = "project_members"
    __table_args__ = (db.UniqueConstraint("project_id", "student_id", name="uq_project_student"),)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    membership_status = db.Column(
        db.Enum("active", "removed", "completed", name="membership_status_enum"),
        nullable=False,
        default="active",
    )
    contribution_notes = db.Column(db.Text, nullable=True)
    assigned_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())


class Task(db.Model):
    __tablename__ = "tasks"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=True)
    status = db.Column(
        db.Enum("Pending", "In Progress", "Completed", name="task_status_enum"),
        nullable=False,
        default="Pending",
    )
    deadline = db.Column(db.Date, nullable=True)
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())

    def to_dict(self):
        return {
            "id": self.id,
            "project_id": self.project_id,
            "title": self.title,
            "description": self.description,
            "status": self.status,
            "deadline": serialize_dt(self.deadline),
            "created_at": serialize_dt(self.created_at),
        }


class ProgressUpdate(db.Model):
    __tablename__ = "progress_updates"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    progress = db.Column(db.Integer, nullable=False)
    status = db.Column(
        db.Enum("Not Started", "In Progress", "Submitted", "Under Review", "Completed", name="pu_status_enum"),
        nullable=False,
    )
    remarks = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())
    request_id = db.Column(db.String(64), nullable=False, unique=True)

    def to_dict(self):
        return {
            "id": self.id,
            "project_id": self.project_id,
            "student_id": self.student_id,
            "progress": int(self.progress),
            "status": self.status,
            "remarks": self.remarks,
            "created_at": serialize_dt(self.created_at),
            "request_id": self.request_id,
        }


class Feedback(db.Model):
    __tablename__ = "feedback"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    teacher_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    comments = db.Column(db.Text, nullable=False)
    decision = db.Column(
        db.Enum("Comment", "Approved", "Rejected", name="feedback_decision_enum"),
        nullable=False,
        default="Comment",
    )
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())

    def to_dict(self):
        return {
            "id": self.id,
            "project_id": self.project_id,
            "teacher_id": self.teacher_id,
            "student_id": self.student_id,
            "comments": self.comments,
            "decision": self.decision,
            "created_at": serialize_dt(self.created_at),
        }


class UploadedFile(db.Model):
    __tablename__ = "uploaded_files"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    original_filename = db.Column(db.String(255), nullable=False)
    stored_filename = db.Column(db.String(255), nullable=False, unique=True)
    file_path = db.Column(db.String(500), nullable=False)
    file_size = db.Column(db.Integer, nullable=False)
    uploaded_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())

    def to_dict(self):
        return {
            "id": self.id,
            "project_id": self.project_id,
            "student_id": self.student_id,
            "original_filename": self.original_filename,
            "stored_filename": self.stored_filename,
            "file_path": self.file_path,
            "file_size": int(self.file_size),
            "uploaded_at": serialize_dt(self.uploaded_at),
        }
