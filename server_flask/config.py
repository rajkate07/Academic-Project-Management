import os
import secrets
from datetime import timedelta
from pathlib import Path
from dotenv import load_dotenv

FLASK_ROOT = Path(__file__).resolve().parent
PROJECT_ROOT = FLASK_ROOT.parent
NODE_SERVER_ROOT = PROJECT_ROOT / "server"

# Load server_flask/.env if present, otherwise fallback to server/.env
_flask_env = FLASK_ROOT / ".env"
_node_env = NODE_SERVER_ROOT / ".env"
if _flask_env.exists():
    load_dotenv(_flask_env)
elif _node_env.exists():
    load_dotenv(_node_env)


def _normalize_db_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if not url:
        return ""
    if url.startswith("mysql://"):
        return "mysql+pymysql://" + url[len("mysql://"):]
    return url


def _resolve_upload_dir() -> Path:
    raw = (os.getenv("UPLOAD_DIR") or "").strip()
    if raw:
        p = Path(raw)
        if p.is_absolute():
            return p
        # If relative 'uploads' exists in Node server/uploads (with live project files), reuse it
        node_uploads = (NODE_SERVER_ROOT / p).resolve()
        if node_uploads.exists():
            return node_uploads
        return (FLASK_ROOT / p).resolve()
    node_default = (NODE_SERVER_ROOT / "uploads").resolve()
    if node_default.exists():
        return node_default
    return (FLASK_ROOT / "uploads").resolve()


def _resolve_firebase_sa_path() -> str:
    raw = (os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH") or "firebase-service-account.json").strip()
    if not raw:
        return ""
    p = Path(raw)
    if p.is_absolute():
        return str(p) if p.exists() else ""
    for base in (FLASK_ROOT, NODE_SERVER_ROOT):
        candidate = (base / p).resolve()
        if candidate.exists():
            return str(candidate)
    return ""


class Config:
    PORT = int(os.getenv("PORT") or 5000)
    ENV_NAME = os.getenv("FLASK_ENV") or os.getenv("NODE_ENV") or "development"
    DEBUG = ENV_NAME == "development"

    CLIENT_ORIGIN = os.getenv("CLIENT_ORIGIN") or "http://localhost:5173"
    SECRET_KEY = os.getenv("FLASK_SECRET_KEY") or os.getenv("JWT_SECRET") or secrets.token_hex(32)

    SQLALCHEMY_DATABASE_URI = _normalize_db_url(os.getenv("DATABASE_URL", ""))
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_recycle": 280,
    }

    # Session & 15-minute inactivity auto-logout
    SESSION_IDLE_TIMEOUT_SECONDS = int(os.getenv("SESSION_IDLE_TIMEOUT_SECONDS") or 900)
    PERMANENT_SESSION_LIFETIME = timedelta(seconds=SESSION_IDLE_TIMEOUT_SECONDS)
    SESSION_COOKIE_NAME = "apm_flask_session"
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = ENV_NAME == "production"

    WTF_CSRF_HEADERS = ["X-CSRFToken", "X-CSRF-Token"]
    WTF_CSRF_TIME_LIMIT = 3600

    # Uploads
    MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB") or 10)
    MAX_CONTENT_LENGTH = MAX_UPLOAD_MB * 1024 * 1024
    UPLOAD_DIR = _resolve_upload_dir()

    # OTP & Rate Limiting
    OTP_FRESHNESS_SECONDS = int(os.getenv("OTP_FRESHNESS_SECONDS") or 120)
    OTP_CHALLENGE_TTL_SECONDS = int(os.getenv("OTP_CHALLENGE_TTL_SECONDS") or 300)
    OTP_RATE_LIMIT_MAX_ATTEMPTS = int(os.getenv("OTP_RATE_LIMIT_MAX_ATTEMPTS") or 5)
    OTP_RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("OTP_RATE_LIMIT_WINDOW_SECONDS") or 300)
    LOGIN_RATE_LIMIT_MAX_ATTEMPTS = int(os.getenv("LOGIN_RATE_LIMIT_MAX_ATTEMPTS") or 10)
    LOGIN_RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("LOGIN_RATE_LIMIT_WINDOW_SECONDS") or 300)
    PASSWORD_RESET_TTL_MINUTES = int(os.getenv("PASSWORD_RESET_TTL_MINUTES") or 15)

    # Firebase Admin
    FIREBASE_SERVICE_ACCOUNT_PATH = _resolve_firebase_sa_path()
    FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID") or ""

    # SMTP Email
    SMTP_HOST = os.getenv("SMTP_HOST") or ""
    SMTP_PORT = int(os.getenv("SMTP_PORT") or 587)
    SMTP_SECURE = (os.getenv("SMTP_SECURE") or "false").lower() == "true"
    SMTP_USER = os.getenv("SMTP_USER") or ""
    SMTP_PASS = os.getenv("SMTP_PASS") or ""
    SMTP_FROM = os.getenv("SMTP_FROM") or "no-reply@apm-system.local"
