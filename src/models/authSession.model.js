import { getPool } from '../config/database.js';

export async function createSession({ userId, tokenHash, ttlHours }) {
  const pool = getPool();
  const hours = Number.isFinite(ttlHours) && ttlHours > 0 ? Math.floor(ttlHours) : 24;
  await pool.execute(
    `INSERT INTO user_sessions (user_id, token_hash, expires_at)
     VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? HOUR))`,
    [userId, tokenHash, hours]
  );

  const [rows] = await pool.execute(
    'SELECT expires_at FROM user_sessions WHERE token_hash = ? LIMIT 1',
    [tokenHash]
  );
  return rows[0]?.expires_at ? new Date(rows[0].expires_at).toISOString() : null;
}

export async function findActiveSessionWithUser(tokenHash) {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT
       s.id AS session_id,
       s.expires_at,
       u.id,
       u.name,
       u.email,
       u.role,
       u.is_active,
       u.last_login_at,
       u.created_at
     FROM user_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?
       AND s.expires_at > UTC_TIMESTAMP()
       AND u.is_active = 1
     LIMIT 1`,
    [tokenHash]
  );
  return rows[0] ?? null;
}

export async function deleteSessionByTokenHash(tokenHash) {
  const pool = getPool();
  await pool.execute('DELETE FROM user_sessions WHERE token_hash = ?', [tokenHash]);
}

export async function deleteExpiredSessions() {
  const pool = getPool();
  await pool.execute('DELETE FROM user_sessions WHERE expires_at <= UTC_TIMESTAMP()');
}
