import { query } from "../config/db.js";

/**
 * Record an action in the audit log table
 */
export async function logAudit({ actorId = null, action, targetType, targetId = null, details = null, ipAddress = null }) {
  try {
    const detailsJson = details ? JSON.stringify(details) : null;
    await query(
      `INSERT INTO audit_logs (actor_id, action, target_type, target_id, details, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [actorId, action, targetType, targetId, detailsJson, ipAddress]
    );
  } catch (err) {
    console.error("Failed to write audit log:", err.message);
  }
}
