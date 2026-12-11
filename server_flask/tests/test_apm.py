import hashlib
import io
import time
import pytest
import bcrypt
from werkzeug.security import check_password_hash

from app import create_app
from app.extensions import db
from app.models import (
    AuditLog,
    Feedback,
    PasswordResetToken,
    ProgressUpdate,
    Project,
    ProjectMember,
    ProjectStage,
    StageSubmission,
    StageSubmissionFile,
    StudentStageProgress,
    Task,
    UpdateChallenge,
    UploadedFile,
    User,
)
from app.services.firebase_service import set_token_verifier_for_testing
from app.utils.rate_limit import rate_limiter


@pytest.fixture()
def app_ctx(tmp_path):
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{tmp_path / 'test_apm.db'}",
        "WTF_CSRF_ENABLED": True,
        "UPLOAD_DIR": str(upload_dir),
        "MAX_UPLOAD_MB": 1,
        "MAX_CONTENT_LENGTH": 1024 * 1024,
        "OTP_FRESHNESS_SECONDS": 120,
        "OTP_CHALLENGE_TTL_SECONDS": 300,
        "SESSION_IDLE_TIMEOUT_SECONDS": 900,
        "SMTP_HOST": "",
        "SMTP_USER": "",
        "SECRET_KEY": "test-secret-key-for-pytest-suite",
    })
    with app.app_context():
        db.create_all()
        rate_limiter.clear_all()
    yield app
    with app.app_context():
        db.session.remove()
    set_token_verifier_for_testing(None)


def get_csrf_headers(client):
    res = client.get("/api/auth/csrf-token")
    token = res.get_json()["csrf_token"]
    return {"X-CSRFToken": token}


def login_as(client, identifier, password):
    headers = get_csrf_headers(client)
    return client.post(
        "/api/auth/login",
        json={"identifier": identifier, "password": password},
        headers=headers,
    )


def seed_users(app):
    with app.app_context():
        # Admin with bcryptjs hash to also verify legacy Node password compatibility
        admin_bcrypt = bcrypt.hashpw(b"Admin@1234", bcrypt.gensalt()).decode("utf-8")
        admin = User(
            full_name="System Admin",
            email="admin@college.edu",
            mobile_number="+919000000001",
            password_hash=admin_bcrypt,
            role="admin",
            account_status="approved",
            phone_verified=True,
            is_active=True,
        )
        teacher = User(
            full_name="Dr. Poonam Sawant",
            department="MCA",
            email="teacher@college.edu",
            mobile_number="+919000000002",
            password_hash=bcrypt.hashpw(b"Teacher@123", bcrypt.gensalt()).decode("utf-8"),
            role="teacher",
            account_status="approved",
            phone_verified=True,
            is_active=True,
        )
        pending_teacher = User(
            full_name="Prof. Pending",
            department="MCA",
            email="pending@college.edu",
            mobile_number="+919000000003",
            password_hash=bcrypt.hashpw(b"Pending@123", bcrypt.gensalt()).decode("utf-8"),
            role="teacher",
            account_status="pending_approval",
            phone_verified=True,
            is_active=True,
        )
        student1 = User(
            full_name="Student One",
            roll_number="26101",
            department="MCA",
            email="s1@college.edu",
            mobile_number="+919876543210",
            password_hash=bcrypt.hashpw(b"Student@123", bcrypt.gensalt()).decode("utf-8"),
            role="student",
            account_status="approved",
            must_change_password=False,
            phone_verified=True,
            firebase_uid="fb-uid-s1",
            is_active=True,
        )
        student2 = User(
            full_name="Student Two",
            roll_number="26102",
            department="MCA",
            email="s2@college.edu",
            mobile_number="+919876543211",
            password_hash=bcrypt.hashpw(b"Student@123", bcrypt.gensalt()).decode("utf-8"),
            role="student",
            account_status="approved",
            must_change_password=False,
            phone_verified=True,
            firebase_uid="fb-uid-s2",
            is_active=True,
        )
        db.session.add_all([admin, teacher, pending_teacher, student1, student2])
        db.session.commit()
        return {
            "admin_id": admin.id,
            "teacher_id": teacher.id,
            "teacher_email": teacher.email,
            "s1_id": student1.id,
            "s2_id": student2.id,
        }


def test_csrf_and_auth_and_bcrypt_upgrade(app_ctx):
    seed_users(app_ctx)
    client = app_ctx.test_client()

    # Missing CSRF rejected with 400
    r_no_csrf = client.post("/api/auth/login", json={"identifier": "admin@college.edu", "password": "Admin@1234"})
    assert r_no_csrf.status_code == 400
    assert "csrf" in r_no_csrf.get_json()["error"].lower()

    # Valid CSRF + legacy bcrypt password logs in and upgrades hash to Werkzeug format
    r_login = login_as(client, "admin@college.edu", "Admin@1234")
    assert r_login.status_code == 200
    assert r_login.get_json()["user"]["role"] == "admin"

    with app_ctx.app_context():
        upgraded_admin = User.query.filter_by(email="admin@college.edu").first()
        assert not upgraded_admin.password_hash.startswith("$2")
        assert check_password_hash(upgraded_admin.password_hash, "Admin@1234")

    # Cache-Control no-store header present for back-button safety
    assert "no-store" in r_login.headers.get("Cache-Control", "")


def test_inactivity_auto_logout_15_minutes(app_ctx):
    seed_users(app_ctx)
    client = app_ctx.test_client()
    r = login_as(client, "teacher@college.edu", "Teacher@123")
    assert r.status_code == 200

    # Simulate 15+ minutes idle
    with client.session_transaction() as sess:
        sess["last_activity"] = time.time() - 905

    me_res = client.get("/api/auth/me")
    assert me_res.status_code == 401
    assert me_res.get_json().get("session_expired") is True


def test_faculty_registration_and_admin_approval(app_ctx):
    seed_users(app_ctx)
    client = app_ctx.test_client()
    headers = get_csrf_headers(client)

    # Register new faculty -> pending_approval
    reg = client.post(
        "/api/auth/register-faculty",
        json={
            "full_name": "Dr. New Faculty",
            "email": "newfac@college.edu",
            "mobile_number": "+919111222333",
            "department": "Computer Science",
            "password": "Pass@1234",
            "confirm_password": "Pass@1234",
        },
        headers=headers,
    )
    assert reg.status_code == 201

    # Pending faculty blocked from logging in
    r_pending = login_as(client, "newfac@college.edu", "Pass@1234")
    assert r_pending.status_code == 403
    assert r_pending.get_json()["account_status"] == "pending_approval"

    # Admin approves faculty
    assert login_as(client, "admin@college.edu", "Admin@1234").status_code == 200
    with app_ctx.app_context():
        fac_id = User.query.filter_by(email="newfac@college.edu").first().id
    app_res = client.patch(
        f"/api/admin/faculty/{fac_id}/status",
        json={"status": "approved"},
        headers=get_csrf_headers(client),
    )
    assert app_res.status_code == 200

    # Student cannot access admin endpoint
    assert login_as(client, "s1@college.edu", "Student@123").status_code == 200
    forbidden = client.get("/api/admin/faculty")
    assert forbidden.status_code == 403


def test_password_reset_and_session_invalidation(app_ctx):
    ids = seed_users(app_ctx)
    client1 = app_ctx.test_client()
    client2 = app_ctx.test_client()

    # Teacher logged in on browser session client1
    assert login_as(client1, "teacher@college.edu", "Teacher@123").status_code == 200

    # Request reset on client2 (non-existent email still gives generic ok)
    h2 = get_csrf_headers(client2)
    r_unknown = client2.post("/api/auth/forgot-password", json={"email": "nobody@college.edu"}, headers=h2)
    assert r_unknown.status_code == 200

    r_forgot = client2.post("/api/auth/forgot-password", json={"email": ids["teacher_email"]}, headers=h2)
    assert r_forgot.status_code == 200
    reset_link = r_forgot.get_json()["dev_notice"]["reset_link"]
    raw_token = reset_link.split("token=")[-1]

    # Use token to reset password
    r_reset = client2.post(
        "/api/auth/reset-password",
        json={"token": raw_token, "new_password": "NewPass@999", "confirm_password": "NewPass@999"},
        headers=get_csrf_headers(client2),
    )
    assert r_reset.status_code == 200

    # Reusing same token rejected
    r_reuse = client2.post(
        "/api/auth/reset-password",
        json={"token": raw_token, "new_password": "Other@999", "confirm_password": "Other@999"},
        headers=get_csrf_headers(client2),
    )
    assert r_reuse.status_code == 400

    # Old active session (client1) must now be invalidated!
    assert client1.get("/api/auth/me").status_code == 401

    # Can log in with new password
    assert login_as(client2, "teacher@college.edu", "NewPass@999").status_code == 200


def test_student_temp_password_and_first_login_otp(app_ctx):
    seed_users(app_ctx)
    teacher_client = app_ctx.test_client()
    student_client = app_ctx.test_client()

    assert login_as(teacher_client, "teacher@college.edu", "Teacher@123").status_code == 200
    res_create = teacher_client.post(
        "/api/teacher/students",
        json={
            "full_name": "Fresh Student",
            "roll_number": "26999",
            "email": "fresh@college.edu",
            "mobile_number": "+919888777666",
            "department": "MCA",
        },
        headers=get_csrf_headers(teacher_client),
    )
    assert res_create.status_code == 201
    temp_pw = res_create.get_json()["temporary_password"]

    # Student logs in -> blocked from student dashboard until password changed + phone verified
    assert login_as(student_client, "fresh@college.edu", temp_pw).status_code == 200
    dash_blocked = student_client.get("/api/student/dashboard")
    assert dash_blocked.status_code == 403
    assert dash_blocked.get_json().get("require_password_change") is True

    # Mandatory change password
    chg = student_client.post(
        "/api/auth/mandatory-change-password",
        json={
            "current_password": temp_pw,
            "new_password": "MySecret@2026",
            "confirm_password": "MySecret@2026",
        },
        headers=get_csrf_headers(student_client),
    )
    assert chg.status_code == 200

    # Now blocked by phone verification
    dash_phone = student_client.get("/api/student/dashboard")
    assert dash_phone.status_code == 403
    assert dash_phone.get_json().get("requires_phone_verification") is True

    # Wrong mobile rejected
    set_token_verifier_for_testing(
        lambda tok: {"uid": "fb-fresh", "phone_number": "+919000000099", "auth_time": time.time()}
    )
    r_wrong = student_client.post(
        "/api/auth/verify-first-phone",
        json={"idToken": "tok-wrong"},
        headers=get_csrf_headers(student_client),
    )
    assert r_wrong.status_code == 403

    # Correct mobile succeeds and unlocks dashboard
    set_token_verifier_for_testing(
        lambda tok: {"uid": "fb-fresh", "phone_number": "+919888777666", "auth_time": time.time()}
    )
    r_ok = student_client.post(
        "/api/auth/verify-first-phone",
        json={"idToken": "tok-ok"},
        headers=get_csrf_headers(student_client),
    )
    assert r_ok.status_code == 200
    assert student_client.get("/api/student/dashboard").status_code == 200


def test_group_projects_stages_otp_uploads_and_review(app_ctx):
    ids = seed_users(app_ctx)
    t_client = app_ctx.test_client()
    s1_client = app_ctx.test_client()
    s2_client = app_ctx.test_client()

    assert login_as(t_client, "teacher@college.edu", "Teacher@123").status_code == 200
    p_res = t_client.post(
        "/api/projects/",
        json={
            "title": "Smart Campus AI",
            "description": "Group MCA project",
            "deadline": "2026-12-31",
            "student_ids": [ids["s1_id"]],
        },
        headers=get_csrf_headers(t_client),
    )
    assert p_res.status_code == 201
    proj_id = p_res.get_json()["project"]["id"]

    # 9 default stages automatically created
    st_res = t_client.get(f"/api/stages/project/{proj_id}")
    assert st_res.status_code == 200
    stages = st_res.get_json()["stages"]
    assert len(stages) == 9
    first_stage_id = stages[0]["id"]

    # Assigned s1 can access; unassigned s2 gets 403
    assert login_as(s1_client, "s1@college.edu", "Student@123").status_code == 200
    assert login_as(s2_client, "s2@college.edu", "Student@123").status_code == 200
    assert s1_client.get(f"/api/student/projects/{proj_id}").status_code == 200
    assert s2_client.get(f"/api/student/projects/{proj_id}").status_code == 403

    # s1 requests OTP challenge & tests bad executable upload rejection
    ch_res = s1_client.post(
        f"/api/student/projects/{proj_id}/otp-challenge",
        headers=get_csrf_headers(s1_client),
    )
    nonce = ch_res.get_json()["challenge_nonce"]

    set_token_verifier_for_testing(
        lambda tok: {"uid": "fb-uid-s1", "phone_number": "+919876543210", "auth_time": time.time()}
    )

    # Spoofed PDF rejected
    bad_upload = s1_client.post(
        f"/api/stages/student/project/{proj_id}/submit",
        data={
            "project_stage_id": str(first_stage_id),
            "status": "Submitted for Review",
            "remarks": "Spoofed file test",
            "challenge_nonce": nonce,
            "idToken": "valid-tok",
            "file": (io.BytesIO(b"MZfakeexe"), "report.pdf"),
        },
        content_type="multipart/form-data",
        headers=get_csrf_headers(s1_client),
    )
    assert bad_upload.status_code == 400

    # Valid PDF upload with fresh OTP succeeds (and challenge was not consumed by invalid file earlier!)
    good_upload = s1_client.post(
        f"/api/stages/student/project/{proj_id}/submit",
        data={
            "project_stage_id": str(first_stage_id),
            "status": "Submitted for Review",
            "remarks": "Selected project topic",
            "challenge_nonce": nonce,
            "idToken": "valid-tok",
            "file": (io.BytesIO(b"%PDF-1.4\n%Valid"), "synopsis.pdf"),
        },
        content_type="multipart/form-data",
        headers=get_csrf_headers(s1_client),
    )
    assert good_upload.status_code == 201
    sub_id = good_upload.get_json()["submission"]["id"]

    # Replay same challenge rejected
    replay = s1_client.post(
        f"/api/stages/student/project/{proj_id}/submit",
        data={
            "project_stage_id": str(first_stage_id),
            "status": "Submitted for Review",
            "remarks": "Replay attempt",
            "challenge_nonce": nonce,
            "idToken": "valid-tok",
        },
        content_type="multipart/form-data",
        headers=get_csrf_headers(s1_client),
    )
    assert replay.status_code == 400

    # Faculty approves submission -> auto-calculates progress (1/9 = 11%) & creates ProgressUpdate
    rev_res = t_client.post(
        f"/api/stages/submissions/{sub_id}/review",
        json={"decision": "Approved", "faculty_feedback": "Looks solid!"},
        headers=get_csrf_headers(t_client),
    )
    assert rev_res.status_code == 200
    proj_after = t_client.get(f"/api/projects/{proj_id}").get_json()["project"]
    assert proj_after["overall_progress"] == 11

    # Authorized download works for s1 & teacher, forbidden for s2
    st_list = t_client.get(f"/api/stages/project/{proj_id}").get_json()["submissions"]
    file_id = st_list[0]["file_id"]
    assert t_client.get(f"/api/stages/files/{file_id}/download").status_code == 200
    assert s1_client.get(f"/api/stages/files/{file_id}/download").status_code == 200
    assert s2_client.get(f"/api/stages/files/{file_id}/download").status_code == 403


def test_stage_lifecycle_resubmission_and_otp_edge_cases(app_ctx):
    ids = seed_users(app_ctx)
    t_client = app_ctx.test_client()
    s1_client = app_ctx.test_client()

    assert login_as(t_client, "teacher@college.edu", "Teacher@123").status_code == 200
    assert login_as(s1_client, "s1@college.edu", "Student@123").status_code == 200

    p_res = t_client.post(
        "/api/projects/",
        json={
            "title": "Stage Edge Test",
            "description": "Custom stage & OTP edge validation",
            "deadline": "2026-12-31",
            "student_ids": [ids["s1_id"]],
            "use_default_stages": False,
        },
        headers=get_csrf_headers(t_client),
    )
    proj_id = p_res.get_json()["project"]["id"]

    # Add two custom stages, reorder, edit, delete unused
    st1 = t_client.post(
        f"/api/stages/project/{proj_id}",
        json={"stage_name": "Literature Review", "description": "Initial survey"},
        headers=get_csrf_headers(t_client),
    ).get_json()["stage"]
    st2 = t_client.post(
        f"/api/stages/project/{proj_id}",
        json={"stage_name": "Architecture", "description": "System diagram"},
        headers=get_csrf_headers(t_client),
    ).get_json()["stage"]

    assert t_client.put(
        f"/api/stages/project/{proj_id}/reorder",
        json={"stage_ids": [st2["id"], st1["id"]]},
        headers=get_csrf_headers(t_client),
    ).status_code == 200

    # Stale OTP (>120s) must be rejected
    nonce_stale = s1_client.post(
        f"/api/student/projects/{proj_id}/otp-challenge",
        headers=get_csrf_headers(s1_client),
    ).get_json()["challenge_nonce"]
    set_token_verifier_for_testing(
        lambda tok: {"uid": "fb-uid-s1", "phone_number": "+919876543210", "auth_time": time.time() - 500}
    )
    r_stale = s1_client.post(
        f"/api/stages/student/project/{proj_id}/submit",
        data={
            "project_stage_id": str(st1["id"]),
            "status": "Submitted for Review",
            "remarks": "Stale OTP check",
            "challenge_nonce": nonce_stale,
            "idToken": "stale-tok",
        },
        content_type="multipart/form-data",
        headers=get_csrf_headers(s1_client),
    )
    assert r_stale.status_code == 400

    # Fresh OTP succeeds for v1 -> Faculty requests changes -> student submits v2
    nonce1 = s1_client.post(
        f"/api/student/projects/{proj_id}/otp-challenge",
        headers=get_csrf_headers(s1_client),
    ).get_json()["challenge_nonce"]
    set_token_verifier_for_testing(
        lambda tok: {"uid": "fb-uid-s1", "phone_number": "+919876543210", "auth_time": time.time()}
    )
    sub1 = s1_client.post(
        f"/api/stages/student/project/{proj_id}/submit",
        data={
            "project_stage_id": str(st1["id"]),
            "status": "Submitted for Review",
            "remarks": "Version 1 submission",
            "challenge_nonce": nonce1,
            "idToken": "tok-1",
        },
        content_type="multipart/form-data",
        headers=get_csrf_headers(s1_client),
    )
    assert sub1.status_code == 201
    sub1_id = sub1.get_json()["submission"]["id"]

    # Stage with submission cannot be deleted (409)
    assert t_client.delete(
        f"/api/stages/{st1['id']}", headers=get_csrf_headers(t_client)
    ).status_code == 409
    # Unused stage CAN be deleted (200)
    assert t_client.delete(
        f"/api/stages/{st2['id']}", headers=get_csrf_headers(t_client)
    ).status_code == 200

    # Request Changes requires feedback
    assert t_client.post(
        f"/api/stages/submissions/{sub1_id}/review",
        json={"decision": "Changes Requested", "faculty_feedback": ""},
        headers=get_csrf_headers(t_client),
    ).status_code == 400
    assert t_client.post(
        f"/api/stages/submissions/{sub1_id}/review",
        json={"decision": "Changes Requested", "faculty_feedback": "Please add references."},
        headers=get_csrf_headers(t_client),
    ).status_code == 200

    # Student submits v2; history preserves both v1 and v2
    nonce2 = s1_client.post(
        f"/api/student/projects/{proj_id}/otp-challenge",
        headers=get_csrf_headers(s1_client),
    ).get_json()["challenge_nonce"]
    sub2 = s1_client.post(
        f"/api/stages/student/project/{proj_id}/submit",
        data={
            "project_stage_id": str(st1["id"]),
            "status": "Submitted for Review",
            "remarks": "Version 2 with references",
            "challenge_nonce": nonce2,
            "idToken": "tok-2",
        },
        content_type="multipart/form-data",
        headers=get_csrf_headers(s1_client),
    )
    assert sub2.status_code == 201
    assert sub2.get_json()["submission"]["submission_version"] == 2

    st_data = s1_client.get(f"/api/stages/student/project/{proj_id}").get_json()
    assert len(st_data["stages"][0]["submissions"]) == 2


def test_teacher_reset_student_pw_and_file_upload_and_member_revoke(app_ctx):
    ids = seed_users(app_ctx)
    t_client = app_ctx.test_client()
    s1_client = app_ctx.test_client()

    assert login_as(t_client, "teacher@college.edu", "Teacher@123").status_code == 200
    assert login_as(s1_client, "s1@college.edu", "Student@123").status_code == 200

    p_res = t_client.post(
        "/api/projects/",
        json={
            "title": "Upload & Reset Test",
            "description": "Verify general uploads, member revocation, and teacher reset",
            "deadline": "2026-12-31",
            "student_ids": [ids["s1_id"]],
        },
        headers=get_csrf_headers(t_client),
    )
    proj_id = p_res.get_json()["project"]["id"]

    # Oversized file (>1 MB test limit) rejected with 413
    big_upload = s1_client.post(
        f"/api/projects/{proj_id}/upload",
        data={"file": (io.BytesIO(b"%PDF-1.4\n" + b"0" * (1100 * 1024)), "huge.pdf")},
        content_type="multipart/form-data",
        headers=get_csrf_headers(s1_client),
    )
    assert big_upload.status_code == 413

    # Valid general upload succeeds and downloads
    ok_upload = s1_client.post(
        f"/api/projects/{proj_id}/upload",
        data={"file": (io.BytesIO(b"%PDF-1.4\nhello"), "report.pdf")},
        content_type="multipart/form-data",
        headers=get_csrf_headers(s1_client),
    )
    assert ok_upload.status_code == 201
    fid = ok_upload.get_json()["file"]["id"]
    assert s1_client.get(f"/api/uploads/{fid}/download").status_code == 200
    assert t_client.get(f"/api/uploads/{fid}/download").status_code == 200

    # Teacher resets s1 password -> old s1 session invalidated and must_change_password=True
    rst = t_client.post(
        f"/api/teacher/students/{ids['s1_id']}/reset-password",
        headers=get_csrf_headers(t_client),
    )
    assert rst.status_code == 200
    assert s1_client.get("/api/auth/me").status_code == 401

    # Teacher revokes all members and deletes project
    rev = t_client.delete(f"/api/projects/{proj_id}/members", headers=get_csrf_headers(t_client))
    assert rev.status_code == 200
    assert rev.get_json()["removed_count"] == 1
    assert t_client.delete(f"/api/projects/{proj_id}", headers=get_csrf_headers(t_client)).status_code == 200

