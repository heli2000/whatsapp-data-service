import { checkNow, getConfig, saveConfig } from '../controllers/config.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const BASE_PATH = '/api/config';

export async function handleConfigRoutes(req, res, pathname) {
  const isMatched =
    (req.method === 'GET' && pathname === BASE_PATH) ||
    ((req.method === 'POST' || req.method === 'PUT') && pathname === BASE_PATH) ||
    (req.method === 'POST' && pathname === `${BASE_PATH}/check`);

  if (!isMatched) {
    return false;
  }

  const authorized = await requireAuth(req, res);
  if (!authorized) {
    return true;
  }

  if (req.method === 'GET' && pathname === BASE_PATH) {
    await getConfig(req, res);
    return true;
  }

  if ((req.method === 'POST' || req.method === 'PUT') && pathname === BASE_PATH) {
    await saveConfig(req, res);
    return true;
  }

  if (req.method === 'POST' && pathname === `${BASE_PATH}/check`) {
    await checkNow(req, res);
    return true;
  }

  return false;
}
