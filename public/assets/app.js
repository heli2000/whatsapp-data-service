(() => {
  const app = document.getElementById('whatsapp-app');
  const connectBtn = document.getElementById('connectBtn');
  const statusEl = document.getElementById('status');
  const qrImage = document.getElementById('qrImage');
  const instructions = document.getElementById('instructions');

  const API = app?.dataset.api || 'http://localhost:3001/api/whatsapp';
  let polling = null;

  function setQrVisible(visible, src = '') {
    qrImage.style.display = visible ? 'block' : 'none';
    instructions.hidden = !visible;
    if (visible && src) {
      qrImage.src = src;
    } else if (!visible) {
      qrImage.removeAttribute('src');
    }
  }

  async function checkStatus() {
    try {
      const response = await fetch(`${API}/status`);
      const result = await response.json();

      if (result.status === 'qr_ready' && result.qr) {
        statusEl.innerText = 'Scan QR code using WhatsApp';
        setQrVisible(true, result.qr);
      } else if (result.status === 'connected') {
        statusEl.innerText = 'WhatsApp Connected Successfully!';
        setQrVisible(false);

        if (polling) {
          clearInterval(polling);
          polling = null;
        }
      } else {
        statusEl.innerText = `Connection status: ${result.status}`;
        setQrVisible(false);
      }
    } catch (error) {
      console.error('Status check failed:', error);
    }
  }

  async function connectWhatsApp() {
    try {
      const response = await fetch(`${API}/connect`, { method: 'POST' });
      const result = await response.json();

      if (!response.ok) {
        statusEl.innerText = result.message || 'Unable to connect to WhatsApp.';
        return;
      }

      statusEl.innerText = 'Starting WhatsApp connection...';

      if (polling) clearInterval(polling);

      await checkStatus();
      polling = setInterval(checkStatus, 2000);
    } catch (error) {
      statusEl.innerText = 'Cannot connect to WhatsApp service.';
      console.error(error);
    }
  }

  connectBtn?.addEventListener('click', connectWhatsApp);
  window.connectWhatsApp = connectWhatsApp;
})();

