import { config } from '../config/env.js';

export function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    ...config.corsHeaders,
  });
  res.end(JSON.stringify(payload));
}

export function sendNoContent(res) {
  res.writeHead(204, config.corsHeaders);
  res.end();
}

