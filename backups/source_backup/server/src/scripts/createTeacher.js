import readline from "readline/promises";
import bcrypt from "bcryptjs";
import { getPool, query } from "../config/db.js";
import { normalizeMobileNumber, validateEmailAddress } from "../utils/security.js";

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const fullName = (await rl.question("Teacher full name: ")).trim();
    const rawEmail = await rl.question("Teacher email: ");
    const rawMobile = await rl.question("Mobile number (e.g. +919876543210): ");
    const password = await rl.question("Password (min 6 chars): ");

    if (!fullName || fullName.length < 2) {
      throw new Error("Teacher name must be at least 2 characters.");
    }
    if (password.length < 6) {
      throw new Error("Password must be at least 6 characters.");
    }

    const email = validateEmailAddress(rawEmail);
    const mobile = normalizeMobileNumber(rawMobile);

    const existing = await query(
      "SELECT id FROM users WHERE LOWER(email) = $1 OR mobile_number = $2",
      [email, mobile]
    );
    if (existing.rows.length > 0) {
      throw new Error("A user with this email or mobile number already exists.");
    }

    const hash = await bcrypt.hash(password, 10);
    await query(
      `INSERT INTO users (full_name, email, mobile_number, password_hash, role, phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'teacher', TRUE, TRUE)`,
      [fullName, email, mobile, hash]
    );

    console.log(`Teacher account created: ${fullName} (${email})`);
  } finally {
    rl.close();
    await getPool().end().catch(() => {});
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
