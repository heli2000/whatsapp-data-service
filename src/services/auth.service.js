import { isDatabaseConnected } from '../config/database.js';
import { config } from '../config/env.js';
import {
  createSession,
  deleteExpiredSessions,
  deleteSessionByTokenHash,
  findActiveSessionWithUser,
} from '../models/authSession.model.js';
import {
  countUsers,
  createUser,
  findUserByEmail,
  findUserById,
  serializeUser,
  updateLastLogin,
} from '../models/user.model.js';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../utils/auth.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

// Precomputed dummy scrypt hash to reduce user-enumeration timing differences on unknown emails.
const DUMMY_HASH_PROMISE = hashPassword('not-a-real-password-placeholder');

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function normalizeName(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

function ensureDatabaseReady() {
  if (!isDatabaseConnected()) {
    return {
      statusCode: 503,
      payload: {
        error: 'database_unavailable',
        message:
          'User database is not connected. Please verify MySQL settings in .env and restart the server.',
      },
    };
  }
  return null;
}

export async function registerUser({ name, email, password }) {
  const dbError = ensureDatabaseReady();
  if (dbError) {
    return dbError;
  }

  const cleanName = normalizeName(name);
  const cleanEmail = normalizeEmail(email);
  const rawPassword = typeof password === 'string' ? password : '';

  if (cleanName.length < 2 || cleanName.length > 120) {
    return {
      statusCode: 400,
      payload: {
        error: 'invalid_name',
        message: 'Name must be between 2 and 120 characters.',
      },
    };
  }

  if (!EMAIL_PATTERN.test(cleanEmail) || cleanEmail.length > 190) {
    return {
      statusCode: 400,
      payload: {
        error: 'invalid_email',
        message: 'Please enter a valid email address.',
      },
    };
  }

  if (rawPassword.length < MIN_PASSWORD_LENGTH) {
    return {
      statusCode: 400,
      payload: {
        error: 'weak_password',
        message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
      },
    };
  }

  const existing = await findUserByEmail(cleanEmail);
  if (existing) {
    return {
      statusCode: 409,
      payload: {
        error: 'email_exists',
        message: 'An account with this email address already exists.',
      },
    };
  }

  const passwordHash = await hashPassword(rawPassword);
  const totalUsers = await countUsers();
  const role = totalUsers === 0 ? 'admin' : 'user';

  let userRow;
  try {
    userRow = await createUser({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role,
    });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      return {
        statusCode: 409,
        payload: {
          error: 'email_exists',
          message: 'An account with this email address already exists.',
        },
      };
    }
    throw err;
  }

  await updateLastLogin(userRow.id);
  const refreshedUser = (await findUserById(userRow.id)) ?? userRow;

  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = await createSession({
    userId: refreshedUser.id,
    tokenHash,
    ttlHours: config.sessionTtlHours,
  });

  return {
    statusCode: 201,
    payload: {
      message: 'Account created successfully.',
      token,
      expiresAt,
      user: serializeUser(refreshedUser),
    },
  };
}

export async function loginUser({ email, password }) {
  const dbError = ensureDatabaseReady();
  if (dbError) {
    return dbError;
  }

  const cleanEmail = normalizeEmail(email);
  const rawPassword = typeof password === 'string' ? password : '';

  if (!EMAIL_PATTERN.test(cleanEmail) || !rawPassword) {
    return {
      statusCode: 400,
      payload: {
        error: 'invalid_credentials',
        message: 'Please enter both a valid email address and password.',
      },
    };
  }

  const userRow = await findUserByEmail(cleanEmail);
  const hashToCheck = userRow?.password_hash ?? (await DUMMY_HASH_PROMISE);
  const passwordValid = await verifyPassword(rawPassword, hashToCheck);

  if (!userRow || !passwordValid) {
    return {
      statusCode: 401,
      payload: {
        error: 'invalid_credentials',
        message: 'Invalid email or password.',
      },
    };
  }

  if (!userRow.is_active) {
    return {
      statusCode: 403,
      payload: {
        error: 'account_disabled',
        message: 'Your account has been disabled. Contact an administrator.',
      },
    };
  }

  await deleteExpiredSessions().catch(() => {});
  await updateLastLogin(userRow.id);
  const refreshedUser = (await findUserById(userRow.id)) ?? userRow;

  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = await createSession({
    userId: refreshedUser.id,
    tokenHash,
    ttlHours: config.sessionTtlHours,
  });

  return {
    statusCode: 200,
    payload: {
      message: 'Signed in successfully.',
      token,
      expiresAt,
      user: serializeUser(refreshedUser),
    },
  };
}

export async function authenticateToken(rawToken) {
  const dbError = ensureDatabaseReady();
  if (dbError) {
    return { ok: false, ...dbError };
  }

  if (!rawToken) {
    return {
      ok: false,
      statusCode: 401,
      payload: {
        error: 'unauthorized',
        message: 'Authentication required. Please sign in first.',
      },
    };
  }

  const tokenHash = hashSessionToken(rawToken);
  const sessionRow = await findActiveSessionWithUser(tokenHash);
  if (!sessionRow) {
    return {
      ok: false,
      statusCode: 401,
      payload: {
        error: 'unauthorized',
        message: 'Your session is invalid or has expired. Please sign in again.',
      },
    };
  }

  return {
    ok: true,
    tokenHash,
    expiresAt: sessionRow.expires_at
      ? new Date(sessionRow.expires_at).toISOString()
      : null,
    user: serializeUser(sessionRow),
  };
}

export async function revokeSession(tokenHash) {
  if (!isDatabaseConnected() || !tokenHash) {
    return;
  }
  await deleteSessionByTokenHash(tokenHash);
}
