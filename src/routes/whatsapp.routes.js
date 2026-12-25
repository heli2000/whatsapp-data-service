import {
  connect,
  forwardChannelMessage,
  getChannelMessages,
  getGroupMessages,
  getStatus,
  logout,
} from '../controllers/whatsapp.controller.js';

const BASE_PATH = '/api/whatsapp';

export async function handleWhatsAppRoutes(req, res, pathname, searchParams) {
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
