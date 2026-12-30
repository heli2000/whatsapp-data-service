import { isDatabaseConnected } from '../config/database.js';
import { config as appConfig } from '../config/env.js';
import {
  clearSeenMessagesForConfig,
  countSeenMessagesForConfig,
  deleteMessageReservation,
  getEnabledForwardConfigs,
  getForwardConfigByUserId,
  getRecentForwardedLogs,
  markMessagesAsBaseline,
  reserveMessageForProcessing,
  serializeForwardConfig,
  updateConfigRuntimeState,
  updateForwardedMessageResult,
  upsertForwardConfig,
} from '../models/forwardConfig.model.js';
import {
  fetchAllParticipatingGroups,
  fetchRawChannelMessages,
  isWhatsAppConnected,
  matchGroupFromList,
  resolveChannelInfo,
  sendTextToGroup,
  setConnectionOpenHandler,
  setIncomingChannelMessageHandler,
} from './whatsapp.service.js';

const BASELINE_FETCH_COUNT = 25;
const POLL_FETCH_COUNT = 10;
const RATE_LIMIT_BACKOFF_STEPS_MS = [
  2 * 60 * 1000,  // 2 minutes
  5 * 60 * 1000,  // 5 minutes
  10 * 60 * 1000, // 10 minutes
  15 * 60 * 1000, // 15 minutes
];

let pollTimer = null;
let isPolling = false;
let rateLimitLevel = 0;
let rateLimitUntil = 0;

function isRateLimitError(err) {
  const msg = String(err?.message ?? err?.output?.payload?.message ?? '');
  return err?.output?.statusCode === 429 || /rate[- ]?overlimit/i.test(msg);
}

function registerRateLimitBackoff(contextLabel) {
  const delayMs =
    RATE_LIMIT_BACKOFF_STEPS_MS[
      Math.min(rateLimitLevel, RATE_LIMIT_BACKOFF_STEPS_MS.length - 1)
    ];
  rateLimitLevel++;
  rateLimitUntil = Date.now() + delayMs;
  const retryAt = new Date(rateLimitUntil).toLocaleTimeString();
  console.warn(
    `[AutoForward] WhatsApp rate limit hit (${contextLabel}). Pausing polling for ${Math.round(delayMs / 60000)} min (until ${retryAt}).`
  );
  return delayMs;
}

function clearRateLimitBackoff() {
  rateLimitLevel = 0;
  rateLimitUntil = 0;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildBrandMatchRegex(target) {
  // Build a literal, case-insensitive, Unicode-safe regex that also tolerates
  // optional emoji variation selector (U+FE0F) and flexible spaces/newlines.
  const chars = Array.from(target);
  const patternParts = [];

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '\uFE0F') {
      continue;
    }
    if (/\s/.test(ch)) {
      while (i + 1 < chars.length && /\s/.test(chars[i + 1])) {
        i++;
      }
      patternParts.push('\\s+');
      continue;
    }
    const nextIsVariation = chars[i + 1] === '\uFE0F';
    patternParts.push(
      nextIsVariation ? `${escapeRegExp(ch)}\\uFE0F?` : escapeRegExp(ch)
    );
  }

  return new RegExp(patternParts.join(''), 'giu');
}

export function formatMessageWithBrand(
  text,
  brandTitle,
  brandPosition = 'top',
  currentBrandName = ''
) {
  const cleanText = String(text ?? '').trim();
  const cleanNewBrand = String(brandTitle ?? '').trim();
  const cleanCurrentBrand = String(currentBrandName ?? '').trim();

  if (!cleanNewBrand) {
    return cleanText;
  }
  if (!cleanText) {
    return cleanNewBrand;
  }

  if (cleanCurrentBrand) {
    // 1. Direct case-insensitive Unicode match (callback prevents $&/$1 substitution).
    const exactRegex = new RegExp(escapeRegExp(cleanCurrentBrand), 'giu');
    if (exactRegex.test(cleanText)) {
      return cleanText.replace(exactRegex, () => cleanNewBrand);
    }

    // 2. Flexible match handling emoji variation selector (U+FE0F) & whitespace differences.
    const flexibleRegex = buildBrandMatchRegex(cleanCurrentBrand);
    if (flexibleRegex.test(cleanText)) {
      return cleanText.replace(flexibleRegex, () => cleanNewBrand);
    }
  }

  // Fallback: if current brand name is not present in this message, place new brand at top/bottom.
  if (brandPosition === 'bottom') {
    return `${cleanText}\n\n${cleanNewBrand}`;
  }
  return `${cleanNewBrand}\n\n${cleanText}`;
}

function normalizeGroupNames(rawGroups) {
  let list = [];
  if (Array.isArray(rawGroups)) {
    list = rawGroups;
  } else if (typeof rawGroups === 'string') {
    list = rawGroups.split(/[,\n]+/);
  }

  const seen = new Set();
  const normalized = [];
  for (const item of list) {
    if (typeof item !== 'string') {
      continue;
    }
    const clean = item.trim().replace(/\s+/g, ' ');
    if (!clean) {
      continue;
    }
    const key = clean.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalized.push(clean.slice(0, 120));
  }
  return normalized;
}

function ensureDatabaseReady() {
  if (!isDatabaseConnected()) {
    return {
      statusCode: 503,
      payload: {
        error: 'database_unavailable',
        message:
          'Database is not connected. Check DATABASE_URL in .env and restart the server.',
      },
    };
  }
  return null;
}

async function resolveGroupsReport(groupNames, { forceRefresh = false } = {}) {
  const groups = await fetchAllParticipatingGroups({ forceRefresh });
  const resolved = [];
  const unresolved = [];

  for (const name of groupNames) {
    const match = matchGroupFromList(groups, name);
    if (match.ok) {
      resolved.push({ inputName: name, id: match.group.id, name: match.group.name });
    } else {
      unresolved.push({ inputName: name, error: match.error });
    }
  }

  return { resolved, unresolved };
}

async function forwardSingleMessageToConfig(configRow, message, preloadedGroups = null) {
  const serialized = serializeForwardConfig(configRow);
  if (!serialized || !serialized.isEnabled || serialized.groupNames.length === 0) {
    return { forwarded: false };
  }

  const reserved = await reserveMessageForProcessing(
    serialized.id,
    message.id,
    message.text
  );
  if (!reserved) {
    return { forwarded: false, skippedDuplicate: true };
  }

  const formattedText = formatMessageWithBrand(
    message.text,
    serialized.brandTitle,
    serialized.brandPosition,
    serialized.currentBrandName
  );

  let groups = preloadedGroups;
  if (!groups) {
    try {
      groups = await fetchAllParticipatingGroups();
    } catch (err) {
      // Release reservation so this message will be retried once rate-limit clears.
      await deleteMessageReservation(serialized.id, message.id).catch(() => {});
      throw err;
    }
  }
  const failedGroups = [];
  const sentGroupIds = new Set();
  let sentGroupCount = 0;

  for (const groupName of serialized.groupNames) {
    const match = matchGroupFromList(groups, groupName);
    if (!match.ok) {
      failedGroups.push(`${groupName}: ${match.error}`);
      continue;
    }
    if (sentGroupIds.has(match.group.id)) {
      continue;
    }
    try {
      await sendTextToGroup(match.group.id, formattedText);
      sentGroupIds.add(match.group.id);
      sentGroupCount++;
    } catch (err) {
      failedGroups.push(`${match.group.name}: ${err.message}`);
    }
  }

  await updateForwardedMessageResult(serialized.id, message.id, {
    sentGroupCount,
    failedGroups,
  });

  await updateConfigRuntimeState(serialized.id, {
    touchForwardedAt: sentGroupCount > 0,
    lastError: failedGroups.length > 0 ? failedGroups.join(' | ') : null,
  });

  console.log(
    `[AutoForward] Config #${serialized.id} message ${message.id}: sent to ${sentGroupCount}/${serialized.groupNames.length} group(s).`
  );

  return {
    forwarded: sentGroupCount > 0,
    sentGroupCount,
    failedGroups,
  };
}

async function handleIncomingChannelMessage(message) {
  if (!isDatabaseConnected() || !isWhatsAppConnected()) {
    return;
  }

  const configs = await getEnabledForwardConfigs();
  const matching = configs.filter((row) => row.channel_jid === message.channelJid);
  if (matching.length === 0) {
    return;
  }

  for (const row of matching) {
    try {
      await forwardSingleMessageToConfig(row, message);
    } catch (err) {
      if (isRateLimitError(err)) {
        registerRateLimitBackoff(`live forward config #${row.id}`);
      } else {
        console.error(
          `[AutoForward] Failed live forward for config #${row.id}:`,
          err.message
        );
      }
      await updateConfigRuntimeState(row.id, {
        lastError: err.message,
      }).catch(() => {});
    }
  }
}

async function ensureChannelResolved(configRow) {
  if (configRow.channel_jid) {
    return {
      ok: true,
      channelJid: configRow.channel_jid,
      channelName: configRow.channel_name || configRow.channel_input,
    };
  }

  const resolved = await resolveChannelInfo(configRow.channel_input);
  if (!resolved.ok) {
    return { ok: false, error: resolved.error };
  }

  await updateConfigRuntimeState(configRow.id, {
    channelJid: resolved.channel.id,
    channelName: resolved.channel.name,
  });

  return {
    ok: true,
    channelJid: resolved.channel.id,
    channelName: resolved.channel.name,
  };
}

async function checkSingleConfig(configRow, preloadedGroups = null) {
  if (!isWhatsAppConnected()) {
    return { checked: false, reason: 'WhatsApp is not connected.' };
  }

  const channelResult = await ensureChannelResolved(configRow);
  if (!channelResult.ok) {
    await updateConfigRuntimeState(configRow.id, {
      touchCheckedAt: true,
      lastError: channelResult.error,
    });
    return { checked: true, forwardedCount: 0, error: channelResult.error };
  }

  const seenCount = await countSeenMessagesForConfig(configRow.id);
  const fetchCount = seenCount === 0 ? BASELINE_FETCH_COUNT : POLL_FETCH_COUNT;

  let messages;
  try {
    messages = await fetchRawChannelMessages(
      channelResult.channelJid,
      fetchCount
    );
  } catch (err) {
    if (isRateLimitError(err)) {
      registerRateLimitBackoff(`config #${configRow.id} channel fetch`);
    }
    await updateConfigRuntimeState(configRow.id, {
      touchCheckedAt: true,
      lastError: `Failed to read channel messages: ${err.message}`,
    });
    return { checked: true, forwardedCount: 0, error: err.message };
  }

  clearRateLimitBackoff();

  if (seenCount === 0) {
    await markMessagesAsBaseline(configRow.id, messages);
    await updateConfigRuntimeState(configRow.id, {
      touchCheckedAt: true,
      lastError: null,
    });
    return {
      checked: true,
      baselined: true,
      baselineCount: messages.length,
      forwardedCount: 0,
    };
  }

  let forwardedCount = 0;
  let lastError = null;
  let groups = preloadedGroups;

  for (const message of messages) {
    // Groups are fetched lazily inside forwardSingleMessageToConfig ONLY for genuinely new messages.
    const result = await forwardSingleMessageToConfig(configRow, message, groups);
    if (result.forwarded) {
      forwardedCount++;
    }
    if (result.failedGroups?.length) {
      lastError = result.failedGroups.join(' | ');
    }
  }

  await updateConfigRuntimeState(configRow.id, {
    touchCheckedAt: true,
    ...(forwardedCount === 0 && !lastError ? { lastError: null } : {}),
  });

  return {
    checked: true,
    forwardedCount,
    ...(lastError ? { error: lastError } : {}),
  };
}

export async function pollAllEnabledConfigs() {
  if (isPolling || !isDatabaseConnected() || !isWhatsAppConnected()) {
    return;
  }

  if (rateLimitUntil > Date.now()) {
    return;
  }

  isPolling = true;
  try {
    const configs = await getEnabledForwardConfigs();
    if (configs.length === 0) {
      return;
    }

    for (const row of configs) {
      if (rateLimitUntil > Date.now()) {
        break;
      }
      try {
        await checkSingleConfig(row);
      } catch (err) {
        if (isRateLimitError(err)) {
          registerRateLimitBackoff(`config #${row.id}`);
          await updateConfigRuntimeState(row.id, {
            touchCheckedAt: true,
            lastError: 'WhatsApp rate limit reached. Auto-retrying shortly.',
          }).catch(() => {});
          break; // Stop checking remaining configs during rate-limit backoff.
        }
        console.error(`[AutoForward] Poll error for config #${row.id}:`, err.message);
        await updateConfigRuntimeState(row.id, {
          touchCheckedAt: true,
          lastError: err.message,
        }).catch(() => {});
      }
    }
  } finally {
    isPolling = false;
  }
}

export async function getUserForwardConfig(userId) {
  const dbError = ensureDatabaseReady();
  if (dbError) {
    return dbError;
  }

  const row = await getForwardConfigByUserId(userId);
  const logs = row ? await getRecentForwardedLogs(row.id, 10) : [];

  return {
    statusCode: 200,
    payload: {
      config: serializeForwardConfig(row),
      logs,
      whatsappConnected: isWhatsAppConnected(),
      pollIntervalSeconds: Math.round(appConfig.autoForwardPollMs / 1000),
    },
  };
}

export async function saveUserForwardConfig(userId, input = {}) {
  const dbError = ensureDatabaseReady();
  if (dbError) {
    return dbError;
  }

  const channelInput =
    typeof input.channelInput === 'string' ? input.channelInput.trim() : '';
  const groupNames = normalizeGroupNames(input.groupNames);
  const currentBrandName =
    typeof input.currentBrandName === 'string' ? input.currentBrandName.trim() : '';
  const brandTitle =
    typeof input.brandTitle === 'string' ? input.brandTitle.trim() : '';
  const brandPosition = input.brandPosition === 'bottom' ? 'bottom' : 'top';
  const isEnabled = input.isEnabled === undefined ? true : Boolean(input.isEnabled);

  if (!channelInput || channelInput.length > 500) {
    return {
      statusCode: 400,
      payload: {
        error: 'invalid_channel',
        message: 'Please enter a valid channel name, invite link, or @newsletter JID.',
      },
    };
  }

  if (groupNames.length === 0) {
    return {
      statusCode: 400,
      payload: {
        error: 'missing_groups',
        message: 'Please add at least one WhatsApp group name.',
      },
    };
  }

  if (!currentBrandName) {
    return {
      statusCode: 400,
      payload: {
        error: 'missing_current_brand_name',
        message: 'Current channel brand name is required.',
      },
    };
  }

  if (currentBrandName.length > 500) {
    return {
      statusCode: 400,
      payload: {
        error: 'invalid_current_brand_name',
        message: 'Current channel brand name must be 500 characters or fewer.',
      },
    };
  }

  if (!brandTitle) {
    return {
      statusCode: 400,
      payload: {
        error: 'missing_brand_title',
        message: 'New brand title name is required.',
      },
    };
  }

  if (brandTitle.length > 500) {
    return {
      statusCode: 400,
      payload: {
        error: 'invalid_brand_title',
        message: 'Brand title must be 500 characters or fewer.',
      },
    };
  }

  const existing = await getForwardConfigByUserId(userId);
  const channelChanged =
    !existing ||
    existing.channel_input.trim().toLowerCase() !== channelInput.toLowerCase();
  const reEnabled = Boolean(existing && !existing.is_enabled && isEnabled);

  let channelJid = channelChanged ? null : existing?.channel_jid ?? null;
  let channelName = channelChanged ? null : existing?.channel_name ?? null;
  const warnings = [];
  let groupCheck = null;

  if (isWhatsAppConnected()) {
    const resolvedChannel = await resolveChannelInfo(channelInput);
    if (resolvedChannel.ok) {
      channelJid = resolvedChannel.channel.id;
      channelName = resolvedChannel.channel.name;
    } else {
      warnings.push(resolvedChannel.error);
    }

    try {
      const report = await resolveGroupsReport(groupNames);
      groupCheck = {
        matched: report.resolved.map((item) => ({
          inputName: item.inputName,
          name: item.name,
        })),
        unmatched: report.unresolved,
      };
      for (const item of report.unresolved) {
        warnings.push(item.error);
      }
    } catch (err) {
      if (isRateLimitError(err)) {
        registerRateLimitBackoff('saving config');
        warnings.push(
          'Configuration saved. WhatsApp temporarily rate-limited group verification; groups will be matched automatically when the next message arrives.'
        );
      } else {
        warnings.push(`Could not verify groups right now: ${err.message}`);
      }
    }
  } else {
    warnings.push(
      'Configuration saved. Connect WhatsApp in the Connection tab to start auto-forwarding.'
    );
  }

  const savedRow = await upsertForwardConfig({
    userId,
    channelInput,
    channelJid,
    channelName,
    groupNames,
    currentBrandName,
    brandTitle,
    brandPosition,
    isEnabled,
  });

  if (channelChanged) {
    await clearSeenMessagesForConfig(savedRow.id);
  }

  if (isEnabled && channelJid && isWhatsAppConnected() && (channelChanged || reEnabled)) {
    try {
      const currentMessages = await fetchRawChannelMessages(
        channelJid,
        BASELINE_FETCH_COUNT
      );
      await markMessagesAsBaseline(savedRow.id, currentMessages);
      await updateConfigRuntimeState(savedRow.id, {
        touchCheckedAt: true,
        lastError: warnings.length > 0 ? warnings.join(' | ') : null,
      });
    } catch (err) {
      warnings.push(`Could not baseline existing channel messages: ${err.message}`);
    }
  } else if (warnings.length > 0) {
    await updateConfigRuntimeState(savedRow.id, {
      lastError: warnings.join(' | '),
    });
  }

  const refreshed = await getForwardConfigByUserId(userId);
  const logs = await getRecentForwardedLogs(savedRow.id, 10);

  return {
    statusCode: 200,
    payload: {
      message: isEnabled
        ? 'Configuration saved! New messages from this channel will be forwarded automatically.'
        : 'Configuration saved (auto-forwarding is paused).',
      config: serializeForwardConfig(refreshed),
      logs,
      warnings,
      groupCheck,
      whatsappConnected: isWhatsAppConnected(),
    },
  };
}

export async function triggerManualCheck(userId) {
  const dbError = ensureDatabaseReady();
  if (dbError) {
    return dbError;
  }

  if (!isWhatsAppConnected()) {
    return {
      statusCode: 409,
      payload: {
        error: 'not_connected',
        message: 'WhatsApp is not connected. Please connect first.',
      },
    };
  }

  const row = await getForwardConfigByUserId(userId);
  if (!row) {
    return {
      statusCode: 404,
      payload: {
        error: 'config_not_found',
        message: 'Please save your configuration first.',
      },
    };
  }

  const result = await checkSingleConfig(row);
  const refreshed = await getForwardConfigByUserId(userId);
  const logs = await getRecentForwardedLogs(row.id, 10);

  let message;
  if (result.baselined) {
    message = `Synced channel baseline (${result.baselineCount} existing message${result.baselineCount === 1 ? '' : 's'} marked as seen). Future new messages will forward automatically.`;
  } else if (result.forwardedCount > 0) {
    message = `Forwarded ${result.forwardedCount} new message${result.forwardedCount === 1 ? '' : 's'} to your groups.`;
  } else if (result.error) {
    message = result.error;
  } else {
    message = 'Checked channel — no new messages to forward right now.';
  }

  return {
    statusCode: 200,
    payload: {
      message,
      result,
      config: serializeForwardConfig(refreshed),
      logs,
      whatsappConnected: true,
    },
  };
}

export function startAutoForwarder() {
  setIncomingChannelMessageHandler(handleIncomingChannelMessage);
  setConnectionOpenHandler(() => {
    setTimeout(() => {
      pollAllEnabledConfigs().catch((err) => {
        console.error('[AutoForward] Initial sync error:', err.message);
      });
    }, 3000);
  });

  if (pollTimer) {
    clearInterval(pollTimer);
  }
  pollTimer = setInterval(() => {
    pollAllEnabledConfigs().catch((err) => {
      console.error('[AutoForward] Poll tick error:', err.message);
    });
  }, appConfig.autoForwardPollMs);

  console.log(
    `Auto-forwarder started (polling every ${Math.round(appConfig.autoForwardPollMs / 1000)}s when WhatsApp is connected).`
  );
}

export function stopAutoForwarder() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  setIncomingChannelMessageHandler(null);
  setConnectionOpenHandler(null);
}
