import { config } from '../config/env.js';
import { sendJson, sendNoContent } from '../utils/http.js';
import { handleAuthRoutes } from './auth.routes.js';
import { handleConfigRoutes } from './config.routes.js';
import { handleHealthRoutes } from './health.routes.js';
import { handleWhatsAppRoutes } from './whatsapp.routes.js';

const routers = [
  handleHealthRoutes,
  handleAuthRoutes,
  handleConfigRoutes,
  handleWhatsAppRoutes,
];

export async function routeRequest(req, res) {
  const url = new URL(req.url ?? '/', `http://localhost:${config.port}`);
  const { pathname, searchParams } = url;

  if (req.method === 'OPTIONS') {
    sendNoContent(res);
    return;
  }

  for (const router of routers) {
    const handled = await router(req, res, pathname, searchParams);
    if (handled) {
      return;
    }
  }

  sendJson(res, 404, {
    error: 'Not found',
    path: pathname,
  });
}
