import fs from "fs";
import path from "path";
import { SERVER_ROOT } from "../config/env.js";
import { getPool } from "../config/db.js";

async function main() {
  const schemaPath = path.join(SERVER_ROOT, "sql", "schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf8");
  const pool = getPool();
  await pool.query(sql);
  console.log("MySQL schema initialized successfully in apm_db.");
  await pool.end();
}

main().catch((err) => {
  console.error("Failed to initialize database:", err.message);
  process.exit(1);
});
