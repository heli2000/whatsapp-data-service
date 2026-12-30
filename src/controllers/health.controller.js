import { getDatabaseStatus } from '../config/database.js';
import { config } from '../config/env.js';
import { sendJson } from '../utils/http.js';

export function getHealth(req, res, pathname) {
  sendJson(res, 200, {
    service: config.serviceName,
    status: 'ok',
    database: getDatabaseStatus(),
    env: config.nodeEnv,
    path: pathname,
  });
}
