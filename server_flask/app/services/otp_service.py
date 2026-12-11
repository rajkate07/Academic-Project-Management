import base64
import hashlib
import os
import time
from datetime import datetime, timezone
from flask import current_app
from app.extensions import db
from app.models.user import User
from app.models.project import ProjectMember
from app.models.stage import UpdateChallenge
from app.services.firebase_service import verify_firebase_id_token
from app.utils.rate_limit import rate_limiter
from app.utils.security import AppError


def _hash_nonce(raw_nonce: str) -> str:
    return hashlib.sha256(raw_nonce.encode("utf-8")).hexdigest()


def _enforce_otp_rate_limit(student_id: int, action: str):
    key = f"otp:{action}:{student_id}"
    allowed, retry_after = rate_limiter.check_and_record(
        key,
        current_app.config["OTP_RATE_LIMIT_MAX_ATTEMPTS"],
        current_app.config["OTP_RATE_LIMIT_WINDOW_SECONDS"],
    )
    if not allowed:
        raise AppError(
            f"Too many OTP verification attempts. Please try again in {retry_after} seconds.",
            429,
        )


def is_student_assigned(project_id: int, student_id: int) -> bool:
    member = ProjectMember.query.filter_by(project_id=project_id, student_id=student_id).first()
    return member is not None


def verify_first_login_phone(student: User, id_token: str) -> dict:
    if student.role != "student":
        raise AppError("Only student accounts require mobile OTP verification.", 403)

    _enforce_otp_rate_limit(student.id, "first_login")
    claims = verify_firebase_id_token(id_token)

    if claims["phone_number"] != student.mobile_number:
        raise AppError(
            "Verified mobile number does not match the registered student mobile number.",
            403,
        )

    now_epoch = time.time()
    if now_epoch - claims["auth_time"] > current_app.config["OTP_FRESHNESS_SECONDS"]:
        raise AppError(
            "OTP verification has expired. Please request a fresh OTP and try again.",
            400,
        )

    conflict = User.query.filter(
        User.firebase_uid == claims["uid"],
        User.id != student.id,
    ).first()
    if conflict is not None:
        raise AppError("This Firebase phone account is already linked to another user.", 409)

    student.phone_verified = True
    student.firebase_uid = claims["uid"]
    db.session.commit()
    return claims


def issue_update_challenge(student: User, project_id: int) -> dict:
    if student.role != "student":
        raise AppError("Only students can request progress update challenges.", 403)
    if not student.phone_verified:
        raise AppError("First-login phone verification must be completed first.", 403)
    if not is_student_assigned(project_id, student.id):
        raise AppError("You are not assigned to this project.", 403)

    _enforce_otp_rate_limit(student.id, f"challenge:{project_id}")

    raw_nonce = base64.urlsafe_b64encode(os.urandom(32)).rstrip(b"=").decode("ascii")
    nonce_hash = _hash_nonce(raw_nonce)
    now_ms = int(time.time() * 1000)
    ttl_seconds = current_app.config["OTP_CHALLENGE_TTL_SECONDS"]
    expires_at_ms = now_ms + ttl_seconds * 1000
    expires_at = datetime.fromtimestamp(expires_at_ms / 1000.0, tz=timezone.utc)

    challenge = UpdateChallenge(
        student_id=student.id,
        project_id=project_id,
        nonce_hash=nonce_hash,
        purpose="progress_update",
        expires_at_epoch=expires_at_ms,
        created_at_epoch=now_ms,
    )
    db.session.add(challenge)
    db.session.commit()

    return {"raw_nonce": raw_nonce, "expires_at": expires_at}


def verify_and_consume_update_otp(student: User, project_id: int, raw_nonce: str, id_token: str) -> UpdateChallenge:
    if student.role != "student":
        raise AppError("Only students can submit progress updates.", 403)
    if not student.phone_verified:
        raise AppError("Complete first-login phone verification first.", 403)
    if not is_student_assigned(project_id, student.id):
        raise AppError("You are not assigned to this project.", 403)
    if not raw_nonce or not isinstance(raw_nonce, str):
        raise AppError("Missing update verification challenge.", 400)

    _enforce_otp_rate_limit(student.id, f"verify_update:{project_id}")

    nonce_hash = _hash_nonce(raw_nonce.strip())
    challenge = UpdateChallenge.query.filter_by(
        nonce_hash=nonce_hash,
        student_id=student.id,
        project_id=project_id,
        purpose="progress_update",
    ).first()

    if challenge is None:
        raise AppError("Invalid verification challenge for this student and project.", 400)
    if challenge.consumed_at_epoch:
        raise AppError(
            "This verification challenge has already been used. Please verify with a new OTP.",
            400,
        )

    now_ms = int(time.time() * 1000)
    if now_ms > int(challenge.expires_at_epoch):
        raise AppError(
            "The update verification challenge has expired. Please request a new OTP.",
            400,
        )

    claims = verify_firebase_id_token(id_token)
    if claims["phone_number"] != student.mobile_number:
        raise AppError(
            "Verified mobile number does not match your registered student number.",
            403,
        )

    now_epoch = now_ms / 1000.0
    challenge_created_epoch = float(challenge.created_at_epoch) / 1000.0

    if now_epoch - claims["auth_time"] > current_app.config["OTP_FRESHNESS_SECONDS"]:
        raise AppError(
            "OTP authentication is too old. Please complete a fresh OTP verification for this update.",
            400,
        )

    if claims["auth_time"] < challenge_created_epoch - 5.0:
        raise AppError(
            "A new OTP verification is required after starting this update. Previous tokens cannot be reused.",
            400,
        )

    challenge.consumed_at_epoch = now_ms
    db.session.flush()
    return challenge
