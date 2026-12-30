import { getPool } from '../config/database.js';

function parseJsonArray(raw) {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function serializeForwardConfig(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    userId: row.user_id,
    channelInput: row.channel_input,
    channelJid: row.channel_jid || null,
    channelName: row.channel_name || null,
    groupNames: parseJsonArray(row.group_names_json),
    currentBrandName: row.current_brand_name || '',
    brandTitle: row.brand_title || '',
    brandPosition: row.brand_position === 'bottom' ? 'bottom' : 'top',
    isEnabled: Boolean(row.is_enabled),
    lastCheckedAt: row.last_checked_at
      ? new Date(row.last_checked_at).toISOString()
      : null,
    lastForwardedAt: row.last_forwarded_at
      ? new Date(row.last_forwarded_at).toISOString()
      : null,
    lastError: row.last_error || null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export function serializeForwardedLog(row) {
  return {
    id: row.id,
    messageId: row.message_id,
    messagePreview: row.message_preview || '',
    sentGroupCount: Number(row.sent_group_count || 0),
    failedGroups: parseJsonArray(row.failed_groups_json),
    forwardedAt: row.forwarded_at
      ? new Date(row.forwarded_at).toISOString()
      : null,
  };
}

export async function getForwardConfigByUserId(userId) {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT *
     FROM forward_configs
     WHERE user_id = ?
     LIMIT 1`,
    [userId]
  );
  return rows[0] ?? null;
}

export async function getEnabledForwardConfigs() {
  const pool = getPool();
  const [rows] = await pool.query(
    `SELECT *
     FROM forward_configs
     WHERE is_enabled = 1
     ORDER BY id ASC`
  );
  return rows;
}

export async function upsertForwardConfig({
  userId,
  channelInput,
  channelJid = null,
  channelName = null,
  groupNames,
  currentBrandName,
  brandTitle,
  brandPosition,
  isEnabled,
}) {
  const pool = getPool();
  const groupsJson = JSON.stringify(groupNames);
  const enabledFlag = isEnabled ? 1 : 0;

  await pool.execute(
    `INSERT INTO forward_configs
       (user_id, channel_input, channel_jid, channel_name, group_names_json, current_brand_name, brand_title, brand_position, is_enabled, last_error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
     ON DUPLICATE KEY UPDATE
       channel_input = VALUES(channel_input),
       channel_jid = VALUES(channel_jid),
       channel_name = VALUES(channel_name),
       group_names_json = VALUES(group_names_json),
       current_brand_name = VALUES(current_brand_name),
       brand_title = VALUES(brand_title),
       brand_position = VALUES(brand_position),
       is_enabled = VALUES(is_enabled),
       last_error = NULL,
       updated_at = UTC_TIMESTAMP()`,
    [
      userId,
      channelInput,
      channelJid,
      channelName,
      groupsJson,
      currentBrandName,
      brandTitle,
      brandPosition,
      enabledFlag,
    ]
  );

  return getForwardConfigByUserId(userId);
}

export async function updateConfigRuntimeState(configId, updates = {}) {
  const fields = [];
  const params = [];

  if (Object.prototype.hasOwnProperty.call(updates, 'channelJid')) {
    fields.push('channel_jid = ?');
    params.push(updates.channelJid);
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'channelName')) {
    fields.push('channel_name = ?');
    params.push(updates.channelName);
  }
  if (updates.touchCheckedAt) {
    fields.push('last_checked_at = UTC_TIMESTAMP()');
  }
  if (updates.touchForwardedAt) {
    fields.push('last_forwarded_at = UTC_TIMESTAMP()');
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'lastError')) {
    fields.push('last_error = ?');
    params.push(updates.lastError ? String(updates.lastError).slice(0, 500) : null);
  }

  if (fields.length === 0) {
    return;
  }

  const pool = getPool();
  params.push(configId);
  await pool.execute(
    `UPDATE forward_configs SET ${fields.join(', ')} WHERE id = ?`,
    params
  );
}

export async function countSeenMessagesForConfig(configId) {
  const pool = getPool();
  const [rows] = await pool.execute(
    'SELECT COUNT(*) AS total FROM forwarded_channel_messages WHERE config_id = ?',
    [configId]
  );
  return Number(rows[0]?.total ?? 0);
}

export async function clearSeenMessagesForConfig(configId) {
  const pool = getPool();
  await pool.execute(
    'DELETE FROM forwarded_channel_messages WHERE config_id = ?',
    [configId]
  );
}

export async function reserveMessageForProcessing(configId, messageId, messagePreview = '') {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT IGNORE INTO forwarded_channel_messages
       (config_id, message_id, message_preview, sent_group_count, is_baseline, forwarded_at)
     VALUES (?, ?, ?, 0, 0, UTC_TIMESTAMP())`,
    [configId, messageId, String(messagePreview ?? '').slice(0, 300)]
  );
  return result.affectedRows === 1;
}

export async function markMessagesAsBaseline(configId, messages = []) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return;
  }
  const pool = getPool();
  const values = messages
    .filter((msg) => msg && msg.id)
    .map((msg) => [
      configId,
      String(msg.id).slice(0, 190),
      String(msg.text ?? '').slice(0, 300),
      0,
      1,
    ]);

  if (values.length === 0) {
    return;
  }

  await pool.query(
    `INSERT IGNORE INTO forwarded_channel_messages
       (config_id, message_id, message_preview, sent_group_count, is_baseline)
     VALUES ?`,
    [values]
  );
}

export async function updateForwardedMessageResult(
  configId,
  messageId,
  { sentGroupCount, failedGroups = [] }
) {
  const pool = getPool();
  await pool.execute(
    `UPDATE forwarded_channel_messages
     SET sent_group_count = ?, failed_groups_json = ?, forwarded_at = UTC_TIMESTAMP()
     WHERE config_id = ? AND message_id = ?`,
    [
      sentGroupCount,
      failedGroups.length > 0 ? JSON.stringify(failedGroups) : null,
      configId,
      messageId,
    ]
  );
}

export async function deleteMessageReservation(configId, messageId) {
  const pool = getPool();
  await pool.execute(
    'DELETE FROM forwarded_channel_messages WHERE config_id = ? AND message_id = ?',
    [configId, messageId]
  );
}

export async function getRecentForwardedLogs(configId, limit = 10) {
  const pool = getPool();
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 10));
  const [rows] = await pool.query(
    `SELECT id, message_id, message_preview, sent_group_count, failed_groups_json, forwarded_at
     FROM forwarded_channel_messages
     WHERE config_id = ? AND is_baseline = 0
     ORDER BY forwarded_at DESC, id DESC
     LIMIT ?`,
    [configId, safeLimit]
  );
  return rows.map(serializeForwardedLog);
}
