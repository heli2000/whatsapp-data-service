(() => {
  const app = document.getElementById('whatsapp-app');
  const connectBtn = document.getElementById('connectBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const statusEl = document.getElementById('status');
  const qrImage = document.getElementById('qrImage');
  const instructions = document.getElementById('instructions');

  const groupSection = document.getElementById('groupSection');
  const groupForm = document.getElementById('groupForm');
  const groupNameInput = document.getElementById('groupNameInput');
  const fetchMessagesBtn = document.getElementById('fetchMessagesBtn');
  const groupStatusEl = document.getElementById('groupStatus');
  const messagesListEl = document.getElementById('messagesList');

  const API = app?.dataset.api || 'http://localhost:3001/api/whatsapp';
  let polling = null;

  function stopPolling() {
    if (polling) {
      clearInterval(polling);
      polling = null;
    }
  }

  function setQrVisible(visible, src = '') {
    qrImage.style.display = visible ? 'block' : 'none';
    instructions.hidden = !visible;
    if (visible && src) {
      qrImage.src = src;
    } else if (!visible) {
      qrImage.removeAttribute('src');
    }
  }

  function clearGroupView() {
    groupStatusEl.textContent = '';
    messagesListEl.innerHTML = '';
    groupNameInput.value = '';
  }

  function updateButtons(status) {
    const isConnected = status === 'connected';
    const isActive = isConnected || status === 'qr_ready' || status === 'connecting';
    connectBtn.hidden = isConnected;
    logoutBtn.hidden = !isActive;
    groupSection.hidden = !isConnected;
  }

  function renderMessages(messages) {
    messagesListEl.innerHTML = '';

    for (const msg of messages) {
      const item = document.createElement('div');
      item.className = `message-item${msg.fromMe ? ' from-me' : ''}`;

      const meta = document.createElement('div');
      meta.className = 'message-meta';

      const sender = document.createElement('strong');
      sender.textContent = msg.sender || 'Unknown';

      const time = document.createElement('span');
      const date = new Date(msg.timestamp);
      time.textContent = Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleString();

      meta.append(sender, time);

      const text = document.createElement('div');
      text.className = 'message-text';
      text.textContent = msg.text || '';

      item.append(meta, text);
      messagesListEl.append(item);
    }
  }

  async function checkStatus() {
    try {
      const response = await fetch(`${API}/status`);
      const result = await response.json();

      updateButtons(result.status);

      if (result.status === 'qr_ready' && result.qr) {
        statusEl.innerText = 'Scan QR code using WhatsApp';
        setQrVisible(true, result.qr);
      } else if (result.status === 'connected') {
        const userLabel = result.user?.name || result.user?.id || '';
        statusEl.innerText = userLabel
          ? `WhatsApp Connected (${userLabel})`
          : 'WhatsApp Connected Successfully!';
        setQrVisible(false);
        stopPolling();
      } else {
        statusEl.innerText = result.message || `Connection status: ${result.status}`;
        setQrVisible(false);
      }
    } catch (error) {
      console.error('Status check failed:', error);
    }
  }

  async function connectWhatsApp() {
    connectBtn.disabled = true;
    try {
      const response = await fetch(`${API}/connect`, { method: 'POST' });
      const result = await response.json();

      if (!response.ok) {
        statusEl.innerText = result.message || 'Unable to connect to WhatsApp.';
        return;
      }

      statusEl.innerText = 'Starting WhatsApp connection...';
      updateButtons(result.status || 'connecting');

      stopPolling();
      await checkStatus();
      polling = setInterval(checkStatus, 2000);
    } catch (error) {
      statusEl.innerText = 'Cannot connect to WhatsApp service.';
      console.error(error);
    } finally {
      connectBtn.disabled = false;
    }
  }

  async function logoutWhatsApp() {
    logoutBtn.disabled = true;
    stopPolling();
    statusEl.innerText = 'Logging out...';

    try {
      const response = await fetch(`${API}/logout`, { method: 'POST' });
      const result = await response.json();

      if (!response.ok) {
        statusEl.innerText = result.message || 'Failed to log out.';
        return;
      }

      setQrVisible(false);
      clearGroupView();
      updateButtons('disconnected');
      statusEl.innerText = result.message || 'Logged out from WhatsApp.';
    } catch (error) {
      statusEl.innerText = 'Cannot connect to WhatsApp service.';
      console.error(error);
    } finally {
      logoutBtn.disabled = false;
    }
  }

  async function fetchGroupMessages(event) {
    event.preventDefault();
    const groupName = groupNameInput.value.trim();

    if (!groupName) {
      groupStatusEl.textContent = 'Please enter a group name.';
      return;
    }

    fetchMessagesBtn.disabled = true;
    groupStatusEl.textContent = `Searching for "${groupName}"...`;
    messagesListEl.innerHTML = '';

    try {
      const url = `${API}/groups/messages?groupName=${encodeURIComponent(groupName)}`;
      const response = await fetch(url);
      const result = await response.json();

      if (!response.ok) {
        let feedback = result.message || 'Could not fetch group messages.';
        if (Array.isArray(result.matches) && result.matches.length > 0) {
          feedback += ` Matches: ${result.matches.join(', ')}`;
        } else if (Array.isArray(result.availableGroups) && result.availableGroups.length > 0) {
          feedback += ` Available: ${result.availableGroups.slice(0, 10).join(', ')}`;
        }
        groupStatusEl.textContent = feedback;
        return;
      }

      groupStatusEl.textContent =
        result.message || `Fetched ${result.messageCount ?? 0} messages.`;
      renderMessages(Array.isArray(result.messages) ? result.messages : []);
    } catch (error) {
      groupStatusEl.textContent = 'Failed to fetch group messages.';
      console.error(error);
    } finally {
      fetchMessagesBtn.disabled = false;
    }
  }

  connectBtn?.addEventListener('click', connectWhatsApp);
  logoutBtn?.addEventListener('click', logoutWhatsApp);
  groupForm?.addEventListener('submit', fetchGroupMessages);
  window.connectWhatsApp = connectWhatsApp;
  window.logoutWhatsApp = logoutWhatsApp;

  checkStatus();
})();
