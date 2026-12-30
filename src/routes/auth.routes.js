import { login, logout, me, register } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const BASE_PATH = '/api/auth';

export async function handleAuthRoutes(req, res, pathname) {
  if (req.method === 'POST' && pathname === `${BASE_PATH}/register`) {
    await register(req, res);
    return true;
  }

  if (req.method === 'POST' && pathname === `${BASE_PATH}/login`) {
    await login(req, res);
    return true;
  }

  if (req.method === 'GET' && pathname === `${BASE_PATH}/me`) {
    const authorized = await requireAuth(req, res);
    if (!authorized) {
      return true;
    }
    me(req, res);
    return true;
  }

  if (req.method === 'POST' && pathname === `${BASE_PATH}/logout`) {
    const authorized = await requireAuth(req, res);
    if (!authorized) {
      return true;
    }
    await logout(req, res);
    return true;
  }

  return false;
}
