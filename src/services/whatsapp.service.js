import fs from 'node:fs/promises';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { config } from '../config/env.js';
import {
  createInitialSessionState,
  serializeSessionState,
} from '../models/whatsappSession.model.js';

const logger = pino({ level: 'silent' });
const session = createInitialSessionState();

let sock = null;
let shouldStayConnected = false;
let reconnectAttempts = 0;
let reconnectTimer = null;
let qrSeq = 0;
let isLoggingOut = false;

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

async function clearAuthDir() {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await fs.rm(config.authDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 150,
      });
      return;
    } catch (err) {
      const retryable = ['ENOTEMPTY', 'EBUSY', 'EPERM'].includes(err.code);
      if (!retryable || attempt === 5) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

function resetSessionFields(status = 'disconnected', lastError = null) {
  session.status = status;
  session.qr = null;
  session.user = null;
  session.lastError = lastError;
}

export function getStatus() {
  return serializeSessionState(session);
}

async function startSocket() {
  const { state, saveCreds } = await useMultiFileAuthState(config.authDir);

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

  sock.ev.on('creds.update', () => {
    if (isLoggingOut || !shouldStayConnected) {
      return;
    }
    return saveCreds();
  });

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      const currentSeq = ++qrSeq;
      try {
        const dataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 1 });
        if (currentSeq === qrSeq && shouldStayConnected && session.status !== 'connected') {
          session.qr = dataUrl;
          session.status = 'qr_ready';
          session.lastError = null;
          reconnectAttempts = 0;
        }
      } catch (err) {
        session.lastError = `Failed to render QR code: ${err.message}`;
        session.status = 'error';
      }
    }

    if (connection === 'open') {
      qrSeq++;
      session.qr = null;
      session.status = 'connected';
      session.lastError = null;
      reconnectAttempts = 0;
      session.user = sock?.user
        ? { id: sock.user.id, name: sock.user.name ?? null }
        : null;
      console.log('WhatsApp connected:', session.user?.id ?? 'unknown');
    }

    if (connection === 'close') {
      qrSeq++;
      sock = null;
      session.qr = null;
      session.user = null;

      if (isLoggingOut) {
        return;
      }

      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const reasonMessage = lastDisconnect?.error?.message ?? 'Connection closed';

      if (statusCode === DisconnectReason.loggedOut) {
        shouldStayConnected = false;
        resetSessionFields(
          'disconnected',
          'Logged out from WhatsApp. Click Connect WhatsApp to pair again.'
        );
        await clearAuthDir();
        return;
      }

      if (!shouldStayConnected) {
        session.status = 'disconnected';
        return;
      }

      const isRestartRequired = statusCode === DisconnectReason.restartRequired;
      if (isRestartRequired || reconnectAttempts < config.maxReconnectAttempts) {
        if (!isRestartRequired) {
          reconnectAttempts++;
        }
        session.status = 'connecting';
        session.lastError = null;
        clearReconnectTimer();
        reconnectTimer = setTimeout(() => {
          startSocket().catch((err) => {
            session.status = 'error';
            session.lastError = err.message;
            sock = null;
          });
        }, isRestartRequired ? 500 : 2000);
      } else {
        shouldStayConnected = false;
        session.status = 'error';
        session.lastError = `Disconnected: ${reasonMessage}`;
      }
    }
  });
}

export async function connectWhatsApp() {
  if (
    sock &&
    (session.status === 'connecting' ||
      session.status === 'qr_ready' ||
      session.status === 'connected')
  ) {
    return getStatus();
  }

  shouldStayConnected = true;
  reconnectAttempts = 0;
  resetSessionFields('connecting', null);
  clearReconnectTimer();

  try {
    await startSocket();
  } catch (err) {
    shouldStayConnected = false;
    resetSessionFields('error', err.message);
    sock = null;
  }

  return getStatus();
}

export async function logoutWhatsApp() {
  isLoggingOut = true;
  shouldStayConnected = false;
  reconnectAttempts = 0;
  clearReconnectTimer();
  qrSeq++;

  const activeSock = sock;
  const wasConnected = session.status === 'connected';
  sock = null;
  resetSessionFields(session.status, null);

  try {
    if (activeSock) {
      activeSock.ev.removeAllListeners('creds.update');
      if (wasConnected) {
        try {
          await activeSock.logout();
        } catch (err) {
          console.warn('WhatsApp logout request failed, closing socket:', err.message);
        }
      }
      try {
        activeSock.end(new Error('User logged out'));
      } catch {
        // Ignore close errors during logout
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    await clearAuthDir();
    resetSessionFields('disconnected', null);
    return {
      ...getStatus(),
      message: 'Logged out from WhatsApp.',
    };
  } catch (err) {
    resetSessionFields('error', `Failed to log out: ${err.message}`);
    return getStatus();
  } finally {
    isLoggingOut = false;
  }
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

