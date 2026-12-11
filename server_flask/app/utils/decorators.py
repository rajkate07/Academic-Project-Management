import hashlib
import time
from functools import wraps
from flask import current_app, jsonify, session
from flask_login import current_user, logout_user


def password_signature(password_hash: str) -> str:
    return hashlib.sha256((password_hash or "").encode("utf-8")).hexdigest()[:16]


def enforce_session_idle_timeout():
    """Check 15-minute inactivity timer and password invalidation signature."""
    if not current_user.is_authenticated:
        return None

    expected_sig = password_signature(current_user.password_hash)
    if session.get("pw_sig") != expected_sig:
        logout_user()
        session.clear()
        return jsonify({"error": "Session invalidated after password change. Please log in again."}), 401

    timeout = int(current_app.config.get("SESSION_IDLE_TIMEOUT_SECONDS", 900))
    now = time.time()
    last_activity = session.get("last_activity")
    if last_activity is not None and (now - float(last_activity)) > timeout:
        logout_user()
        session.clear()
        return jsonify({
            "error": "Session expired due to inactivity (15 minutes). Please log in again.",
            "session_expired": True,
        }), 401

    if not getattr(current_user, "is_active", True):
        logout_user()
        session.clear()
        return jsonify({"error": "Session is invalid or account is deactivated."}), 401

    if current_user.account_status != "approved":
        status = current_user.account_status
        logout_user()
        session.clear()
        return jsonify({
            "error": f"Your account status is '{status}'. Please contact the administrator.",
            "account_status": status,
        }), 403

    session["last_activity"] = now
    session.permanent = True
    return None


def auth_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not current_user.is_authenticated:
            return jsonify({"error": "Authentication required."}), 401
        err_resp = enforce_session_idle_timeout()
        if err_resp is not None:
            return err_resp
        return fn(*args, **kwargs)

    return wrapper


def admin_required(fn):
    @wraps(fn)
    @auth_required
    def wrapper(*args, **kwargs):
        if current_user.role != "admin":
            return jsonify({"error": "Administrator access required."}), 403
        return fn(*args, **kwargs)

    return wrapper


def teacher_required(fn):
    @wraps(fn)
    @auth_required
    def wrapper(*args, **kwargs):
        if current_user.role not in ("teacher", "admin"):
            return jsonify({"error": "Teacher access required."}), 403
        return fn(*args, **kwargs)

    return wrapper


def student_required(fn):
    @wraps(fn)
    @auth_required
    def wrapper(*args, **kwargs):
        if current_user.role != "student":
            return jsonify({"error": "Student access required."}), 403
        return fn(*args, **kwargs)

    return wrapper


def phone_verified_required(fn):
    @wraps(fn)
    @auth_required
    def wrapper(*args, **kwargs):
        if current_user.role == "student" and current_user.must_change_password:
            return jsonify({
                "error": "You must change your temporary password before continuing.",
                "require_password_change": True,
            }), 403
        if current_user.role == "student" and not current_user.phone_verified:
            return jsonify({
                "error": "First-login mobile OTP verification is required.",
                "requires_phone_verification": True,
            }), 403
        return fn(*args, **kwargs)

    return wrapper
