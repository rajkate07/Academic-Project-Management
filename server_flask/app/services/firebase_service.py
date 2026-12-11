import json
from pathlib import Path
from flask import current_app
import firebase_admin
from firebase_admin import auth as fb_auth, credentials
from app.utils.security import AppError

_custom_token_verifier = None


def set_token_verifier_for_testing(fn):
    global _custom_token_verifier
    _custom_token_verifier = fn


def _get_service_account_path() -> Path | None:
    raw = (current_app.config.get("FIREBASE_SERVICE_ACCOUNT_PATH") or "").strip()
    if not raw:
        return None
    p = Path(raw)
    return p if p.exists() else None


def is_firebase_admin_configured() -> bool:
    return _get_service_account_path() is not None


def _ensure_firebase_app():
    if firebase_admin._apps:
        return firebase_admin.get_app()
    sa_path = _get_service_account_path()
    if not sa_path:
        raise AppError(
            "Firebase Admin SDK is not configured. Place your service-account JSON at server/firebase-service-account.json.",
            500,
        )
    cred = credentials.Certificate(str(sa_path))
    options = {}
    project_id = current_app.config.get("FIREBASE_PROJECT_ID")
    if project_id:
        options["projectId"] = project_id
    else:
        with sa_path.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
            if data.get("project_id"):
                options["projectId"] = data["project_id"]
    return firebase_admin.initialize_app(cred, options or None)


def verify_firebase_id_token(id_token: str) -> dict:
    if not id_token or not isinstance(id_token, str):
        raise AppError("Missing Firebase ID token.", 400)

    token = id_token.strip()
    if _custom_token_verifier is not None:
        decoded = _custom_token_verifier(token)
    else:
        fb_app = _ensure_firebase_app()
        try:
            decoded = fb_auth.verify_id_token(token, app=fb_app)
        except Exception as exc:
            err_name = type(exc).__name__
            msg = str(exc)
            if "ExpiredIdTokenError" in err_name or "expired" in msg.lower():
                raise AppError("Firebase verification token has expired. Please request a new OTP.", 400)
            if "RevokedIdTokenError" in err_name or "revoked" in msg.lower():
                raise AppError("Firebase token has been revoked.", 400)
            detail = f" ({msg})" if current_app.config.get("ENV_NAME") == "development" and msg else ""
            raise AppError(f"Invalid Firebase verification token{detail}.", 400)

    uid = decoded.get("uid") or decoded.get("sub")
    phone_number = decoded.get("phone_number")
    auth_time = decoded.get("auth_time")

    if not uid:
        raise AppError("Firebase token is missing user identifier.", 400)
    if not phone_number:
        raise AppError("Firebase token does not contain a verified phone number.", 400)
    if not isinstance(auth_time, (int, float)):
        raise AppError("Firebase token is missing authentication timestamp (auth_time).", 400)

    return {
        **decoded,
        "uid": uid,
        "phone_number": phone_number,
        "auth_time": float(auth_time),
    }
