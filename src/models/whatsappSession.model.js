export function createInitialSessionState() {
  return {
    status: 'disconnected',
    qr: null,
    user: null,
    lastError: null,
  };
}

export function serializeSessionState(session) {
  return {
    status: session.status,
    qr: session.qr,
    user: session.user,
    ...(session.lastError ? { message: session.lastError } : {}),
  };
}

