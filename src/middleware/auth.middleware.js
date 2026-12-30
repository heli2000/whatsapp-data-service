import { authenticateToken } from '../services/auth.service.js';
import { extractBearerToken } from '../utils/auth.js';
import { sendJson } from '../utils/http.js';

export async function requireAuth(req, res) {
  const token = extractBearerToken(req);
  const auth = await authenticateToken(token);

  if (!auth.ok) {
    sendJson(res, auth.statusCode, auth.payload);
    return false;
  }

  req.user = auth.user;
  req.authTokenHash = auth.tokenHash;
  req.authExpiresAt = auth.expiresAt;
  return true;
}
