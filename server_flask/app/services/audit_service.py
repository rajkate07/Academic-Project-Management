from app.extensions import db
from app.models.user import AuditLog


def log_audit(actor_id=None, action="", target_type="", target_id=None, details=None, ip_address=None):
    try:
        entry = AuditLog(
            actor_id=actor_id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            details=details,
            ip_address=ip_address,
        )
        db.session.add(entry)
        db.session.commit()
    except Exception as exc:
        db.session.rollback()
        print(f"Failed to write audit log: {exc}")
