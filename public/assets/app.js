(() => {
  const app = document.getElementById('whatsapp-app');
  const connectBtn = document.getElementById('connectBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const statusEl = document.getElementById('status');
  const qrImage = document.getElementById('qrImage');
  const instructions = document.getElementById('instructions');

  const groupSection = document.getElementById('groupSection');
  const groupModeBtn = document.getElementById('groupModeBtn');
  const channelModeBtn = document.getElementById('channelModeBtn');
  const fetchSectionTitle = document.getElementById('fetchSectionTitle');
  const groupForm = document.getElementById('groupForm');
  const groupNameInput = document.getElementById('groupNameInput');
  const channelHint = document.getElementById('channelHint');
  const fetchMessagesBtn = document.getElementById('fetchMessagesBtn');
  const groupStatusEl = document.getElementById('groupStatus');
  const forwardSection = document.getElementById('forwardSection');
  const forwardMetaEl = document.getElementById('forwardMeta');
  const forwardPreviewEl = document.getElementById('forwardPreview');
  const forwardForm = document.getElementById('forwardForm');
  const recipientInput = document.getElementById('recipientInput');
  const forwardBtn = document.getElementById('forwardBtn');
  const forwardStatusEl = document.getElementById('forwardStatus');
  const messagesListEl = document.getElementById('messagesList');

  const API = app?.dataset.api || 'http://localhost:3001/api/whatsapp';
  let polling = null;
  let activeMode = 'group';
  const inputCache = { group: '', channel: '' };
  let lastChannelResult = null;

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

  function resetForwardView() {
    lastChannelResult = null;
    if (forwardSection) {
      forwardSection.hidden = true;
    }
    if (forwardMetaEl) {
      forwardMetaEl.textContent = '';
    }
    if (forwardPreviewEl) {
      forwardPreviewEl.textContent = '';
    }
    if (forwardStatusEl) {
      forwardStatusEl.textContent = '';
    }
  }

  function showForwardView(channelResult) {
    const messages = Array.isArray(channelResult?.messages)
      ? channelResult.messages
      : [];
    const latest = messages.length > 0 ? messages[messages.length - 1] : null;
    if (!latest || !forwardSection) {
      resetForwardView();
      return;
    }

    lastChannelResult = {
      channel: channelResult.channelInput || '',
      channelName: channelResult.channel?.name || null,
      messageText: latest.text || '',
    };

    if (forwardMetaEl) {
      const senderName = latest.sender || channelResult.channel?.name || 'Channel';
      const date = new Date(latest.timestamp);
      const timeText = Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
      const viewsText =
        typeof latest.viewsCount === 'number'
          ? `${latest.viewsCount.toLocaleString()} views`
          : '';
      const rightParts = [timeText, viewsText].filter(Boolean).join(' · ');
      forwardMetaEl.innerHTML = '';

      const senderEl = document.createElement('strong');
      senderEl.textContent = senderName;
      const rightEl = document.createElement('span');
      rightEl.textContent = rightParts;
      forwardMetaEl.append(senderEl, rightEl);
    }

    forwardPreviewEl.textContent = latest.text || '';
    forwardStatusEl.textContent = '';
    forwardSection.hidden = false;
    recipientInput?.focus();
  }

  function clearGroupView() {
    groupStatusEl.textContent = '';
    messagesListEl.innerHTML = '';
    groupNameInput.value = '';
    inputCache.group = '';
    inputCache.channel = '';
    if (recipientInput) {
      recipientInput.value = '';
    }
    resetForwardView();
  }

  function setMode(mode) {
    if (mode === activeMode) {
      return;
    }

    inputCache[activeMode] = groupNameInput.value;
    activeMode = mode;

    const isChannel = mode === 'channel';
    groupModeBtn?.classList.toggle('active', !isChannel);
    channelModeBtn?.classList.toggle('active', isChannel);
    groupModeBtn?.setAttribute('aria-selected', String(!isChannel));
    channelModeBtn?.setAttribute('aria-selected', String(isChannel));

    fetchSectionTitle.textContent = isChannel
      ? 'Fetch Channel Messages'
      : 'Fetch Group Messages';
    groupNameInput.placeholder = isChannel
      ? 'Followed channel name, invite link, or @newsletter JID'
      : 'Enter WhatsApp group name';
    groupNameInput.value = inputCache[activeMode];
    channelHint.hidden = !isChannel;
    fetchMessagesBtn.textContent = isChannel
      ? 'Fetch Channel Messages'
      : 'Fetch Messages';
    groupStatusEl.textContent = '';
    messagesListEl.innerHTML = '';
    resetForwardView();
  }

  function updateButtons(status) {
    const isConnected = status === 'connected';
    const isActive = isConnected || status === 'qr_ready' || status === 'connecting';
    connectBtn.hidden = isConnected;
    logoutBtn.hidden = !isActive;
    groupSection.hidden = !isConnected;
  }

  function renderMessages(messages, options = {}) {
    const highlightLatest = Boolean(options.highlightLatest);
    messagesListEl.innerHTML = '';

    messages.forEach((msg, index) => {
      const isLatest = highlightLatest && index === messages.length - 1;
      const item = document.createElement('div');
      item.className = `message-item${msg.fromMe ? ' from-me' : ''}${isLatest ? ' is-latest' : ''}`;

      const meta = document.createElement('div');
      meta.className = 'message-meta';

      const senderWrap = document.createElement('span');
      const sender = document.createElement('strong');
      sender.textContent = msg.sender || 'Unknown';
      senderWrap.append(sender);
      if (isLatest) {
        const badge = document.createElement('span');
        badge.className = 'latest-badge';
        badge.textContent = 'Latest';
        senderWrap.append(badge);
      }

      const time = document.createElement('span');
      const date = new Date(msg.timestamp);
      const timeText = Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleString();
      time.textContent =
        typeof msg.viewsCount === 'number'
          ? `${timeText ? `${timeText} · ` : ''}${msg.viewsCount.toLocaleString()} views`
          : timeText;

      meta.append(senderWrap, time);

      const text = document.createElement('div');
      text.className = 'message-text';
      text.textContent = msg.text || '';

      item.append(meta, text);
      messagesListEl.append(item);
    });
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

  async function fetchMessages(event) {
    event.preventDefault();
    const query = groupNameInput.value.trim();

    if (activeMode === 'channel') {
      if (!query) {
        groupStatusEl.textContent =
          'Please enter a followed channel name, invite link, invite code, or @newsletter JID.';
        return;
      }

      fetchMessagesBtn.disabled = true;
      groupStatusEl.textContent = `Searching channel "${query}"...`;
      messagesListEl.innerHTML = '';
      resetForwardView();

      try {
        const url = `${API}/channels/messages?channel=${encodeURIComponent(query)}`;
        const response = await fetch(url);
        const result = await response.json();

        if (!response.ok) {
          let feedback = result.message || 'Could not fetch channel messages.';
          if (Array.isArray(result.matches) && result.matches.length > 0) {
            feedback += ` Matches: ${result.matches.join(', ')}`;
          } else if (Array.isArray(result.availableChannels) && result.availableChannels.length > 0) {
            feedback += ` Followed channels: ${result.availableChannels.join(', ')}`;
          }
          groupStatusEl.textContent = feedback;
          return;
        }

        const subscriberNote =
          result.channel?.subscriberCount > 0
            ? ` (${result.channel.subscriberCount.toLocaleString()} subscribers)`
            : '';
        const fetchedMessages = Array.isArray(result.messages)
          ? result.messages
          : [];
        const channelLabel = result.channel?.name || 'channel';
        groupStatusEl.textContent =
          `${result.message || (fetchedMessages.length > 0 ? `Showing the latest message from "${channelLabel}".` : `No messages found in "${channelLabel}".`)}${subscriberNote}`;
        messagesListEl.innerHTML = '';
        showForwardView({ ...result, channelInput: query });
      } catch (error) {
        groupStatusEl.textContent = 'Failed to fetch channel messages.';
        console.error(error);
      } finally {
        fetchMessagesBtn.disabled = false;
      }
      return;
    }

    if (!query) {
      groupStatusEl.textContent = 'Please enter a group name.';
      return;
    }

    fetchMessagesBtn.disabled = true;
    groupStatusEl.textContent = `Searching for "${query}"...`;
    messagesListEl.innerHTML = '';

    try {
      const url = `${API}/groups/messages?groupName=${encodeURIComponent(query)}`;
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

  async function sendRecentMessage(event) {
    event.preventDefault();
    const recipient = recipientInput?.value.trim() || '';

    if (!lastChannelResult?.messageText) {
      forwardStatusEl.textContent = 'Please fetch channel messages first.';
      return;
    }

    if (!recipient) {
      forwardStatusEl.textContent = 'Please enter a WhatsApp group name.';
      return;
    }

    forwardBtn.disabled = true;
    forwardStatusEl.textContent = `Sending latest message to group "${recipient}"...`;

    try {
      const response = await fetch(`${API}/channels/forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: lastChannelResult.channel,
          channelName: lastChannelResult.channelName,
          messageText: lastChannelResult.messageText,
          recipient,
          recipientType: 'group',
        }),
      });
      const result = await response.json();

      if (!response.ok) {
        let feedback = result.message || 'Could not send message.';
        if (Array.isArray(result.matches) && result.matches.length > 0) {
          const labels = result.matches.map((m) =>
            typeof m === 'string' ? m : m.name
          );
          feedback += ` Matches: ${labels.join(', ')}`;
        } else if (Array.isArray(result.availableGroups) && result.availableGroups.length > 0) {
          feedback += ` Available groups: ${result.availableGroups.join(', ')}`;
        }
        forwardStatusEl.textContent = feedback;
        return;
      }

      forwardStatusEl.textContent =
        result.message || 'Message sent successfully.';
    } catch (error) {
      forwardStatusEl.textContent = 'Failed to send message.';
      console.error(error);
    } finally {
      forwardBtn.disabled = false;
    }
  }

  connectBtn?.addEventListener('click', connectWhatsApp);
  logoutBtn?.addEventListener('click', logoutWhatsApp);
  groupModeBtn?.addEventListener('click', () => setMode('group'));
  channelModeBtn?.addEventListener('click', () => setMode('channel'));
  groupForm?.addEventListener('submit', fetchMessages);
  forwardForm?.addEventListener('submit', sendRecentMessage);
  window.connectWhatsApp = connectWhatsApp;
  window.logoutWhatsApp = logoutWhatsApp;

  checkStatus();
})();
