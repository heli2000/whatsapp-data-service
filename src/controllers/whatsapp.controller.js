import {
  connectWhatsApp,
  fetchGroupMessages,
  getStatus as getWhatsAppStatus,
  logoutWhatsApp,
} from '../services/whatsapp.service.js';
import { sendJson } from '../utils/http.js';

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
