const contactsByJid = new Map();

function isDirectChatJid(jid) {
  if (typeof jid !== 'string' || !jid) {
    return false;
  }
  return jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid');
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function mergeContact(jid, patch) {
  if (!isDirectChatJid(jid)) {
    return;
  }

  const existing = contactsByJid.get(jid) ?? {
    id: jid,
    name: '',
    notify: '',
    verifiedName: '',
    phoneNumber: '',
  };

  const nextName = cleanText(patch.name);
  const nextNotify = cleanText(patch.notify);
  const nextVerified = cleanText(patch.verifiedName);
  const nextPhone = cleanText(patch.phoneNumber);

  if (nextName) {
    existing.name = nextName;
  }
  if (nextNotify) {
    existing.notify = nextNotify;
  }
  if (nextVerified) {
    existing.verifiedName = nextVerified;
  }
  if (nextPhone) {
    existing.phoneNumber = nextPhone;
  } else if (!existing.phoneNumber && jid.endsWith('@s.whatsapp.net')) {
    existing.phoneNumber = jid.split('@')[0];
  }

  if (existing.name || existing.notify || existing.verifiedName) {
    contactsByJid.set(jid, existing);
  }
}

export function upsertContacts(contacts = []) {
  for (const contact of contacts) {
    const jid = contact?.id;
    if (!jid) {
      continue;
    }
    mergeContact(jid, {
      name: contact.name,
      notify: contact.notify,
      verifiedName: contact.verifiedName,
      phoneNumber: contact.phoneNumber,
    });
  }
}

export function upsertChats(chats = []) {
  for (const chat of chats) {
    const jid = chat?.id;
    if (!jid || !chat?.name) {
      continue;
    }
    mergeContact(jid, { name: chat.name });
  }
}

export function recordContactsFromMessages(messages = []) {
  for (const msg of messages) {
    const jid = msg?.key?.remoteJid;
    if (!jid || msg?.key?.fromMe || !msg?.pushName) {
      continue;
    }
    mergeContact(jid, { notify: msg.pushName });
  }
}

export function getContacts() {
  const result = [];
  for (const contact of contactsByJid.values()) {
    const displayName = contact.name || contact.verifiedName || contact.notify;
    if (!displayName) {
      continue;
    }
    const searchNames = [
      ...new Set(
        [contact.name, contact.verifiedName, contact.notify]
          .filter(Boolean)
          .map((value) => value.toLowerCase())
      ),
    ];
    result.push({
      id: contact.id,
      name: displayName,
      searchNames,
      phoneNumber: contact.phoneNumber || null,
    });
  }
  return result;
}

export function clearContacts() {
  contactsByJid.clear();
}
