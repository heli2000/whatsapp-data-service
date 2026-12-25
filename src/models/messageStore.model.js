const MAX_MESSAGES_PER_CHAT = 500;
const messagesByChat = new Map();

function unwrapMessageContent(message) {
  let content = message;
  while (content) {
    if (content.ephemeralMessage?.message) {
      content = content.ephemeralMessage.message;
    } else if (content.viewOnceMessage?.message) {
      content = content.viewOnceMessage.message;
    } else if (content.viewOnceMessageV2?.message) {
      content = content.viewOnceMessageV2.message;
    } else if (content.documentWithCaptionMessage?.message) {
      content = content.documentWithCaptionMessage.message;
    } else if (content.editedMessage?.message) {
      content = content.editedMessage.message;
    } else if (content.protocolMessage?.editedMessage) {
      content = content.protocolMessage.editedMessage;
    } else {
      break;
    }
  }
  return content;
}

export function extractMessageText(rawMessage) {
  const content = unwrapMessageContent(rawMessage);
  if (!content) {
    return null;
  }

  if (typeof content.conversation === 'string' && content.conversation.length > 0) {
    return content.conversation;
  }
  if (content.extendedTextMessage?.text) {
    return content.extendedTextMessage.text;
  }
  if (content.imageMessage) {
    return content.imageMessage.caption
      ? `[Image] ${content.imageMessage.caption}`
      : '[Image]';
  }
  if (content.videoMessage) {
    return content.videoMessage.caption
      ? `[Video] ${content.videoMessage.caption}`
      : '[Video]';
  }
  if (content.documentMessage) {
    const fileName = content.documentMessage.fileName || 'file';
    return content.documentMessage.caption
      ? `[Document: ${fileName}] ${content.documentMessage.caption}`
      : `[Document: ${fileName}]`;
  }
  if (content.audioMessage) {
    return content.audioMessage.ptt ? '[Voice message]' : '[Audio]';
  }
  if (content.stickerMessage) {
    return '[Sticker]';
  }
  if (content.locationMessage) {
    return '[Location]';
  }
  if (content.contactMessage) {
    return `[Contact: ${content.contactMessage.displayName || 'vCard'}]`;
  }
  if (content.pollCreationMessage?.name) {
    return `[Poll: ${content.pollCreationMessage.name}]`;
  }
  if (content.pollCreationMessageV2?.name) {
    return `[Poll: ${content.pollCreationMessageV2.name}]`;
  }
  if (content.pollCreationMessageV3?.name) {
    return `[Poll: ${content.pollCreationMessageV3.name}]`;
  }

  return null;
}

export function normalizeTimestampMs(rawTimestamp) {
  if (rawTimestamp == null) {
    return Date.now();
  }
  let seconds;
  if (typeof rawTimestamp === 'number') {
    seconds = rawTimestamp;
  } else if (typeof rawTimestamp === 'string') {
    seconds = Number(rawTimestamp);
  } else if (typeof rawTimestamp.toNumber === 'function') {
    seconds = rawTimestamp.toNumber();
  } else if (typeof rawTimestamp.low === 'number') {
    seconds = rawTimestamp.low;
  } else {
    return Date.now();
  }

  if (!Number.isFinite(seconds) || seconds <= 0) {
    return Date.now();
  }
  return seconds > 1e12 ? seconds : seconds * 1000;
}

function formatSender(msg) {
  if (msg.key?.fromMe) {
    return 'You';
  }
  if (msg.pushName) {
    return msg.pushName;
  }
  const rawParticipant = msg.key?.participant || msg.key?.remoteJid || 'Unknown';
  return rawParticipant.split('@')[0];
}

function normalizeMessage(msg) {
  const chatId = msg?.key?.remoteJid;
  const id = msg?.key?.id;
  if (!chatId || !id) {
    return null;
  }

  const text = extractMessageText(msg.message);
  if (!text) {
    return null;
  }

  const timestampMs = normalizeTimestampMs(msg.messageTimestamp);
  return {
    id,
    chatId,
    sender: formatSender(msg),
    fromMe: Boolean(msg.key?.fromMe),
    text,
    timestamp: new Date(timestampMs).toISOString(),
    timestampMs,
  };
}

export function addMessages(rawMessages = []) {
  for (const raw of rawMessages) {
    const normalized = normalizeMessage(raw);
    if (!normalized) {
      continue;
    }

    let chatMap = messagesByChat.get(normalized.chatId);
    if (!chatMap) {
      chatMap = new Map();
      messagesByChat.set(normalized.chatId, chatMap);
    }

    if (chatMap.has(normalized.id)) {
      continue;
    }

    chatMap.set(normalized.id, normalized);

    if (chatMap.size > MAX_MESSAGES_PER_CHAT) {
      const sortedKeys = [...chatMap.values()]
        .sort((a, b) => a.timestampMs - b.timestampMs)
        .map((m) => m.id);
      const excess = sortedKeys.length - MAX_MESSAGES_PER_CHAT;
      for (let i = 0; i < excess; i++) {
        chatMap.delete(sortedKeys[i]);
      }
    }
  }
}

export function getMessagesByChat(chatId) {
  const chatMap = messagesByChat.get(chatId);
  if (!chatMap) {
    return [];
  }

  return [...chatMap.values()]
    .sort((a, b) => a.timestampMs - b.timestampMs)
    .map(({ timestampMs, chatId: _chatId, ...publicFields }) => publicFields);
}

export function clearMessages() {
  messagesByChat.clear();
}
