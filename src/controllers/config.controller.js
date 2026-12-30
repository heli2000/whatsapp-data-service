import {
  getUserForwardConfig,
  saveUserForwardConfig,
  triggerManualCheck,
} from '../services/autoForward.service.js';
import { readJsonBody, sendJson } from '../utils/http.js';

export async function getConfig(req, res) {
  const result = await getUserForwardConfig(req.user.id);
  sendJson(res, result.statusCode, result.payload);
}

export async function saveConfig(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: 'invalid_json', message: err.message });
    return;
  }

  const result = await saveUserForwardConfig(req.user.id, {
    channelInput: body.channelInput ?? body.channel,
    groupNames: body.groupNames ?? body.groups,
    currentBrandName: body.currentBrandName,
    brandTitle: body.brandTitle,
    brandPosition: body.brandPosition,
    isEnabled: body.isEnabled,
  });
  sendJson(res, result.statusCode, result.payload);
}

export async function checkNow(req, res) {
  const result = await triggerManualCheck(req.user.id);
  sendJson(res, result.statusCode, result.payload);
}
