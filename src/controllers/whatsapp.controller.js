import {
  connectWhatsApp,
  fetchChannelMessages,
  fetchGroupMessages,
  getStatus as getWhatsAppStatus,
  logoutWhatsApp,
  sendRecentChannelMessage,
} from '../services/whatsapp.service.js';
import { readJsonBody, sendJson } from '../utils/http.js';

export function getStatus(req, res) {
  sendJson(res, 200, getWhatsAppStatus());
}

export async function connect(req, res) {
  const state = await connectWhatsApp();
  const httpCode = state.status === 'error' ? 500 : 200;
  sendJson(res, httpCode, state);
}

export async function logout(req, res) {
  const state = await logoutWhatsApp();
  const httpCode = state.status === 'error' ? 500 : 200;
  sendJson(res, httpCode, state);
}

export async function getGroupMessages(req, res, searchParams) {
  const groupName = searchParams?.get('groupName') ?? '';
  const result = await fetchGroupMessages(groupName);
  sendJson(res, result.statusCode, result.payload);
}

export async function getChannelMessages(req, res, searchParams) {
  const channel = searchParams?.get('channel') ?? '';
  const count = searchParams?.get('count') ?? undefined;
  const result = await fetchChannelMessages(channel, count);
  sendJson(res, result.statusCode, result.payload);
}

export async function forwardChannelMessage(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: 'invalid_json', message: err.message });
    return;
  }

  const result = await sendRecentChannelMessage({
    channel: body.channel,
    recipient: body.recipient,
    recipientType: body.recipientType,
    messageText: body.messageText,
    channelName: body.channelName,
  });
  sendJson(res, result.statusCode, result.payload);
}
