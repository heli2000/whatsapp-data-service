(() => {
  const app = document.getElementById('whatsapp-app');
  const connectBtn = document.getElementById('connectBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const statusEl = document.getElementById('status');
  const qrImage = document.getElementById('qrImage');
  const instructions = document.getElementById('instructions');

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

  function updateButtons(status) {
    const isConnected = status === 'connected';
    const isActive = isConnected || status === 'qr_ready' || status === 'connecting';
    connectBtn.hidden = isConnected;
    logoutBtn.hidden = !isActive;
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
      updateButtons('disconnected');
      statusEl.innerText = result.message || 'Logged out from WhatsApp.';
    } catch (error) {
      statusEl.innerText = 'Cannot connect to WhatsApp service.';
      console.error(error);
    } finally {
      logoutBtn.disabled = false;
    }
  }

  connectBtn?.addEventListener('click', connectWhatsApp);
  logoutBtn?.addEventListener('click', logoutWhatsApp);
  window.connectWhatsApp = connectWhatsApp;
  window.logoutWhatsApp = logoutWhatsApp;

  checkStatus();
})();
