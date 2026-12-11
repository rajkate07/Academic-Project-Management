import os
import re
from pathlib import Path
import bcrypt
from werkzeug.security import check_password_hash, generate_password_hash

E164_REGEX = re.compile(r"^\+[1-9]\d{6,14}$")
EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")

ALLOWED_EXTENSIONS = {
    "pdf",
    "doc",
    "docx",
    "ppt",
    "pptx",
    "zip",
    "py",
    "java",
    "txt",
    "jpg",
    "jpeg",
    "png",
}

DISALLOWED_EXECUTABLE_HEADERS = [
    b"MZ",
    b"\x7fELF",
    b"\xfe\xed\xfa",
    b"\xcf\xfa\xed\xfe",
]


class AppError(Exception):
    def __init__(self, message: str, status_code: int = 400, extra: dict | None = None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.extra = extra or {}


def hash_password(plain_password: str) -> str:
    return generate_password_hash(plain_password)


def verify_password(plain_password: str, stored_hash: str) -> bool:
    if not plain_password or not stored_hash:
        return False
    # Support legacy bcryptjs hashes ($2a$, $2b$, $2y$) created by Node.js backend
    if stored_hash.startswith(("$2a$", "$2b$", "$2y$")):
        try:
            return bcrypt.checkpw(plain_password.encode("utf-8"), stored_hash.encode("utf-8"))
        except Exception:
            return False
    try:
        return check_password_hash(stored_hash, plain_password)
    except Exception:
        return False


def needs_hash_upgrade(stored_hash: str) -> bool:
    return bool(stored_hash and stored_hash.startswith(("$2a$", "$2b$", "$2y$")))


def normalize_mobile_number(raw_number: str) -> str:
    if not raw_number or not isinstance(raw_number, str):
        raise AppError("Mobile number is required.", 400)
    cleaned = re.sub(r"[\s\-().]", "", raw_number.strip())
    if cleaned.startswith("00"):
        cleaned = f"+{cleaned[2:]}"
    if not E164_REGEX.match(cleaned):
        raise AppError(
            "Mobile number must be in international E.164 format with country code (e.g. +919876543210).",
            400,
        )
    return cleaned


def validate_email_address(raw_email: str) -> str:
    if not raw_email or not isinstance(raw_email, str):
        raise AppError("Email address is required.", 400)
    trimmed = raw_email.strip()
    if not EMAIL_REGEX.match(trimmed):
        raise AppError("Invalid email address.", 400)
    return trimmed.lower()


def validate_file_buffer(original_name: str, data: bytes, max_bytes: int):
    safe_original = os.path.basename((original_name or "").strip())
    if not safe_original or "." not in safe_original:
        raise AppError("File must have a valid extension.", 400)

    ext = safe_original.rsplit(".", 1)[-1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        allowed_str = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise AppError(f"Unsupported file type '.{ext}'. Allowed: {allowed_str}.", 400)

    if not data:
        raise AppError("Uploaded file is empty.", 400)
    if len(data) > max_bytes:
        max_mb = max(1, max_bytes // (1024 * 1024))
        raise AppError(f"File exceeds maximum allowed size of {max_mb} MB.", 413)

    header = data[:4096]
    for magic in DISALLOWED_EXECUTABLE_HEADERS:
        if header.startswith(magic):
            raise AppError("Executable files are not permitted.", 400)

    if ext == "pdf" and not header.startswith(b"%PDF-"):
        raise AppError("File content does not match a valid PDF document.", 400)
    if ext == "png" and not header.startswith(b"\x89PNG\r\n\x1a\n"):
        raise AppError("File content does not match a valid PNG image.", 400)
    if ext in ("jpg", "jpeg") and not header.startswith(b"\xff\xd8\xff"):
        raise AppError("File content does not match a valid JPEG image.", 400)
    if ext in ("docx", "pptx", "zip") and not header.startswith((b"PK\x03\x04", b"PK\x05\x06")):
        raise AppError(f"File content does not match a valid .{ext} archive/document.", 400)
    if ext in ("doc", "ppt") and not (
        header.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") or header.startswith(b"{\\rtf")
    ):
        raise AppError(f"File content does not match a valid .{ext} document.", 400)
    if ext in ("txt", "py", "java") and b"\x00" in header:
        raise AppError(f"Binary content is not allowed in .{ext} files.", 400)

    return {
        "original_filename": safe_original,
        "ext": ext,
        "file_size": len(data),
    }


def resolve_safe_upload_path(upload_dir: Path | str, stored_filename: str) -> Path:
    base = Path(upload_dir).resolve()
    safe_name = os.path.basename(str(stored_filename or ""))
    target = (base / safe_name).resolve()
    if target != base and base not in target.parents:
        raise AppError("Unsafe file path detected.", 400)
    return target
