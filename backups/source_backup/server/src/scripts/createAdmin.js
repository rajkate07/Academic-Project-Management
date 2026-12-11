import readline from "readline/promises";
import bcrypt from "bcryptjs";
import { query, getPool } from "../config/db.js";
import { validateEmailAddress, normalizeMobileNumber } from "../utils/security.js";
import { logAudit } from "../services/auditService.js";

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    // 1. Check if an admin already exists
    const { rows: existingAdmins } = await query("SELECT id, email FROM users WHERE role = 'admin' LIMIT 1");
    if (existingAdmins.length > 0) {
      console.log(`[SECURE SETUP] An Administrator account already exists (${existingAdmins[0].email}). Initial setup is disabled.`);
      process.exit(0);
    }

    console.log("=== Academic Project Management - Initial Admin Setup ===");
    const fullName = (await rl.question("Admin Full Name: ")).trim();
    const rawEmail = await rl.question("Admin Email: ");
    const rawMobile = await rl.question("Admin Mobile Number (e.g. +919876543210): ");
    const password = await rl.question("Admin Password (min 8 chars): ");

    if (!fullName || fullName.length < 2) {
      throw new Error("Admin name must be at least 2 characters.");
    }
    if (!password || password.length < 8) {
      throw new Error("Admin password must be at least 8 characters.");
    }

    const email = validateEmailAddress(rawEmail);
    const mobile = normalizeMobileNumber(rawMobile);

    const { rows: conflict } = await query(
      "SELECT id FROM users WHERE LOWER(email) = $1 OR mobile_number = $2",
      [email, mobile]
    );
    if (conflict.length > 0) {
      throw new Error("An account with this email or mobile number already exists.");
    }

    const hash = await bcrypt.hash(password, 10);
    const { insertId } = await query(
      `INSERT INTO users (full_name, email, mobile_number, password_hash, role, account_status, phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'admin', 'approved', TRUE, TRUE)`,
      [fullName, email, mobile, hash]
    );

    await logAudit({
      actorId: insertId,
      action: "initial_admin_setup",
      targetType: "user",
      targetId: insertId,
      details: { email },
    });

    console.log(`\nAdministrator account successfully created for ${fullName} (${email})!`);
  } finally {
    rl.close();
    await getPool().end().catch(() => {});
  }
}

main().catch((err) => {
  console.error("Setup failed:", err.message);
  process.exit(1);
});
