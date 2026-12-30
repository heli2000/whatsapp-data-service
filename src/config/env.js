import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const contents = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    if (!key || Object.prototype.hasOwnProperty.call(process.env, key)) {
      continue;
    }

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
  }
}

loadEnvFile(path.join(rootDir, '.env'));

const sessionTtlHours = Number(process.env.SESSION_TTL_HOURS ?? 24);
const autoForwardPollMs = Number(process.env.AUTO_FORWARD_POLL_MS ?? 60000);

export const config = {
  serviceName: 'whatsapp-data-service',
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3001),
  authDir: path.join(rootDir, 'auth_info'),
  maxReconnectAttempts: 5,
  autoForwardPollMs:
    Number.isFinite(autoForwardPollMs) && autoForwardPollMs >= 15000
      ? autoForwardPollMs
      : 60000,
  sessionTtlHours:
    Number.isFinite(sessionTtlHours) && sessionTtlHours > 0
      ? sessionTtlHours
      : 24,
  db: {
    url: (process.env.DATABASE_URL ?? '').trim(),
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    name: process.env.DB_NAME ?? 'whatsapp_service',
    connectionLimit: Number(process.env.DB_POOL_LIMIT ?? 10),
  },
  corsHeaders: {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  },
};
