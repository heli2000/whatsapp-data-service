import mysql from 'mysql2/promise';
import { config } from './env.js';

let pool = null;
let dbConnected = false;
let lastDbError = null;

function validateDatabaseName(name) {
  if (!name || !/^[A-Za-z0-9_-]+$/.test(name)) {
    throw new Error(
      `Invalid database name "${name}". Only letters, numbers, underscores, and hyphens are allowed.`
    );
  }
  return name;
}

function parseSslOption(searchParams) {
  const rawSsl =
    searchParams.get('ssl') ??
    searchParams.get('ssl-mode') ??
    searchParams.get('sslmode');

  if (!rawSsl) {
    return undefined;
  }

  const normalized = rawSsl.trim().toLowerCase();
  if (normalized === 'false' || normalized === '0' || normalized === 'disabled') {
    return undefined;
  }

  if (normalized === 'true' || normalized === '1' || normalized === 'required' || normalized === 'require') {
    return { rejectUnauthorized: true };
  }

  if (normalized === 'preferred' || normalized === 'prefer') {
    return { rejectUnauthorized: false };
  }

  try {
    const parsed = JSON.parse(rawSsl);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  } catch {
    // Ignore non-JSON ssl parameter values and fall back to strict SSL.
  }

  return { rejectUnauthorized: true };
}

function resolveDbConfig() {
  const connectionLimit =
    Number.isFinite(config.db.connectionLimit) && config.db.connectionLimit > 0
      ? config.db.connectionLimit
      : 10;

  if (config.db.url) {
    let parsed;
    try {
      parsed = new URL(config.db.url);
    } catch {
      throw new Error(
        'Invalid DATABASE_URL format. Expected mysql://user:password@host:port/database'
      );
    }

    if (parsed.protocol !== 'mysql:' && parsed.protocol !== 'mysql2:') {
      throw new Error(
        `Unsupported DATABASE_URL protocol "${parsed.protocol}". Expected mysql://`
      );
    }

    const dbName = validateDatabaseName(
      decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
    );

    const ssl = parseSslOption(parsed.searchParams);

    return {
      source: 'DATABASE_URL',
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 3306,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: dbName,
      connectionLimit,
      ...(ssl ? { ssl } : {}),
    };
  }

  return {
    source: 'DB_*',
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: validateDatabaseName(config.db.name),
    connectionLimit,
  };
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

const FORWARD_CONFIGS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS \`forward_configs\` (
    \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`user_id\` INT UNSIGNED NOT NULL,
    \`channel_input\` VARCHAR(500) NOT NULL,
    \`channel_jid\` VARCHAR(190) NULL,
    \`channel_name\` VARCHAR(255) NULL,
    \`group_names_json\` TEXT NOT NULL,
    \`current_brand_name\` VARCHAR(500) NOT NULL DEFAULT '',
    \`brand_title\` VARCHAR(500) NOT NULL DEFAULT '',
    \`brand_position\` ENUM('top', 'bottom') NOT NULL DEFAULT 'top',
    \`is_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
    \`last_checked_at\` DATETIME NULL,
    \`last_forwarded_at\` DATETIME NULL,
    \`last_error\` VARCHAR(500) NULL,
    \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`uniq_forward_configs_user\` (\`user_id\`),
    CONSTRAINT \`fk_forward_configs_user\`
      FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`)
      ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

const FORWARDED_MESSAGES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS \`forwarded_channel_messages\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`config_id\` INT UNSIGNED NOT NULL,
    \`message_id\` VARCHAR(190) NOT NULL,
    \`message_preview\` VARCHAR(300) NULL,
    \`sent_group_count\` INT UNSIGNED NOT NULL DEFAULT 0,
    \`failed_groups_json\` TEXT NULL,
    \`is_baseline\` TINYINT(1) NOT NULL DEFAULT 0,
    \`forwarded_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`uniq_forwarded_config_message\` (\`config_id\`, \`message_id\`),
    KEY \`idx_forwarded_config_time\` (\`config_id\`, \`forwarded_at\`),
    CONSTRAINT \`fk_forwarded_messages_config\`
      FOREIGN KEY (\`config_id\`) REFERENCES \`forward_configs\` (\`id\`)
      ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

async function ensureDatabaseExists(dbConfig) {
  const bootstrapConn = await mysql.createConnection({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    ...(dbConfig.ssl ? { ssl: dbConfig.ssl } : {}),
  });

  try {
    await bootstrapConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await bootstrapConn.end();
  }
}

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
      'MySQL database is not initialized. Set DATABASE_URL (or DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME) in .env.'
    );
    err.code = 'DB_NOT_INITIALIZED';
    throw err;
  }
  return pool;
}

export async function initDatabase() {
  try {
    const dbConfig = resolveDbConfig();

    pool = mysql.createPool({
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      password: dbConfig.password,
      database: dbConfig.database,
      waitForConnections: true,
      connectionLimit: dbConfig.connectionLimit,
      queueLimit: 0,
      timezone: 'Z',
      ...(dbConfig.ssl ? { ssl: dbConfig.ssl } : {}),
    });

    try {
      await pool.query(USERS_TABLE_SQL);
    } catch (err) {
      if (err?.code === 'ER_BAD_DB_ERROR') {
        await ensureDatabaseExists(dbConfig);
        await pool.query(USERS_TABLE_SQL);
      } else {
        throw err;
      }
    }

    await pool.query(USER_SESSIONS_TABLE_SQL);
    await pool.query(FORWARD_CONFIGS_TABLE_SQL);
    await pool.query(FORWARDED_MESSAGES_TABLE_SQL);

    // Safe upgrade for existing installations created before current_brand_name was added.
    const [currentBrandCols] = await pool.query(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'forward_configs'
         AND COLUMN_NAME = 'current_brand_name'`
    );
    if (!Array.isArray(currentBrandCols) || currentBrandCols.length === 0) {
      await pool.query(
        `ALTER TABLE \`forward_configs\`
         ADD COLUMN \`current_brand_name\` VARCHAR(500) NOT NULL DEFAULT '' AFTER \`group_names_json\``
      );
    }

    await pool.query(
      `ALTER TABLE \`forward_configs\`
       MODIFY COLUMN \`brand_title\` VARCHAR(500) NOT NULL DEFAULT ''`
    );

    dbConnected = true;
    lastDbError = null;
    console.log(
      `MySQL connected via ${dbConfig.source} (${dbConfig.host}:${dbConfig.port}/${dbConfig.database}). Tables verified.`
    );
    return true;
  } catch (err) {
    dbConnected = false;
    lastDbError = err?.message || 'Unable to connect to MySQL.';
    if (pool) {
      await pool.end().catch(() => {});
      pool = null;
    }
    console.error(
      `MySQL initialization failed: ${lastDbError}\n` +
        'Set DATABASE_URL (or DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME) in .env and restart the server.'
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
  await activePool.end().catch(() => {});
}
