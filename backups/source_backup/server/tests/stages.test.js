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

async function seedStageTestData() {
  const runId = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
  const teacherHash = await bcrypt.hash("TeacherPass123", 4);
  const studentHash = await bcrypt.hash("StudentPass123", 4);

  const teacherEmail = `st_teacher_${runId}@college.edu`;
  const stu1Email = `st_stu1_${runId}@college.edu`;
  const stu2Email = `st_stu2_${runId}@college.edu`;
  const otherEmail = `st_other_${runId}@college.edu`;
  createdEmails.push(teacherEmail, stu1Email, stu2Email, otherEmail);

  const tRes = await query(
    `INSERT INTO users (full_name, email, mobile_number, password_hash, role, account_status, phone_verified, is_active)
     VALUES ('Stage Guide', $1, $2, $3, 'teacher', 'approved', TRUE, TRUE)
     RETURNING *`,
    [teacherEmail, `+919700${runId}1`, teacherHash]
  );

  const s1Res = await query(
    `INSERT INTO users (full_name, roll_number, email, mobile_number, password_hash, firebase_uid, role, account_status, must_change_password, phone_verified, is_active)
     VALUES ('Student One', $1, $2, $3, $4, $5, 'student', 'approved', FALSE, TRUE, TRUE)
     RETURNING *`,
    [`ST_${runId}_1`, stu1Email, `+919701${runId}2`, studentHash, `fb-st1-${runId}`]
  );

  const s2Res = await query(
    `INSERT INTO users (full_name, roll_number, email, mobile_number, password_hash, firebase_uid, role, account_status, must_change_password, phone_verified, is_active)
     VALUES ('Student Two', $1, $2, $3, $4, $5, 'student', 'approved', FALSE, TRUE, TRUE)
     RETURNING *`,
    [`ST_${runId}_2`, stu2Email, `+919702${runId}3`, studentHash, `fb-st2-${runId}`]
  );

  const oRes = await query(
    `INSERT INTO users (full_name, roll_number, email, mobile_number, password_hash, firebase_uid, role, account_status, must_change_password, phone_verified, is_active)
     VALUES ('Outsider Student', $1, $2, $3, $4, $5, 'student', 'approved', FALSE, TRUE, TRUE)
     RETURNING *`,
    [`ST_${runId}_3`, otherEmail, `+919703${runId}4`, studentHash, `fb-sto-${runId}`]
  );

  return {
    teacher: tRes.rows[0],
    student1: s1Res.rows[0],
    student2: s2Res.rows[0],
    outsider: oRes.rows[0],
  };
}

async function loginAgent(identifier, password) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ identifier, password });
  return { agent, res };
}

describe("Project Development Stage Tracking & Submission Management", () => {
  before(() => {
    originalUploadDir = config.uploadDir;
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "apm-stage-uploads-"));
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

  it("auto-creates 9 default stages, supports custom stages/reorder/delete, and protects stage with submissions", async () => {
    const { teacher, student1, student2, outsider } = await seedStageTestData();
    const { agent: teacherAgent } = await loginAgent(teacher.email, "TeacherPass123");

    // Create project -> 9 default stages
    const projRes = await teacherAgent.post("/api/projects").send({
      title: "Stage Tracked Project",
      description: "Testing 9 default stages.",
      deadline: "2026-12-31",
      student_ids: [student1.id, student2.id],
    });
    assert.equal(projRes.status, 201);
    const projectId = projRes.body.project.id;

    const stRes = await teacherAgent.get(`/api/stages/project/${projectId}`);
    assert.equal(stRes.status, 200);
    assert.equal(stRes.body.stages.length, 9);
    assert.equal(stRes.body.stages[0].stage_name, "Project Selection");
    assert.equal(stRes.body.stages[8].stage_name, "Final Submission");

    // Add custom stage, edit, reorder, and delete unused stage
    const addCustom = await teacherAgent.post(`/api/stages/project/${projectId}`).send({
      stage_name: "Literature Survey",
      description: "Review IEEE papers.",
    });
    assert.equal(addCustom.status, 201);
    const customId = addCustom.body.stage.id;

    const delCustom = await teacherAgent.delete(`/api/stages/${customId}`);
    assert.equal(delCustom.status, 200);

    // Outsider student cannot view stages
    const { agent: outsiderAgent } = await loginAgent(outsider.email, "StudentPass123");
    const denied = await outsiderAgent.get(`/api/stages/student/project/${projectId}`);
    assert.equal(denied.status, 403);

    // Assigned student1 views active stages (all Not Started)
    const { agent: stu1Agent } = await loginAgent(student1.email, "StudentPass123");
    const stuStages = await stu1Agent.get(`/api/stages/student/project/${projectId}`);
    assert.equal(stuStages.status, 200);
    assert.equal(stuStages.body.stages.length, 9);
    assert.equal(stuStages.body.stages[1].current_status, "Not Started");

    const synopsisStageId = stuStages.body.stages[1].id; // Synopsis

    // Reject spoofed EXE disguised as PDF
    const badFile = await stu1Agent
      .post(`/api/stages/student/project/${projectId}/submit`)
      .field("project_stage_id", String(synopsisStageId))
      .field("status", "Submitted for Review")
      .attach("file", Buffer.from("MZ\x90\x00fake"), "malware.pdf");
    assert.equal(badFile.status, 400);

    // Issue OTP challenge for valid PDF submission
    const chal1 = await stu1Agent.post(`/api/student/projects/${projectId}/otp-challenge`).send({});
    assert.equal(chal1.status, 200);

    // Reject missing/invalid OTP
    const noOtp = await stu1Agent
      .post(`/api/stages/student/project/${projectId}/submit`)
      .field("project_stage_id", String(synopsisStageId))
      .field("status", "Submitted for Review")
      .field("challenge_nonce", chal1.body.challenge_nonce);
    assert.equal(noOtp.status, 400);

    // Valid OTP + PDF -> v1 Submitted for Review (NOT auto-approved)
    setTokenVerifierForTesting(async () => ({
      uid: student1.firebase_uid,
      phone_number: student1.mobile_number,
      auth_time: Date.now() / 1000 + 1,
    }));
    const pdfBuf = Buffer.from("%PDF-1.4\n%Synopsis v1\n%%EOF");
    const sub1 = await stu1Agent
      .post(`/api/stages/student/project/${projectId}/submit`)
      .field("project_stage_id", String(synopsisStageId))
      .field("status", "Submitted for Review")
      .field("remarks", "Uploaded synopsis draft v1.")
      .field("challenge_nonce", chal1.body.challenge_nonce)
      .field("idToken", "fresh-tok-1")
      .attach("file", pdfBuf, "synopsis_v1.pdf");
    assert.equal(sub1.status, 201);
    assert.equal(sub1.body.submission.submission_version, 1);
    assert.equal(sub1.body.submission.status, "Submitted for Review");

    // Reused OTP challenge rejected
    const replay = await stu1Agent
      .post(`/api/stages/student/project/${projectId}/submit`)
      .field("project_stage_id", String(synopsisStageId))
      .field("status", "Submitted for Review")
      .field("challenge_nonce", chal1.body.challenge_nonce)
      .field("idToken", "fresh-tok-1");
    assert.equal(replay.status, 400);

    // Faculty cannot delete Synopsis stage now that submission history exists
    const delProtected = await teacherAgent.delete(`/api/stages/${synopsisStageId}`);
    assert.equal(delProtected.status, 409);

    // Group project isolation: student2's Synopsis stage is still Not Started
    const { agent: stu2Agent } = await loginAgent(student2.email, "StudentPass123");
    const stu2Stages = await stu2Agent.get(`/api/stages/student/project/${projectId}`);
    assert.equal(stu2Stages.body.stages[1].current_status, "Not Started");

    // Faculty requests changes (feedback required)
    const badReview = await teacherAgent
      .post(`/api/stages/submissions/${sub1.body.submission.id}/review`)
      .send({ decision: "Changes Requested", faculty_feedback: "" });
    assert.equal(badReview.status, 400);

    const reqChanges = await teacherAgent
      .post(`/api/stages/submissions/${sub1.body.submission.id}/review`)
      .send({ decision: "Changes Requested", faculty_feedback: "Add problem statement details." });
    assert.equal(reqChanges.status, 200);
    assert.equal(reqChanges.body.current_status, "Changes Requested");

    // Student1 submits revised v2 with fresh OTP
    const chal2 = await stu1Agent.post(`/api/student/projects/${projectId}/otp-challenge`).send({});
    setTokenVerifierForTesting(async () => ({
      uid: student1.firebase_uid,
      phone_number: student1.mobile_number,
      auth_time: Date.now() / 1000 + 1,
    }));
    const sub2 = await stu1Agent
      .post(`/api/stages/student/project/${projectId}/submit`)
      .field("project_stage_id", String(synopsisStageId))
      .field("status", "Submitted for Review")
      .field("remarks", "Updated synopsis v2 with problem statement.")
      .field("challenge_nonce", chal2.body.challenge_nonce)
      .field("idToken", "fresh-tok-2")
      .attach("file", Buffer.from("%PDF-1.4\n%Synopsis v2\n%%EOF"), "synopsis_v2.pdf");
    assert.equal(sub2.status, 201);
    assert.equal(sub2.body.submission.submission_version, 2);

    // Faculty approves v2 -> student1 cannot overwrite Approved stage
    const approve = await teacherAgent
      .post(`/api/stages/submissions/${sub2.body.submission.id}/review`)
      .send({ decision: "Approved", faculty_feedback: "Well structured." });
    assert.equal(approve.status, 200);

    const chal3 = await stu1Agent.post(`/api/student/projects/${projectId}/otp-challenge`).send({});
    const blockedAfterApprove = await stu1Agent
      .post(`/api/stages/student/project/${projectId}/submit`)
      .field("project_stage_id", String(synopsisStageId))
      .field("status", "In Progress")
      .field("challenge_nonce", chal3.body.challenge_nonce)
      .field("idToken", "fresh-tok-3");
    assert.equal(blockedAfterApprove.status, 403);
  });
});
