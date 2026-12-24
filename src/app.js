import http from 'node:http';
import { routeRequest } from './routes/index.js';
import { sendJson } from './utils/http.js';

export function createAppServer() {
  return http.createServer(async (req, res) => {
    try {
      await routeRequest(req, res);
    } catch (err) {
      console.error('Unhandled request error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      }
    }
  });
}

