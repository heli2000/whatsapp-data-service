import { getHealth } from '../controllers/health.controller.js';

export function handleHealthRoutes(req, res, pathname) {
  if (req.method === 'GET' && (pathname === '/' || pathname === '/health')) {
    getHealth(req, res, pathname);
    return true;
  }

  return false;
}

