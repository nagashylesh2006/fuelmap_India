import { getDb } from '../db/connection.js';
import { newId } from '../utils/crypto.js';

export function logAudit(
  actorUserId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details?: Record<string, unknown>,
  ipAddress?: string
): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId(),
      actorUserId,
      action,
      entityType,
      entityId,
      details ? JSON.stringify(details) : null,
      ipAddress || null
    );
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}
