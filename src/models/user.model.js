import { getPool } from '../config/database.js';

export function serializeUser(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    isActive: Boolean(row.is_active),
    lastLoginAt: row.last_login_at
      ? new Date(row.last_login_at).toISOString()
      : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

export async function findUserByEmail(email) {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT id, name, email, password_hash, role, is_active, last_login_at, created_at
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [email]
  );
  return rows[0] ?? null;
}

export async function findUserById(id) {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT id, name, email, role, is_active, last_login_at, created_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] ?? null;
}

export async function countUsers() {
  const pool = getPool();
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM users');
  return Number(rows[0]?.total ?? 0);
}

export async function createUser({ name, email, passwordHash, role = 'user' }) {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES (?, ?, ?, ?, 1)`,
    [name, email, passwordHash, role]
  );
  return findUserById(result.insertId);
}

export async function updateLastLogin(userId) {
  const pool = getPool();
  await pool.execute(
    'UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?',
    [userId]
  );
}
