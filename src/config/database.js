import mysql from 'mysql2/promise';
import { config } from './env.js';

let pool = null;
let dbConnected = false;
let lastDbError = null;

function validateDatabaseName(name) {
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(
      `Invalid DB_NAME "${name}". Only letters, numbers, and underscores are allowed.`
    );
  }
  return name;
}

const USERS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS \`users\` (
    \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`name\` VARCHAR(120) NOT NULL,
    \`email\` VARCHAR(190) NOT NULL,
    \`password_hash\` VARCHAR(255) NOT NULL,
    \`role\` ENUM('admin', 'user') NOT NULL DEFAULT 'user',
    \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
    \`last_login_at\` DATETIME NULL,
    \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`uniq_users_email\` (\`email\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

const USER_SESSIONS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS \`user_sessions\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`user_id\` INT UNSIGNED NOT NULL,
    \`token_hash\` CHAR(64) NOT NULL,
    \`expires_at\` DATETIME NOT NULL,
    \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`uniq_user_sessions_token_hash\` (\`token_hash\`),
    KEY \`idx_user_sessions_user_id\` (\`user_id\`),
    KEY \`idx_user_sessions_expires_at\` (\`expires_at\`),
    CONSTRAINT \`fk_user_sessions_user\`
      FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`)
      ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

export function isDatabaseConnected() {
  return dbConnected && pool !== null;
}

export function getDatabaseStatus() {
  return dbConnected ? 'connected' : 'disconnected';
}

export function getLastDatabaseError() {
  return lastDbError;
}

export function getPool() {
  if (!pool) {
    const err = new Error(
      'MySQL database is not initialized. Check DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME.'
    );
    err.code = 'DB_NOT_INITIALIZED';
    throw err;
  }
  return pool;
}

export async function initDatabase() {
  const dbName = validateDatabaseName(config.db.name);

  try {
    // Attempt to create the database if it does not exist yet (useful in local dev).
    const bootstrapConn = await mysql.createConnection({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
    });
    try {
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } catch (err) {
      // On managed hosts like Hostinger, the DB already exists and user may lack CREATE DATABASE privilege.
      if (err?.code !== 'ER_DBACCESS_DENIED_ERROR' && err?.code !== 'ER_SPECIFIC_ACCESS_DENIED_ERROR') {
        throw err;
      }
    } finally {
      await bootstrapConn.end();
    }

    pool = mysql.createPool({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: dbName,
      waitForConnections: true,
      connectionLimit:
        Number.isFinite(config.db.connectionLimit) && config.db.connectionLimit > 0
          ? config.db.connectionLimit
          : 10,
      queueLimit: 0,
      timezone: 'Z',
    });

    await pool.query(USERS_TABLE_SQL);
    await pool.query(USER_SESSIONS_TABLE_SQL);

    dbConnected = true;
    lastDbError = null;
    console.log(
      `MySQL connected (${config.db.host}:${config.db.port}/${dbName}). Tables verified.`
    );
    return true;
  } catch (err) {
    dbConnected = false;
    lastDbError = err?.message || 'Unable to connect to MySQL.';
    if (pool) {
      await pool.end().catch(() => { });
      pool = null;
    }
    console.error(
      `MySQL initialization failed: ${lastDbError}\n` +
      'Set DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME in .env and restart the server.'
    );
    return false;
  }
}

export async function closeDatabase() {
  if (!pool) {
    return;
  }
  const activePool = pool;
  pool = null;
  dbConnected = false;
  await activePool.end().catch(() => { });
}
