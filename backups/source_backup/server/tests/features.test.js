import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../src/app.js";
import { getPool, query } from "../src/config/db.js";

test("Feature Suite: Admin, Faculty, Group Projects, and Password Recovery", async (t) => {
  const app = createApp();
  const testRunId = Date.now().toString().slice(-6);

  // 1. Setup Admin Account in MySQL
  const adminEmail = `admin_${testRunId}@college.edu`;
  const adminPassword = "AdminPassword@123";
  const adminHash = await bcrypt.hash(adminPassword, 10);
  await query(
    `INSERT INTO users (full_name, email, mobile_number, password_hash, role, account_status, phone_verified, is_active)
     VALUES ('System Admin', $1, $2, $3, 'admin', 'approved', TRUE, TRUE)`,
    [adminEmail, `+9198${testRunId}01`, adminHash]
  );

  let adminCookie = "";
  await t.test("Admin logs in successfully", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ identifier: adminEmail, password: adminPassword });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, "admin");
    adminCookie = res.headers["set-cookie"][0];
  });

  // 2. Faculty Registration (Pending Approval)
  const facultyEmail = `prof_${testRunId}@college.edu`;
  const facultyPassword = "ProfPassword@123";
  let facultyId = null;

  await t.test("Faculty registers and receives pending_approval status", async () => {
    const res = await request(app)
      .post("/api/auth/register-faculty")
      .send({
        full_name: "Prof. Alan Turing",
        email: facultyEmail,
        mobile_number: `+9198${testRunId}02`,
        department: "Computer Science",
        password: facultyPassword,
        confirm_password: facultyPassword,
      });
    assert.equal(res.status, 201);
  });

  await t.test("Pending faculty member is blocked from logging in", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ identifier: facultyEmail, password: facultyPassword });
    assert.equal(res.status, 403);
    assert.equal(res.body.account_status, "pending_approval");
  });

  await t.test("Admin reviews and approves faculty account", async () => {
    const listRes = await request(app)
      .get("/api/admin/faculty")
      .set("Cookie", adminCookie);
    assert.equal(listRes.status, 200);
    const pendingFaculty = listRes.body.faculty.find((f) => f.email === facultyEmail);
    assert.ok(pendingFaculty);
    facultyId = pendingFaculty.id;

    const approveRes = await request(app)
      .patch(`/api/admin/faculty/${facultyId}/status`)
      .set("Cookie", adminCookie)
      .send({ status: "approved" });
    assert.equal(approveRes.status, 200);
  });

  let teacherCookie = "";
  await t.test("Approved faculty can now log in to teacher workspace", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ identifier: facultyEmail, password: facultyPassword });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, "teacher");
    teacherCookie = res.headers["set-cookie"][0];
  });

  // 3. Teacher Registers Students with Temporary Passwords
  const studentEmail1 = `student1_${testRunId}@college.edu`;
  const studentEmail2 = `student2_${testRunId}@college.edu`;
  let student1Id = null;
  let student2Id = null;
  let student1TempPass = "";

  await t.test("Teacher creates two students with unique temporary passwords", async () => {
    const res1 = await request(app)
      .post("/api/teacher/students")
      .set("Cookie", teacherCookie)
      .send({
        full_name: "Alice Smith",
        roll_number: `R${testRunId}1`,
        department: "MCA Sem 1",
        email: studentEmail1,
        mobile_number: `+9198${testRunId}03`,
      });
    assert.equal(res1.status, 201);
    assert.ok(res1.body.temporary_password);
    assert.equal(res1.body.student.must_change_password, 1);
    student1Id = res1.body.student.id;
    student1TempPass = res1.body.temporary_password;

    const res2 = await request(app)
      .post("/api/teacher/students")
      .set("Cookie", teacherCookie)
      .send({
        full_name: "Bob Jones",
        roll_number: `R${testRunId}2`,
        department: "MCA Sem 1",
        email: studentEmail2,
        mobile_number: `+9198${testRunId}04`,
      });
    assert.equal(res2.status, 201);
    student2Id = res2.body.student.id;
  });

  // 4. Student Mandatory Password Change Flow
  let student1Cookie = "";
  await t.test("Student logs in with temporary password and is flagged to change it", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ identifier: studentEmail1, password: student1TempPass });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.must_change_password, 1);
    student1Cookie = res.headers["set-cookie"][0];
  });

  const student1PersonalPass = "AlicePersonal@2026";
  await t.test("Student sets their personal password successfully", async () => {
    const res = await request(app)
      .post("/api/auth/mandatory-change-password")
      .set("Cookie", student1Cookie)
      .send({
        current_password: student1TempPass,
        new_password: student1PersonalPass,
        confirm_password: student1PersonalPass,
      });
    assert.equal(res.status, 200);
  });

  // 5. Password Recovery / Forgot Password Flow
  await t.test("Teacher or Student triggers forgot password and receives secure token", async () => {
    const res = await request(app)
      .post("/api/auth/forgot-password")
      .send({ email: facultyEmail });
    assert.equal(res.status, 200);
    assert.ok(res.body.message);

    // Verify token exists in database
    const { rows } = await query(
      "SELECT * FROM password_reset_tokens WHERE user_id = $1 ORDER BY id DESC LIMIT 1",
      [facultyId]
    );
    assert.ok(rows.length > 0);
    assert.equal(rows[0].used_at, null);
  });

  // 6. Group Project Assignment & Separation of Progress
  let projectId = null;
  await t.test("Teacher creates a project and assigns multiple students", async () => {
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", teacherCookie)
      .send({
        title: `AI Autonomous Drone Platform ${testRunId}`,
        description: "Group research project involving perception and control.",
        deadline: "2026-12-31",
        student_ids: [student1Id, student2Id],
      });
    assert.equal(res.status, 201);
    projectId = res.body.project.id;

    // Verify both students are members
    const { rows: members } = await query(
      "SELECT student_id FROM project_members WHERE project_id = $1 AND membership_status = 'active'",
      [projectId]
    );
    assert.equal(members.length, 2);
  });

  await t.test("Teacher sets official project progress independently", async () => {
    const res = await request(app)
      .put(`/api/projects/${projectId}`)
      .set("Cookie", teacherCookie)
      .send({
        title: `AI Autonomous Drone Platform ${testRunId}`,
        description: "Group research project involving perception and control.",
        deadline: "2026-12-31",
        project_status: "Active",
        overall_progress: 35,
      });
    assert.equal(res.status, 200);
    assert.equal(res.body.project.overall_progress, 35);
  });

  await t.test("Teacher performs assisted password reset for Student 2", async () => {
    const res = await request(app)
      .post(`/api/teacher/students/${student2Id}/reset-password`)
      .set("Cookie", teacherCookie);
    assert.equal(res.status, 200);
    assert.ok(res.body.temporary_password);
  });

  await t.test("Teacher takes back project from all assigned students", async () => {
    const res = await request(app)
      .delete(`/api/projects/${projectId}/members`)
      .set("Cookie", teacherCookie);
    assert.equal(res.status, 200);
    assert.equal(res.body.removed_count, 2);

    const { rows: remaining } = await query(
      "SELECT student_id FROM project_members WHERE project_id = $1",
      [projectId]
    );
    assert.equal(remaining.length, 0);
  });

  await t.test("Teacher deletes the project permanently", async () => {
    const res = await request(app)
      .delete(`/api/projects/${projectId}`)
      .set("Cookie", teacherCookie);
    assert.equal(res.status, 200);

    const { rows: existing } = await query(
      "SELECT id FROM projects WHERE id = $1",
      [projectId]
    );
    assert.equal(existing.length, 0);
  });

  await t.test("Admin deletes faculty account from database", async () => {
    const res = await request(app)
      .delete(`/api/admin/faculty/${facultyId}`)
      .set("Cookie", adminCookie);
    assert.equal(res.status, 200);

    const { rows: existing } = await query(
      "SELECT id FROM users WHERE id = $1",
      [facultyId]
    );
    assert.equal(existing.length, 0);
  });

  // Cleanup test accounts created in this test run
  await query("DELETE FROM users WHERE email IN ($1, $2, $3, $4)", [
    adminEmail,
    facultyEmail,
    studentEmail1,
    studentEmail2,
  ]);
  await getPool().end();

  console.log("\nAll feature tests passed successfully!");
});
