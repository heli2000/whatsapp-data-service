import fs from 'node:fs/promises';
import path from 'node:path';
import makeWASocket, {
  DisconnectReason,
  S_WHATSAPP_NET,
  fetchLatestBaileysVersion,
  getBinaryNodeChild,
  getBinaryNodeChildBuffer,
  getBinaryNodeChildren,
  isJidNewsletter,
  proto,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { config } from '../config/env.js';
import {
  clearContacts,
  getContacts,
  recordContactsFromMessages,
  upsertChats,
  upsertContacts,
} from '../models/contactStore.model.js';
import {
  addMessages,
  clearMessages,
  extractMessageText,
  getMessagesByChat,
  normalizeTimestampMs,
} from '../models/messageStore.model.js';
import {
  createInitialSessionState,
  serializeSessionState,
} from '../models/whatsappSession.model.js';
import { findLatestFinalResult } from '../utils/resultMatcher.js';

const logger = pino({ level: 'silent' });
const session = createInitialSessionState();

let sock = null;
let shouldStayConnected = false;
let reconnectAttempts = 0;
let reconnectTimer = null;
let qrSeq = 0;
let isLoggingOut = false;
let incomingChannelMessageHandler = null;
let connectionOpenHandler = null;

export function setIncomingChannelMessageHandler(handler) {
  incomingChannelMessageHandler = typeof handler === 'function' ? handler : null;
}

export function setConnectionOpenHandler(handler) {
  connectionOpenHandler = typeof handler === 'function' ? handler : null;
}

export function isWhatsAppConnected() {
  return Boolean(sock && session.status === 'connected');
}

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

const GROUP_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
let cachedGroups = null;
let cachedGroupsAt = 0;
let groupsFetchInFlight = null;

function clearGroupCache() {
  cachedGroups = null;
  cachedGroupsAt = 0;
  groupsFetchInFlight = null;
}

function isRateLimitError(err) {
  const msg = String(err?.message ?? err?.output?.payload?.message ?? '');
  return err?.output?.statusCode === 429 || /rate[- ]?overlimit/i.test(msg);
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

  sock.ev.on('messaging-history.set', ({ contacts, chats, messages }) => {
    if (Array.isArray(contacts) && contacts.length > 0) {
      upsertContacts(contacts);
    }
    if (Array.isArray(chats) && chats.length > 0) {
      upsertChats(chats);
    }
    if (Array.isArray(messages) && messages.length > 0) {
      addMessages(messages);
      recordContactsFromMessages(messages);
    }
  });

  sock.ev.on('contacts.upsert', (contacts) => {
    if (Array.isArray(contacts) && contacts.length > 0) {
      upsertContacts(contacts);
    }
  });

  sock.ev.on('contacts.update', (updates) => {
    if (Array.isArray(updates) && updates.length > 0) {
      upsertContacts(updates);
    }
  });

  sock.ev.on('chats.upsert', (chats) => {
    if (Array.isArray(chats) && chats.length > 0) {
      upsertChats(chats);
    }
  });

  sock.ev.on('chats.update', (updates) => {
    if (Array.isArray(updates) && updates.length > 0) {
      upsertChats(updates);
    }
  });

  sock.ev.on('messages.upsert', ({ messages }) => {
    if (Array.isArray(messages) && messages.length > 0) {
      addMessages(messages);
      recordContactsFromMessages(messages);

      if (incomingChannelMessageHandler) {
        for (const msg of messages) {
          const chatId = msg?.key?.remoteJid;
          const id = msg?.key?.id;
          if (!chatId || !id || !isJidNewsletter(chatId)) {
            continue;
          }
          const text = extractMessageText(msg.message);
          if (!text) {
            continue;
          }
          Promise.resolve(
            incomingChannelMessageHandler({
              channelJid: chatId,
              id,
              text,
              timestamp: new Date(normalizeTimestampMs(msg.messageTimestamp)).toISOString(),
            })
          ).catch((err) => {
            console.error('Incoming channel auto-forward handler error:', err.message);
          });
        }
      }
    }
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
      if (connectionOpenHandler) {
        Promise.resolve(connectionOpenHandler()).catch((err) => {
          console.error('Connection open handler error:', err.message);
        });
      }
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
        clearMessages();
        clearContacts();
        clearGroupCache();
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

export async function autoConnectIfSessionExists() {
  const credsPath = path.join(config.authDir, 'creds.json');
  let raw;
  try {
    raw = await fs.readFile(credsPath, 'utf8');
  } catch {
    return false;
  }

  let creds;
  try {
    creds = JSON.parse(raw);
  } catch {
    console.warn('Ignoring unreadable WhatsApp creds.json on startup.');
    return false;
  }

  if (!creds?.registered && !creds?.me?.id) {
    return false;
  }

  console.log('Saved WhatsApp session found. Reconnecting automatically...');
  await connectWhatsApp();
  return true;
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
    clearMessages();
    clearContacts();
    clearGroupCache();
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

export async function fetchGroupMessages(groupName) {
  const query = typeof groupName === 'string' ? groupName.trim() : '';
  if (!query) {
    return {
      ok: false,
      statusCode: 400,
      payload: {
        error: 'missing_group_name',
        message: 'Please enter a group name.',
      },
    };
  }

  if (!sock || session.status !== 'connected') {
    return {
      ok: false,
      statusCode: 409,
      payload: {
        error: 'not_connected',
        message: 'WhatsApp is not connected. Please connect first.',
      },
    };
  }

  const groups = await fetchAllParticipatingGroups();
  const lowerQuery = query.toLowerCase();

  let matches = groups.filter(
    (group) => (group.subject ?? '').trim().toLowerCase() === lowerQuery
  );

  if (matches.length === 0) {
    matches = groups.filter((group) =>
      (group.subject ?? '').toLowerCase().includes(lowerQuery)
    );
  }

  if (matches.length === 0) {
    return {
      ok: false,
      statusCode: 404,
      payload: {
        error: 'group_not_found',
        message: `No WhatsApp group found matching "${query}".`,
        availableGroups: groups
          .map((g) => g.subject)
          .filter(Boolean)
          .sort(),
      },
    };
  }

  if (matches.length > 1) {
    return {
      ok: false,
      statusCode: 409,
      payload: {
        error: 'multiple_matches',
        message: `Multiple groups match "${query}". Please enter a more specific name.`,
        matches: matches.map((g) => g.subject).filter(Boolean).sort(),
      },
    };
  }

  const group = matches[0];
  const messages = getMessagesByChat(group.id);

  return {
    ok: true,
    statusCode: 200,
    payload: {
      group: {
        id: group.id,
        name: group.subject,
        participantCount: Array.isArray(group.participants) ? group.participants.length : 0,
      },
      messageCount: messages.length,
      messages,
      ...(messages.length === 0
        ? {
            message:
              'Group found, but no synced or new messages have been received yet in this session.',
          }
        : {
            message: `Fetched ${messages.length} message${messages.length === 1 ? '' : 's'} from "${group.subject}".`,
          }),
    },
  };
}

const DEFAULT_CHANNEL_MESSAGE_COUNT = 50;
const MAX_CHANNEL_MESSAGE_COUNT = 100;
const CHANNEL_FETCH_TIMEOUT_MS = 15000;
const NEWSLETTER_SUBSCRIBED_QUERY_ID = '6388546374527196';
const NEWSLETTER_SUBSCRIBED_DATA_PATH = 'xwa2_newsletter_subscribed';

function extractTextField(value) {
  if (typeof value === 'string') {
    return value;
  }
  if (value && typeof value.text === 'string') {
    return value.text;
  }
  return null;
}

function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function getChannelNameFromMetadata(metadata) {
  return (
    extractTextField(metadata?.thread_metadata?.name) ??
    extractTextField(metadata?.name) ??
    metadata?.id ??
    ''
  );
}

const CHANNEL_INVITE_CODE_RE = /^[A-Za-z0-9_-]{18,}$/;

function parseChannelInput(rawInput) {
  const trimmed = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!trimmed) {
    return { status: 'missing' };
  }

  if (isJidNewsletter(trimmed)) {
    return { status: 'ok', type: 'jid', key: trimmed };
  }

  const urlMatch = trimmed.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
  if (urlMatch) {
    return { status: 'ok', type: 'invite', key: urlMatch[1] };
  }

  if (CHANNEL_INVITE_CODE_RE.test(trimmed)) {
    return { status: 'ok', type: 'invite', key: trimmed, allowNameFallback: true };
  }

  return { status: 'ok', type: 'name', key: trimmed };
}

async function fetchSubscribedChannels() {
  const result = await sock.query(
    {
      tag: 'iq',
      attrs: {
        id: sock.generateMessageTag(),
        type: 'get',
        to: S_WHATSAPP_NET,
        xmlns: 'w:mex',
      },
      content: [
        {
          tag: 'query',
          attrs: { query_id: NEWSLETTER_SUBSCRIBED_QUERY_ID },
          content: Buffer.from(JSON.stringify({ variables: {} }), 'utf-8'),
        },
      ],
    },
    CHANNEL_FETCH_TIMEOUT_MS
  );

  const resultNode = getBinaryNodeChild(result, 'result');
  if (!resultNode?.content) {
    throw new Error('Unexpected response while fetching followed channels.');
  }

  const payload = JSON.parse(resultNode.content.toString('utf-8'));
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    const errorMsg = payload.errors
      .map((err) => err?.message || 'Unknown error')
      .join(', ');
    throw new Error(`GraphQL error: ${errorMsg}`);
  }

  const list = payload?.data?.[NEWSLETTER_SUBSCRIBED_DATA_PATH];
  if (!Array.isArray(list)) {
    throw new Error('WhatsApp returned an unexpected channel list format.');
  }

  return list.filter((entry) => entry && typeof entry.id === 'string');
}

async function resolveChannelByName(query) {
  let channels;
  try {
    channels = await fetchSubscribedChannels();
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      payload: {
        error: 'channel_list_failed',
        message: `Could not fetch your followed channels to search by name: ${err.message}. Try pasting the channel invite link instead.`,
      },
    };
  }

  const normalizedQuery = normalizeSearchText(query);
  const withNames = channels.map((metadata) => ({
    metadata,
    name: getChannelNameFromMetadata(metadata),
  }));

  let matches = withNames.filter(
    (item) => normalizeSearchText(item.name) === normalizedQuery
  );

  if (matches.length === 0) {
    matches = withNames.filter((item) =>
      normalizeSearchText(item.name).includes(normalizedQuery)
    );
  }

  if (matches.length === 0) {
    return {
      ok: false,
      statusCode: 404,
      payload: {
        error: 'channel_not_found',
        message: `No followed WhatsApp channel found matching "${query}".`,
        availableChannels: withNames
          .map((item) => item.name)
          .filter(Boolean)
          .sort()
          .slice(0, 20),
      },
    };
  }

  if (matches.length > 1) {
    return {
      ok: false,
      statusCode: 409,
      payload: {
        error: 'multiple_matches',
        message: `Multiple followed channels match "${query}". Please enter a more specific name.`,
        matches: matches
          .map((item) => item.name)
          .filter(Boolean)
          .sort(),
      },
    };
  }

  return { ok: true, metadata: matches[0].metadata };
}

function clampChannelCount(rawCount) {
  const parsed = Number.parseInt(String(rawCount ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_CHANNEL_MESSAGE_COUNT;
  }
  return Math.min(parsed, MAX_CHANNEL_MESSAGE_COUNT);
}

async function queryNewsletterMessages(jid, count) {
  return sock.query(
    {
      tag: 'iq',
      attrs: {
        id: sock.generateMessageTag(),
        type: 'get',
        xmlns: 'newsletter',
        to: S_WHATSAPP_NET,
      },
      content: [
        {
          tag: 'messages',
          attrs: {
            type: 'jid',
            jid,
            count: String(count),
          },
        },
      ],
    },
    CHANNEL_FETCH_TIMEOUT_MS
  );
}

function parseNewsletterMessages(responseNode, channelName) {
  const containerNode =
    getBinaryNodeChild(responseNode, 'messages') ??
    getBinaryNodeChild(responseNode, 'message_updates') ??
    responseNode;
  const messageNodes = getBinaryNodeChildren(containerNode, 'message');
  const messages = [];

  for (const node of messageNodes) {
    const attrs = node.attrs ?? {};
    const plaintextBuffer = getBinaryNodeChildBuffer(node, 'plaintext');
    if (!plaintextBuffer || plaintextBuffer.length === 0) {
      continue;
    }

    let decoded;
    try {
      decoded = proto.Message.decode(plaintextBuffer);
    } catch {
      continue;
    }

    const text = extractMessageText(decoded);
    if (!text) {
      continue;
    }

    const id = attrs.id || attrs.server_id;
    if (!id) {
      continue;
    }

    const timestampMs = normalizeTimestampMs(attrs.t);
    const viewsNode = getBinaryNodeChild(node, 'views_count');
    const rawViews = viewsNode?.attrs?.count;
    const viewsCount = rawViews != null && Number.isFinite(Number(rawViews))
      ? Number(rawViews)
      : null;

    messages.push({
      id,
      ...(attrs.server_id ? { serverId: attrs.server_id } : {}),
      sender: channelName,
      fromMe: false,
      text,
      timestamp: new Date(timestampMs).toISOString(),
      ...(viewsCount !== null ? { viewsCount } : {}),
      timestampMs,
    });
  }

  return messages
    .sort((a, b) => a.timestampMs - b.timestampMs)
    .map(({ timestampMs, ...publicFields }) => publicFields);
}

export async function fetchChannelMessages(channelInput, rawCount) {
  const parsed = parseChannelInput(channelInput);
  if (parsed.status === 'missing') {
    return {
      ok: false,
      statusCode: 400,
      payload: {
        error: 'missing_channel',
        message: 'Please enter a followed channel name, invite link, invite code, or @newsletter JID.',
      },
    };
  }

  if (!sock || session.status !== 'connected') {
    return {
      ok: false,
      statusCode: 409,
      payload: {
        error: 'not_connected',
        message: 'WhatsApp is not connected. Please connect first.',
      },
    };
  }

  const count = clampChannelCount(rawCount);

  let metadata;
  if (parsed.type === 'name') {
    const resolved = await resolveChannelByName(parsed.key);
    if (!resolved.ok) {
      return resolved;
    }
    metadata = resolved.metadata;
  } else {
    try {
      metadata = await sock.newsletterMetadata(parsed.type, parsed.key);
    } catch (err) {
      if (parsed.allowNameFallback) {
        const resolved = await resolveChannelByName(parsed.key);
        if (resolved.ok) {
          metadata = resolved.metadata;
        } else {
          return resolved;
        }
      } else {
        return {
          ok: false,
          statusCode: 404,
          payload: {
            error: 'channel_lookup_failed',
            message: `Could not find WhatsApp channel for "${parsed.key}". Make sure the invite link, invite code, or @newsletter JID is valid. (${err.message})`,
          },
        };
      }
    }
  }

  if (!metadata?.id) {
    return {
      ok: false,
      statusCode: 404,
      payload: {
        error: 'channel_not_found',
        message: `No WhatsApp channel found for "${parsed.key}".`,
      },
    };
  }

  const channelName = getChannelNameFromMetadata(metadata) || metadata.id;
  const description =
    extractTextField(metadata.thread_metadata?.description) ??
    extractTextField(metadata.description) ??
    null;
  const subscriberCount =
    Number(metadata.thread_metadata?.subscribers_count ?? metadata.subscribers ?? 0) || 0;
  const invite = metadata.thread_metadata?.invite ?? metadata.invite ?? null;

  let messages;
  try {
    const responseNode = await queryNewsletterMessages(metadata.id, count);
    messages = parseNewsletterMessages(responseNode, channelName);
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      payload: {
        error: 'channel_fetch_failed',
        message: `Failed to fetch messages from "${channelName}": ${err.message}`,
      },
    };
  }

  if (messages.length === 0) {
    messages = getMessagesByChat(metadata.id).slice(-count);
  }

  const latestFinalResult = findLatestFinalResult(messages);
  const filteredMessages = latestFinalResult ? [latestFinalResult] : [];

  return {
    ok: true,
    statusCode: 200,
    payload: {
      channel: {
        id: metadata.id,
        name: channelName,
        description,
        subscriberCount,
        invite,
      },
      matchedDate: latestFinalResult?.resultDate ?? null,
      scannedCount: messages.length,
      messageCount: filteredMessages.length,
      messages: filteredMessages,
      ...(filteredMessages.length === 0
        ? {
            message:
              messages.length === 0
                ? `Channel "${channelName}" found, but no text/media messages were returned.`
                : `No final result message found in the latest ${messages.length} messages from "${channelName}".`,
          }
        : {
            message: `Found latest final result (${latestFinalResult.resultDate}) from channel "${channelName}".`,
          }),
    },
  };
}

function normalizePhoneDigits(rawInput) {
  if (!/^\+?[\d\s()-]{8,20}$/.test(rawInput)) {
    return null;
  }
  const digits = rawInput.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return null;
  }
  return digits;
}

function deduplicateContactMatches(matches) {
  const byKey = new Map();
  for (const match of matches) {
    const key = match.phoneNumber || match.name.toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, match);
      continue;
    }
    if (
      existing.id.endsWith('@lid') &&
      match.id.endsWith('@s.whatsapp.net')
    ) {
      byKey.set(key, match);
    }
  }
  return [...byKey.values()];
}

async function resolveRecipient(recipientInput, rawType = 'auto') {
  const query = typeof recipientInput === 'string' ? recipientInput.trim() : '';
  if (!query) {
    return {
      ok: false,
      statusCode: 400,
      payload: {
        error: 'missing_recipient',
        message: 'Please enter a group name, person name, or phone number.',
      },
    };
  }

  const recipientType = ['auto', 'group', 'person'].includes(rawType)
    ? rawType
    : 'auto';

  if (recipientType !== 'group') {
    const phoneDigits = normalizePhoneDigits(query);
    if (phoneDigits) {
      try {
        const lookup = await sock.onWhatsApp(phoneDigits);
        const match = Array.isArray(lookup)
          ? lookup.find((entry) => entry?.exists && entry?.jid)
          : null;
        if (match) {
          return {
            ok: true,
            recipient: {
              id: match.jid,
              name: query,
              type: 'person',
            },
          };
        }
        return {
          ok: false,
          statusCode: 404,
          payload: {
            error: 'recipient_not_found',
            message: `Phone number "${query}" was not found on WhatsApp. Include the country code (e.g. 919876543210).`,
          },
        };
      } catch (err) {
        return {
          ok: false,
          statusCode: 502,
          payload: {
            error: 'recipient_lookup_failed',
            message: `Failed to verify phone number "${query}": ${err.message}`,
          },
        };
      }
    }
  }

  const candidates = [];
  let availableGroups = [];
  let availableContacts = [];

  if (recipientType === 'auto' || recipientType === 'group') {
    const groups = await fetchAllParticipatingGroups();
    availableGroups = groups
      .map((g) => g.subject)
      .filter(Boolean)
      .sort();

    for (const group of groups) {
      const subject = (group.subject ?? '').trim();
      if (!subject || !group.id) {
        continue;
      }
      candidates.push({
        id: group.id,
        name: subject,
        type: 'group',
        searchNames: [subject.toLowerCase()],
      });
    }
  }

  if (recipientType === 'auto' || recipientType === 'person') {
    const contacts = getContacts();
    availableContacts = [...new Set(contacts.map((c) => c.name))].sort();
    for (const contact of contacts) {
      candidates.push({
        id: contact.id,
        name: contact.name,
        type: 'person',
        phoneNumber: contact.phoneNumber,
        searchNames: contact.searchNames,
      });
    }
  }

  const lowerQuery = query.toLowerCase();
  let matches = candidates.filter((c) => c.searchNames.includes(lowerQuery));
  if (matches.length === 0) {
    matches = candidates.filter((c) =>
      c.searchNames.some((name) => name.includes(lowerQuery))
    );
  }

  const groupMatches = matches.filter((m) => m.type === 'group');
  const personMatches = deduplicateContactMatches(
    matches.filter((m) => m.type === 'person')
  );
  const resolvedMatches = [...groupMatches, ...personMatches];

  if (resolvedMatches.length === 0) {
    const hints = [];
    if (recipientType !== 'group' && availableContacts.length === 0) {
      hints.push(
        'No contacts have synced yet in this session — you can also enter a phone number with country code (e.g. 919876543210).'
      );
    }
    return {
      ok: false,
      statusCode: 404,
      payload: {
        error: 'recipient_not_found',
        message: `No matching ${recipientType === 'auto' ? 'group or person' : recipientType} found for "${query}".${hints.length ? ` ${hints.join(' ')}` : ''}`,
        ...(availableGroups.length > 0 ? { availableGroups: availableGroups.slice(0, 10) } : {}),
        ...(availableContacts.length > 0 ? { availableContacts: availableContacts.slice(0, 10) } : {}),
      },
    };
  }

  if (resolvedMatches.length > 1) {
    return {
      ok: false,
      statusCode: 409,
      payload: {
        error: 'multiple_matches',
        message: `Multiple recipients match "${query}". Please enter a more specific name or select Group/Person.`,
        matches: resolvedMatches.slice(0, 10).map((m) => ({
          id: m.id,
          name: m.name,
          type: m.type,
        })),
      },
    };
  }

  const selected = resolvedMatches[0];
  return {
    ok: true,
    recipient: {
      id: selected.id,
      name: selected.name,
      type: selected.type,
    },
  };
}

export async function sendRecentChannelMessage({
  channel,
  recipient,
  recipientType = 'auto',
  messageText,
  channelName,
} = {}) {
  if (!sock || session.status !== 'connected') {
    return {
      ok: false,
      statusCode: 409,
      payload: {
        error: 'not_connected',
        message: 'WhatsApp is not connected. Please connect first.',
      },
    };
  }

  let textToSend = typeof messageText === 'string' ? messageText.trim() : '';
  let resolvedChannelName =
    typeof channelName === 'string' && channelName.trim()
      ? channelName.trim()
      : null;

  if (!textToSend) {
    const fetchResult = await fetchChannelMessages(channel, DEFAULT_CHANNEL_MESSAGE_COUNT);
    if (!fetchResult.ok) {
      return fetchResult;
    }

    const channelMessages = fetchResult.payload.messages ?? [];
    if (channelMessages.length === 0) {
      return {
        ok: false,
        statusCode: 404,
        payload: {
          error: 'no_channel_messages',
          message:
            fetchResult.payload.message ||
            `No final result message found in channel "${fetchResult.payload.channel.name}" to send.`,
        },
      };
    }

    textToSend = channelMessages[channelMessages.length - 1].text;
    resolvedChannelName = fetchResult.payload.channel.name;
  }

  const targetResult = await resolveRecipient(recipient, recipientType);
  if (!targetResult.ok) {
    return targetResult;
  }

  try {
    const sent = await sock.sendMessage(targetResult.recipient.id, {
      text: textToSend,
    });

    return {
      ok: true,
      statusCode: 200,
      payload: {
        recipient: targetResult.recipient,
        sentMessage: {
          id: sent?.key?.id ?? null,
          text: textToSend,
          channelName: resolvedChannelName,
        },
        message: `Sent latest message${resolvedChannelName ? ` from "${resolvedChannelName}"` : ''} to ${targetResult.recipient.type} "${targetResult.recipient.name}".`,
      },
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      payload: {
        error: 'send_failed',
        message: `Failed to send message to "${targetResult.recipient.name}": ${err.message}`,
      },
    };
  }
}

export async function resolveChannelInfo(channelInput) {
  const parsed = parseChannelInput(channelInput);
  if (parsed.status === 'missing') {
    return {
      ok: false,
      error: 'Please enter a followed channel name, invite link, invite code, or @newsletter JID.',
    };
  }

  if (!sock || session.status !== 'connected') {
    return {
      ok: false,
      error: 'WhatsApp is not connected.',
    };
  }

  let metadata;
  if (parsed.type === 'name') {
    const resolved = await resolveChannelByName(parsed.key);
    if (!resolved.ok) {
      return {
        ok: false,
        error: resolved.payload?.message || `Channel "${parsed.key}" not found.`,
      };
    }
    metadata = resolved.metadata;
  } else {
    try {
      metadata = await sock.newsletterMetadata(parsed.type, parsed.key);
    } catch (err) {
      if (parsed.allowNameFallback) {
        const resolved = await resolveChannelByName(parsed.key);
        if (resolved.ok) {
          metadata = resolved.metadata;
        } else {
          return {
            ok: false,
            error: resolved.payload?.message || err.message,
          };
        }
      } else {
        return {
          ok: false,
          error: `Could not find channel "${parsed.key}": ${err.message}`,
        };
      }
    }
  }

  if (!metadata?.id) {
    return {
      ok: false,
      error: `No WhatsApp channel found for "${parsed.key}".`,
    };
  }

  return {
    ok: true,
    channel: {
      id: metadata.id,
      name: getChannelNameFromMetadata(metadata) || metadata.id,
    },
  };
}

export async function fetchRawChannelMessages(channelJid, rawCount = 20) {
  if (!sock || session.status !== 'connected') {
    throw new Error('WhatsApp is not connected.');
  }

  const count = clampChannelCount(rawCount);
  const responseNode = await queryNewsletterMessages(channelJid, count);
  const parsedMessages = parseNewsletterMessages(responseNode, channelJid);

  if (parsedMessages.length > 0) {
    return parsedMessages;
  }

  return getMessagesByChat(channelJid).slice(-count);
}

export async function fetchAllParticipatingGroups({ forceRefresh = false } = {}) {
  if (!sock || session.status !== 'connected') {
    return [];
  }

  const now = Date.now();
  const cacheIsFresh =
    Array.isArray(cachedGroups) && now - cachedGroupsAt < GROUP_CACHE_TTL_MS;

  if (!forceRefresh && cacheIsFresh) {
    return cachedGroups;
  }

  if (groupsFetchInFlight) {
    return groupsFetchInFlight;
  }

  groupsFetchInFlight = (async () => {
    try {
      const allGroupsMap = await sock.groupFetchAllParticipating();
      const list = Object.values(allGroupsMap ?? {}).filter(
        (group) => group?.id && group?.subject
      );
      cachedGroups = list;
      cachedGroupsAt = Date.now();
      return list;
    } catch (err) {
      // If WhatsApp rate-limits us and we already have a cached group list, reuse it gracefully.
      if (isRateLimitError(err) && Array.isArray(cachedGroups)) {
        console.warn('WhatsApp group fetch rate-limited; reusing cached group list.');
        return cachedGroups;
      }
      throw err;
    } finally {
      groupsFetchInFlight = null;
    }
  })();

  return groupsFetchInFlight;
}

export function matchGroupFromList(groups, groupName) {
  const query = typeof groupName === 'string' ? groupName.trim().toLowerCase() : '';
  if (!query) {
    return { ok: false, error: 'Empty group name.' };
  }

  let matches = groups.filter(
    (group) => (group.subject ?? '').trim().toLowerCase() === query
  );
  if (matches.length === 0) {
    matches = groups.filter((group) =>
      (group.subject ?? '').toLowerCase().includes(query)
    );
  }

  if (matches.length === 0) {
    return { ok: false, error: `Group "${groupName}" not found.` };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      error: `Multiple groups match "${groupName}" (${matches.map((g) => g.subject).slice(0, 3).join(', ')}).`,
    };
  }

  return {
    ok: true,
    group: {
      id: matches[0].id,
      name: matches[0].subject,
    },
  };
}

export async function sendTextToGroup(groupId, text) {
  if (!sock || session.status !== 'connected') {
    throw new Error('WhatsApp is not connected.');
  }
  return sock.sendMessage(groupId, { text });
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

