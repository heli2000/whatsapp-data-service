import {
  loginUser,
  registerUser,
  revokeSession,
} from '../services/auth.service.js';
import { readJsonBody, sendJson } from '../utils/http.js';

export async function register(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: 'invalid_json', message: err.message });
    return;
  }

  const result = await registerUser({
    name: body.name,
    email: body.email,
    password: body.password,
  });
  sendJson(res, result.statusCode, result.payload);
}

export async function login(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: 'invalid_json', message: err.message });
    return;
  }

  const result = await loginUser({
    email: body.email,
    password: body.password,
  });
  sendJson(res, result.statusCode, result.payload);
}

export function me(req, res) {
  sendJson(res, 200, {
    user: req.user,
    expiresAt: req.authExpiresAt,
  });
}

export async function logout(req, res) {
  await revokeSession(req.authTokenHash);
  sendJson(res, 200, {
    message: 'Signed out successfully.',
  });
}
