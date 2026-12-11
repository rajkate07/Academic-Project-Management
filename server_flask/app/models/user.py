from datetime import datetime
from app.extensions import db


def serialize_dt(value):
    if value is None:
        return None
    if isinstance(value, str):
        return value
    if isinstance(value, datetime):
        return value.isoformat()
    return value.isoformat()


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    full_name = db.Column(db.String(120), nullable=False)
    roll_number = db.Column(db.String(40), unique=True, nullable=True)
    department = db.Column(db.String(100), nullable=True)
    email = db.Column(db.String(120), nullable=False, unique=True)
    mobile_number = db.Column(db.String(20), nullable=False, unique=True)
    password_hash = db.Column(db.String(255), nullable=False)
    firebase_uid = db.Column(db.String(128), unique=True, nullable=True)
    phone_verified = db.Column(db.Boolean, nullable=False, default=False)
    role = db.Column(db.Enum("admin", "teacher", "student", name="user_role_enum"), nullable=False)
    account_status = db.Column(
        db.Enum("pending_approval", "approved", "rejected", "suspended", name="account_status_enum"),
        nullable=False,
        default="approved",
    )
    must_change_password = db.Column(db.Boolean, nullable=False, default=False)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())

    # Flask-Login interface properties (explicit so is_active column stays mapped)
    @property
    def is_authenticated(self):
        return True

    @property
    def is_anonymous(self):
        return False

    def get_id(self):
        return str(self.id)

    def to_safe_dict(self):
        return {
            "id": self.id,
            "full_name": self.full_name,
            "roll_number": self.roll_number,
            "department": self.department,
            "email": self.email,
            "mobile_number": self.mobile_number,
            "firebase_uid": self.firebase_uid,
            "phone_verified": bool(self.phone_verified),
            "role": self.role,
            "account_status": self.account_status,
            "must_change_password": bool(self.must_change_password),
            "is_active": bool(self.is_active),
            "created_at": serialize_dt(self.created_at),
        }


class PasswordResetToken(db.Model):
    __tablename__ = "password_reset_tokens"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash = db.Column(db.String(64), nullable=False, unique=True)
    expires_at = db.Column(db.BigInteger, nullable=False)
    used_at = db.Column(db.BigInteger, nullable=True)
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())


class AuditLog(db.Model):
    __tablename__ = "audit_logs"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    actor_id = db.Column(db.Integer, nullable=True)
    action = db.Column(db.String(100), nullable=False)
    target_type = db.Column(db.String(50), nullable=False)
    target_id = db.Column(db.Integer, nullable=True)
    details = db.Column(db.JSON, nullable=True)
    ip_address = db.Column(db.String(45), nullable=True)
    created_at = db.Column(db.TIMESTAMP, nullable=False, server_default=db.func.current_timestamp())
