import {
  connect,
  forwardChannelMessage,
  getChannelMessages,
  getGroupMessages,
  getStatus,
  logout,
} from '../controllers/whatsapp.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const BASE_PATH = '/api/whatsapp';

export async function handleWhatsAppRoutes(req, res, pathname, searchParams) {
  if (!pathname.startsWith(`${BASE_PATH}/`)) {
    return false;
  }

  const isMatchedRoute =
    (req.method === 'GET' && pathname === `${BASE_PATH}/status`) ||
    (req.method === 'POST' && pathname === `${BASE_PATH}/connect`) ||
    (req.method === 'POST' && pathname === `${BASE_PATH}/logout`) ||
    (req.method === 'GET' && pathname === `${BASE_PATH}/groups/messages`) ||
    (req.method === 'GET' && pathname === `${BASE_PATH}/channels/messages`) ||
    (req.method === 'POST' && pathname === `${BASE_PATH}/channels/forward`);

  if (!isMatchedRoute) {
    return false;
  }

  const authorized = await requireAuth(req, res);
  if (!authorized) {
    return true;
  }

  if (req.method === 'GET' && pathname === `${BASE_PATH}/status`) {
    getStatus(req, res);
    return true;
  }

  if (req.method === 'POST' && pathname === `${BASE_PATH}/connect`) {
    await connect(req, res);
    return true;
  }

  if (req.method === 'POST' && pathname === `${BASE_PATH}/logout`) {
    await logout(req, res);
    return true;
  }

  if (req.method === 'GET' && pathname === `${BASE_PATH}/groups/messages`) {
    await getGroupMessages(req, res, searchParams);
    return true;
  }

  if (req.method === 'GET' && pathname === `${BASE_PATH}/channels/messages`) {
    await getChannelMessages(req, res, searchParams);
    return true;
  }

  if (req.method === 'POST' && pathname === `${BASE_PATH}/channels/forward`) {
    await forwardChannelMessage(req, res);
    return true;
  }

  return false;
}
