import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool, query } from "../src/config/db.js";
import { config } from "../src/config/env.js";
import { rateLimiter } from "../src/middleware/rateLimit.js";
import { setTokenVerifierForTesting } from "../src/services/firebaseService.js";

let app;
let tempUploadDir;
let originalUploadDir;
const createdEmails = [];

async function seedAccounts() {
  const runId = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
  const teacherHash = await bcrypt.hash("TeacherPass123", 4);
  const studentHash = await bcrypt.hash("StudentPass123", 4);

  const teacherEmail = `teacher_${runId}@college.edu`;
  const studentEmail = `aarav_${runId}@college.edu`;
  const unverifiedEmail = `priya_${runId}@college.edu`;
  const otherEmail = `rohan_${runId}@college.edu`;

  createdEmails.push(teacherEmail, studentEmail, unverifiedEmail, otherEmail);

  const tRes = await query(
    `INSERT INTO users (full_name, email, mobile_number, password_hash, role, account_status, phone_verified, is_active)
     VALUES ('Dr. Meera Nair', $1, $2, $3, 'teacher', 'approved', TRUE, TRUE)
     RETURNING *`,
    [teacherEmail, `+919800${runId}1`, teacherHash]
  );

  const sRes = await query(
    `INSERT INTO users (full_name, roll_number, email, mobile_number, password_hash, firebase_uid, role, account_status, must_change_password, phone_verified, is_active)
     VALUES ('Aarav Sharma', $1, $2, $3, $4, $5, 'student', 'approved', FALSE, TRUE, TRUE)
     RETURNING *`,
    [`MCA_${runId}_1`, studentEmail, `+919876${runId}2`, studentHash, `fb-aarav-${runId}`]
  );

  const uRes = await query(
    `INSERT INTO users (full_name, roll_number, email, mobile_number, password_hash, role, account_status, must_change_password, phone_verified, is_active)
     VALUES ('Priya Verma', $1, $2, $3, $4, 'student', 'approved', FALSE, FALSE, TRUE)
     RETURNING *`,
    [`MCA_${runId}_2`, unverifiedEmail, `+919876${runId}3`, studentHash]
  );

  const oRes = await query(
    `INSERT INTO users (full_name, roll_number, email, mobile_number, password_hash, firebase_uid, role, account_status, must_change_password, phone_verified, is_active)
     VALUES ('Rohan Das', $1, $2, $3, $4, $5, 'student', 'approved', FALSE, TRUE, TRUE)
     RETURNING *`,
    [`MCA_${runId}_3`, otherEmail, `+919876${runId}4`, studentHash, `fb-rohan-${runId}`]
  );

  return {
    runId,
    teacher: tRes.rows[0],
    student: sRes.rows[0],
    unverifiedStudent: uRes.rows[0],
    otherStudent: oRes.rows[0],
  };
}

async function loginAgent(identifier, password) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ identifier, password });
  return { agent, res };
}

describe("APM Express + MySQL Core API", () => {
  before(() => {
    originalUploadDir = config.uploadDir;
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "apm-node-uploads-"));
    config.uploadDir = tempUploadDir;
    app = createApp();
  });

  afterEach(async () => {
    setTokenVerifierForTesting(null);
    rateLimiter.clearAll();
    while (createdEmails.length > 0) {
      const email = createdEmails.pop();
      await query("DELETE FROM users WHERE LOWER(email) = $1", [email.toLowerCase()]);
    }
  });

  after(async () => {
    config.uploadDir = originalUploadDir;
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
    await getPool().end();
  });

  it("allows teacher login with valid credentials and rejects invalid login", async () => {
    const { teacher } = await seedAccounts();
    const ok = await loginAgent(teacher.email, "TeacherPass123");
    assert.equal(ok.res.status, 200);
    assert.equal(ok.res.body.user.role, "teacher");

    const bad = await loginAgent(teacher.email, "WrongPass");
    assert.equal(bad.res.status, 401);
  });

  it("blocks students from teacher-only endpoints", async () => {
    const { student } = await seedAccounts();
    const { agent } = await loginAgent(student.email, "StudentPass123");
    const r1 = await agent.get("/api/teacher/dashboard");
    const r2 = await agent.post("/api/projects").send({ title: "Hack", description: "X", deadline: "2026-12-31" });
    assert.equal(r1.status, 403);
    assert.equal(r2.status, 403);
  });

  it("allows teacher to register student and rejects duplicate mobile number", async () => {
    const { runId, teacher, student } = await seedAccounts();
    const { agent } = await loginAgent(teacher.email, "TeacherPass123");

    const kiranEmail = `kiran_${runId}@college.edu`;
    createdEmails.push(kiranEmail);

    const created = await agent.post("/api/teacher/students").send({
      full_name: "Kiran Patel",
      roll_number: `mca_${runId}_10`,
      email: `Kiran_${runId}@College.edu`,
      mobile_number: `+91 9811${runId}9`,
      temporary_password: "TempPassword123",
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.student.mobile_number, `+919811${runId}9`);
    assert.equal(Boolean(created.body.student.phone_verified), false);

    const dup = await agent.post("/api/teacher/students").send({
      full_name: "Dup Mobile",
      roll_number: `MCA_${runId}_99`,
      email: `unique_${runId}@college.edu`,
      mobile_number: student.mobile_number,
      temporary_password: "TempPassword123",
    });
    assert.equal(dup.status, 409);
  });

  it("creates unique Project IDs, assigns students, and enforces Project ID + assignment access", async () => {
    const { teacher, student, otherStudent } = await seedAccounts();
    const { agent: teacherAgent } = await loginAgent(teacher.email, "TeacherPass123");

    const p1 = await teacherAgent.post("/api/projects").send({
      title: "Smart Campus Tracker",
      description: "Tracks milestones.",
      deadline: "2026-12-30",
    });
    const p2 = await teacherAgent.post("/api/projects").send({
      title: "Library Automation",
      description: "Manages books.",
      deadline: "2026-12-30",
    });
    assert.equal(p1.status, 201);
    assert.equal(p2.status, 201);
    assert.notEqual(p1.body.project.project_code, p2.body.project.project_code);

    const assign = await teacherAgent
      .put(`/api/projects/${p1.body.project.id}/assign`)
      .send({ student_ids: [student.id] });
    assert.equal(assign.status, 200);

    // Assigned student succeeds
    const { agent: studentAgent } = await loginAgent(student.email, "StudentPass123");
    const accessOk = await studentAgent
      .post("/api/student/access-project")
      .send({ project_code: p1.body.project.project_code });
    assert.equal(accessOk.status, 200);

    // Unassigned student is rejected even with valid Project ID
    const { agent: otherAgent } = await loginAgent(otherStudent.email, "StudentPass123");
    const accessDenied = await otherAgent
      .post("/api/student/access-project")
      .send({ project_code: p1.body.project.project_code });
    assert.equal(accessDenied.status, 403);
  });

  it("verifies first-login phone OTP and rejects mismatched phone numbers", async () => {
    const { runId, unverifiedStudent } = await seedAccounts();
    const { agent } = await loginAgent(unverifiedStudent.email, "StudentPass123");

    // Blocked from student dashboard before phone verification
    const blocked = await agent.get("/api/student/dashboard");
    assert.equal(blocked.status, 403);

    // Mismatched phone rejected
    setTokenVerifierForTesting(async () => ({
      uid: `fb-wrong-${runId}`,
      phone_number: "+919999999999",
      auth_time: Date.now() / 1000,
    }));
    const mismatch = await agent.post("/api/auth/verify-first-phone").send({ idToken: "tok-bad" });
    assert.equal(mismatch.status, 403);

    // Matching phone succeeds
    setTokenVerifierForTesting(async () => ({
      uid: `fb-priya-${runId}`,
      phone_number: unverifiedStudent.mobile_number,
      auth_time: Date.now() / 1000,
    }));
    const ok = await agent.post("/api/auth/verify-first-phone").send({ idToken: "tok-ok" });
    assert.equal(ok.status, 200);
    assert.equal(Boolean(ok.body.user.phone_verified), true);
  });

  it("enforces fresh OTP challenge, rejects stale/replayed proofs, and validates progress range", async () => {
    const { runId, teacher, student } = await seedAccounts();
    const { agent: teacherAgent } = await loginAgent(teacher.email, "TeacherPass123");
    const proj = await teacherAgent.post("/api/projects").send({
      title: "OTP Guarded Project",
      description: "Testing OTP rules.",
      deadline: "2026-12-30",
    });
    const projectId = proj.body.project.id;
    await teacherAgent.put(`/api/projects/${projectId}/assign`).send({ student_ids: [student.id] });

    const { agent: studentAgent } = await loginAgent(student.email, "StudentPass123");

    // Without OTP -> 400
    const noOtp = await studentAgent.post(`/api/student/projects/${projectId}/progress`).send({
      progress: 40,
      status: "In Progress",
      remarks: "Trying without OTP.",
    });
    assert.equal(noOtp.status, 400);

    // Issue challenge
    const chal = await studentAgent.post(`/api/student/projects/${projectId}/otp-challenge`).send({});
    assert.equal(chal.status, 200);
    const nonce = chal.body.challenge_nonce;

    // Stale auth_time -> 400
    setTokenVerifierForTesting(async () => ({
      uid: student.firebase_uid,
      phone_number: student.mobile_number,
      auth_time: Date.now() / 1000 - 600,
    }));
    const stale = await studentAgent.post(`/api/student/projects/${projectId}/progress`).send({
      progress: 40,
      status: "In Progress",
      remarks: "Testing stale OTP.",
      challenge_nonce: nonce,
      idToken: "stale-tok",
    });
    assert.equal(stale.status, 400);

    // Invalid progress value (>100) -> 400
    setTokenVerifierForTesting(async () => ({
      uid: student.firebase_uid,
      phone_number: student.mobile_number,
      auth_time: Date.now() / 1000 + 1,
    }));
    const badRange = await studentAgent.post(`/api/student/projects/${projectId}/progress`).send({
      progress: 120,
      status: "In Progress",
      remarks: "Invalid percentage.",
      challenge_nonce: nonce,
      idToken: "fresh-tok",
    });
    assert.equal(badRange.status, 400);

    // Valid update -> 201
    const ok = await studentAgent.post(`/api/student/projects/${projectId}/progress`).send({
      progress: 55,
      status: "In Progress",
      remarks: "Completed authentication and API layer.",
      challenge_nonce: nonce,
      idToken: "fresh-tok",
      request_id: `req-${runId}-100`,
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.progress_update.progress, 55);

    // Reused challenge replay -> 400
    const replay = await studentAgent.post(`/api/student/projects/${projectId}/progress`).send({
      progress: 80,
      status: "Submitted",
      remarks: "Replaying same nonce.",
      challenge_nonce: nonce,
      idToken: "fresh-tok",
      request_id: `req-${runId}-101`,
    });
    assert.equal(replay.status, 400);
  });

  it("handles secure file uploads/downloads and teacher feedback/approval", async () => {
    const { teacher, student, otherStudent } = await seedAccounts();
    const { agent: teacherAgent } = await loginAgent(teacher.email, "TeacherPass123");
    const proj = await teacherAgent.post("/api/projects").send({
      title: "Upload & Review Project",
      description: "Testing uploads and evaluation.",
      deadline: "2026-12-30",
    });
    const projectId = proj.body.project.id;
    await teacherAgent.put(`/api/projects/${projectId}/assign`).send({ student_ids: [student.id] });

    const { agent: studentAgent } = await loginAgent(student.email, "StudentPass123");
    const { agent: otherAgent } = await loginAgent(otherStudent.email, "StudentPass123");

    // Reject spoofed EXE disguised as PDF
    const spoofed = await studentAgent
      .post(`/api/projects/${projectId}/upload`)
      .attach("file", Buffer.from("MZ\x90\x00fake"), "fake.pdf");
    assert.equal(spoofed.status, 400);

    // Accept valid PDF
    const pdfBuf = Buffer.from("%PDF-1.4\n%Sample Academic Report\n%%EOF");
    const uploaded = await studentAgent
      .post(`/api/projects/${projectId}/upload`)
      .attach("file", pdfBuf, "report.pdf");
    assert.equal(uploaded.status, 201);
    const fileId = uploaded.body.file.id;

    // Unassigned student blocked from download
    const deniedDl = await otherAgent.get(`/api/uploads/${fileId}/download`);
    assert.equal(deniedDl.status, 403);

    // Owning teacher downloads file and submits approval feedback
    const teacherDl = await teacherAgent.get(`/api/uploads/${fileId}/download`);
    assert.equal(teacherDl.status, 200);

    const fb = await teacherAgent.post(`/api/projects/${projectId}/feedback`).send({
      student_id: student.id,
      decision: "Approved",
      comments: "Excellent implementation and documentation.",
    });
    assert.equal(fb.status, 201);

    // Student sees feedback & approved evaluation
    const studentView = await studentAgent.get(`/api/student/projects/${projectId}`);
    assert.equal(studentView.status, 200);
    assert.equal(studentView.body.project.evaluation_status, "Approved");
    assert.equal(studentView.body.feedback_items.length, 1);

    // Teacher reports uses real DB data
    const reports = await teacherAgent.get("/api/teacher/reports");
    assert.equal(reports.status, 200);
    assert.equal(reports.body.analytics.completed_projects, 1);
  });
});
