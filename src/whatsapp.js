import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = path.resolve(__dirname, '..', 'auth_info');

const MAX_RECONNECT_ATTEMPTS = 5;
const logger = pino({ level: 'silent' });

let sock = null;
let status = 'disconnected';
let qrDataUrl = null;
let connectedUser = null;
let lastError = null;
let shouldStayConnected = false;
let reconnectAttempts = 0;
let reconnectTimer = null;
let qrSeq = 0;

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

export function getStatus() {
  return {
    status,
    qr: qrDataUrl,
    user: connectedUser,
    ...(lastError ? { message: lastError } : {}),
  };
}

async function startSocket() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

  let version;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch (err) {
    console.warn('Could not fetch latest Baileys version, using default:', err.message);
  }

  const socketOptions = {
    auth: state,
    logger,
    ...(version ? { version } : {}),
  };

  sock = makeWASocket(socketOptions);

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      const currentSeq = ++qrSeq;
      try {
        const dataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 1 });
        if (currentSeq === qrSeq && shouldStayConnected && status !== 'connected') {
          qrDataUrl = dataUrl;
          status = 'qr_ready';
          lastError = null;
          reconnectAttempts = 0;
        }
      } catch (err) {
        lastError = `Failed to render QR code: ${err.message}`;
        status = 'error';
      }
    }

    if (connection === 'open') {
      qrSeq++;
      qrDataUrl = null;
      status = 'connected';
      lastError = null;
      reconnectAttempts = 0;
      connectedUser = sock?.user
        ? { id: sock.user.id, name: sock.user.name ?? null }
        : null;
      console.log('WhatsApp connected:', connectedUser?.id ?? 'unknown');
    }

    if (connection === 'close') {
      qrSeq++;
      sock = null;
      qrDataUrl = null;
      connectedUser = null;

      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const reasonMessage = lastDisconnect?.error?.message ?? 'Connection closed';

      if (statusCode === DisconnectReason.loggedOut) {
        shouldStayConnected = false;
        status = 'disconnected';
        lastError = 'Logged out from WhatsApp. Click Connect WhatsApp to pair again.';
        await fs.rm(AUTH_DIR, { recursive: true, force: true });
        return;
      }

      if (!shouldStayConnected) {
        status = 'disconnected';
        return;
      }

      const isRestartRequired = statusCode === DisconnectReason.restartRequired;
      if (isRestartRequired || reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        if (!isRestartRequired) {
          reconnectAttempts++;
        }
        status = 'connecting';
        lastError = null;
        clearReconnectTimer();
        reconnectTimer = setTimeout(() => {
          startSocket().catch((err) => {
            status = 'error';
            lastError = err.message;
            sock = null;
          });
        }, isRestartRequired ? 500 : 2000);
      } else {
        shouldStayConnected = false;
        status = 'error';
        lastError = `Disconnected: ${reasonMessage}`;
      }
    }
  });
}

export async function connectWhatsApp() {
  if (sock && (status === 'connecting' || status === 'qr_ready' || status === 'connected')) {
    return getStatus();
  }

  shouldStayConnected = true;
  reconnectAttempts = 0;
  status = 'connecting';
  qrDataUrl = null;
  connectedUser = null;
  lastError = null;
  clearReconnectTimer();

  try {
    await startSocket();
  } catch (err) {
    shouldStayConnected = false;
    status = 'error';
    lastError = err.message;
    sock = null;
  }

  return getStatus();
}

export async function shutdownWhatsApp() {
  shouldStayConnected = false;
  clearReconnectTimer();
  if (sock) {
    try {
      sock.end(new Error('Server shutting down'));
    } catch {
      // Ignore close errors during shutdown
    }
    sock = null;
  }
}

