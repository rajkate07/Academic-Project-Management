import hashlib
import secrets
import time
from flask import Blueprint, current_app, jsonify, request, session
from flask_login import current_user, login_user, logout_user
from flask_wtf.csrf import generate_csrf
from sqlalchemy import func
from app.extensions import csrf, db
from app.models.user import PasswordResetToken, User
from app.services.audit_service import log_audit
from app.services.email_service import EmailNotConfiguredError, is_email_configured, send_email
from app.services.firebase_service import is_firebase_admin_configured
from app.services.otp_service import verify_first_login_phone
from app.utils.decorators import auth_required, password_signature
from app.utils.rate_limit import rate_limiter
from app.utils.security import (
    AppError,
    hash_password,
    needs_hash_upgrade,
    normalize_mobile_number,
    validate_email_address,
    verify_password,
)

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@auth_bp.get("/csrf-token")
def get_csrf_token():
    return jsonify({"csrf_token": generate_csrf()})


@auth_bp.get("/me")
@auth_required
def me():
    return jsonify({
        "user": current_user.to_safe_dict(),
        "firebase_admin_ready": is_firebase_admin_configured(),
        "email_configured": is_email_configured(),
        "csrf_token": generate_csrf(),
    })


@auth_bp.post("/register-faculty")
def register_faculty():
    data = request.get_json(silent=True) or {}
    full_name = str(data.get("full_name") or "").strip()
    raw_email = str(data.get("email") or "").strip()
    raw_mobile = str(data.get("mobile_number") or "").strip()
    department = str(data.get("department") or "").strip()
    password = str(data.get("password") or "")
    confirm_password = str(data.get("confirm_password") or "")

    if len(full_name) < 2:
        return jsonify({"error": "Full name must be at least 2 characters."}), 400
    if not department:
        return jsonify({"error": "Department is required."}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400
    if password != confirm_password:
        return jsonify({"error": "Password and confirmation do not match."}), 400

    email = validate_email_address(raw_email)
    mobile = normalize_mobile_number(raw_mobile)

    existing = User.query.filter(
        (func.lower(User.email) == email) | (User.mobile_number == mobile)
    ).first()
    if existing is not None:
        return jsonify({"error": "An account with this email or mobile number already exists."}), 400

    user = User(
        full_name=full_name,
        email=email,
        mobile_number=mobile,
        department=department,
        password_hash=hash_password(password),
        role="teacher",
        account_status="pending_approval",
        phone_verified=True,
        is_active=True,
    )
    db.session.add(user)
    db.session.commit()

    log_audit(
        actor_id=user.id,
        action="faculty_registered_pending_approval",
        target_type="user",
        target_id=user.id,
        details={"email": email, "department": department},
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": (
            "Registration successful! Your faculty account has been submitted for Admin approval. "
            "You can log in once approved."
        ),
    }), 201


@auth_bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    identifier = str(data.get("identifier") or "").strip()
    password = str(data.get("password") or "")

    if not identifier or not password:
        return jsonify({"error": "Please enter both your email/roll number and password."}), 400

    client_ip = request.remote_addr or "unknown"
    lowered = identifier.lower()
    rate_key = f"login:{client_ip}:{lowered}"
    allowed, retry_after = rate_limiter.check_and_record(
        rate_key,
        current_app.config["LOGIN_RATE_LIMIT_MAX_ATTEMPTS"],
        current_app.config["LOGIN_RATE_LIMIT_WINDOW_SECONDS"],
    )
    if not allowed:
        return jsonify({
            "error": f"Too many login attempts. Please wait {retry_after} seconds and try again."
        }), 429

    user = User.query.filter(
        (func.lower(User.email) == lowered) | (func.lower(User.roll_number) == lowered)
    ).first()

    if user is None or not verify_password(password, user.password_hash):
        return jsonify({"error": "Invalid email/roll number or password."}), 401

    if needs_hash_upgrade(user.password_hash):
        user.password_hash = hash_password(password)
        db.session.commit()

    if not user.is_active:
        return jsonify({"error": "This account has been deactivated. Contact the administrator."}), 403

    if user.account_status == "pending_approval":
        return jsonify({
            "error": "Your faculty registration is currently Pending Approval from the Administrator. Please check back later.",
            "account_status": "pending_approval",
        }), 403
    if user.account_status == "rejected":
        return jsonify({
            "error": "Your faculty account registration was rejected by the administrator.",
            "account_status": "rejected",
        }), 403
    if user.account_status == "suspended":
        return jsonify({
            "error": "Your account has been suspended by the administrator.",
            "account_status": "suspended",
        }), 403

    login_user(user)
    session.permanent = True
    session["last_activity"] = time.time()
    session["pw_sig"] = password_signature(user.password_hash)

    return jsonify({"ok": True, "user": user.to_safe_dict(), "csrf_token": generate_csrf()})


@auth_bp.post("/logout")
def logout():
    logout_user()
    session.clear()
    return jsonify({"ok": True, "message": "Logged out securely."})


@auth_bp.post("/forgot-password")
def forgot_password():
    data = request.get_json(silent=True) or {}
    raw_email = str(data.get("email") or "").strip()
    if not raw_email:
        return jsonify({"error": "Please enter your registered email address."}), 400

    client_ip = request.remote_addr or "unknown"
    rate_key = f"forgot:{client_ip}"
    allowed, retry_after = rate_limiter.check_and_record(rate_key, 5, 300)
    if not allowed:
        return jsonify({
            "error": f"Too many password reset requests. Please wait {retry_after} seconds."
        }), 429

    email = raw_email.lower()
    user = User.query.filter(func.lower(User.email) == email).first()
    debug_preview = None

    if user is not None:
        raw_token = secrets.token_hex(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        now_ms = int(time.time() * 1000)
        ttl_min = current_app.config["PASSWORD_RESET_TTL_MINUTES"]
        expires_at_ms = now_ms + ttl_min * 60 * 1000

        db.session.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=token_hash,
                expires_at=expires_at_ms,
            )
        )
        db.session.commit()

        client_origin = current_app.config["CLIENT_ORIGIN"]
        reset_link = f"{client_origin}/reset-password?token={raw_token}"
        email_body = (
            f"Hello {user.full_name},\n\n"
            "You requested a password reset for your Academic Project Management account.\n\n"
            f"Please click the link below to set a new password:\n{reset_link}\n\n"
            f"This link is single-use and will expire in {ttl_min} minutes.\n"
            "If you did not make this request, you can safely ignore this email."
        )
        html_body = (
            f"<p>Hello <strong>{user.full_name}</strong>,</p>"
            "<p>You requested a password reset for your Academic Project Management account.</p>"
            f'<p><a href="{reset_link}" style="background-color:#0284c7;color:white;padding:10px 16px;'
            'text-decoration:none;border-radius:6px;display:inline-block;">Reset Password</a></p>'
            f"<p>Or copy this link into your browser:<br/><code>{reset_link}</code></p>"
            f"<p><em>This link is single-use and will expire in {ttl_min} minutes.</em></p>"
        )
        try:
            send_email(
                to=user.email,
                subject="APM - Password Reset Request",
                text=email_body,
                html=html_body,
            )
        except EmailNotConfiguredError:
            debug_preview = {
                "message": "SMTP is not configured. Development reset link generated:",
                "reset_link": reset_link,
            }
        except Exception:
            pass

        log_audit(
            actor_id=user.id,
            action="password_reset_requested",
            target_type="user",
            target_id=user.id,
            ip_address=request.remote_addr,
        )

    return jsonify({
        "ok": True,
        "message": "If that email is registered in our system, a password reset link has been sent to it.",
        "dev_notice": debug_preview,
    })


@auth_bp.post("/reset-password")
def reset_password():
    data = request.get_json(silent=True) or {}
    raw_token = str(data.get("token") or "").strip()
    new_password = str(data.get("new_password") or "")
    confirm_password = str(data.get("confirm_password") or "")

    if not raw_token:
        return jsonify({"error": "Reset token is required."}), 400
    if len(new_password) < 6:
        return jsonify({"error": "New password must be at least 6 characters long."}), 400
    if new_password != confirm_password:
        return jsonify({"error": "Passwords do not match."}), 400

    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    record = PasswordResetToken.query.filter_by(token_hash=token_hash).first()
    if record is None:
        return jsonify({"error": "Invalid password reset token."}), 400
    if record.used_at:
        return jsonify({"error": "This password reset token has already been used."}), 400

    now_ms = int(time.time() * 1000)
    if now_ms > int(record.expires_at):
        return jsonify({"error": "This password reset link has expired. Please request a new one."}), 400

    user = db.session.get(User, record.user_id)
    if user is None:
        return jsonify({"error": "User account not found."}), 404

    user.password_hash = hash_password(new_password)
    user.must_change_password = False
    record.used_at = now_ms
    db.session.commit()

    logout_user()
    session.clear()

    log_audit(
        actor_id=user.id,
        action="password_reset_completed",
        target_type="user",
        target_id=user.id,
        ip_address=request.remote_addr,
    )

    return jsonify({
        "ok": True,
        "message": "Password has been successfully reset! Please log in with your new password.",
    })


@auth_bp.post("/mandatory-change-password")
@auth_required
def mandatory_change_password():
    data = request.get_json(silent=True) or {}
    current_password = str(data.get("current_password") or "")
    new_password = str(data.get("new_password") or "")
    confirm_password = str(data.get("confirm_password") or "")

    if not verify_password(current_password, current_user.password_hash):
        return jsonify({"error": "Current temporary password is incorrect."}), 400
    if len(new_password) < 6:
        return jsonify({"error": "New password must be at least 6 characters long."}), 400
    if new_password == current_password:
        return jsonify({"error": "New password cannot be identical to the temporary password."}), 400
    if new_password != confirm_password:
        return jsonify({"error": "New password and confirmation do not match."}), 400

    current_user.password_hash = hash_password(new_password)
    current_user.must_change_password = False
    db.session.commit()
    session["pw_sig"] = password_signature(current_user.password_hash)

    log_audit(
        actor_id=current_user.id,
        action="mandatory_password_changed",
        target_type="user",
        target_id=current_user.id,
        ip_address=request.remote_addr,
    )

    return jsonify({"ok": True, "message": "Password updated successfully! You can now proceed."})


@auth_bp.post("/verify-first-phone")
@auth_required
def verify_first_phone():
    if current_user.role != "student":
        return jsonify({"error": "Only student accounts require phone verification."}), 403
    data = request.get_json(silent=True) or {}
    id_token = str(data.get("idToken") or "").strip()
    verify_first_login_phone(current_user, id_token)
    db.session.refresh(current_user)
    return jsonify({
        "ok": True,
        "message": "Mobile number verified successfully.",
        "user": current_user.to_safe_dict(),
    })


@auth_bp.post("/profile/password")
@auth_required
def profile_password():
    data = request.get_json(silent=True) or {}
    current_password = str(data.get("current_password") or "")
    new_password = str(data.get("new_password") or "")
    confirm_password = str(data.get("confirm_password") or "")

    if not verify_password(current_password, current_user.password_hash):
        return jsonify({"error": "Current password is incorrect."}), 400
    if len(new_password) < 6:
        return jsonify({"error": "New password must be at least 6 characters long."}), 400
    if new_password != confirm_password:
        return jsonify({"error": "New password and confirmation do not match."}), 400

    current_user.password_hash = hash_password(new_password)
    db.session.commit()
    session["pw_sig"] = password_signature(current_user.password_hash)
    return jsonify({"ok": True, "message": "Password updated successfully."})
