<?php
/** @var array{
 *   title: string,
 *   apiBaseUrl: string,
 *   whatsappApiUrl: string
 * } $view
 */
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title><?= e($view['title']) ?></title>
  <link rel="stylesheet" href="/assets/style.css">
</head>
<body>
  <main id="whatsapp-app" data-api="<?= e($view['whatsappApiUrl']) ?>">
    <h2>Connect Your WhatsApp</h2>

    <p>Click below to generate your WhatsApp QR code.</p>

    <div class="actions">
      <button type="button" id="connectBtn">
        Connect WhatsApp
      </button>

      <button type="button" id="logoutBtn" hidden>
        Logout
      </button>
    </div>

    <div id="status">Not connected</div>

    <img id="qrImage" alt="WhatsApp QR Code">

    <p id="instructions" hidden>
      Open WhatsApp on your phone &rarr; Linked Devices
      &rarr; Link a Device &rarr; Scan this QR code.
    </p>

    <section id="groupSection" hidden>
      <div class="mode-toggle" role="tablist" aria-label="Message source">
        <button type="button" class="mode-btn active" id="groupModeBtn" data-mode="group" role="tab" aria-selected="true">
          Group Messages
        </button>
        <button type="button" class="mode-btn" id="channelModeBtn" data-mode="channel" role="tab" aria-selected="false">
          Channel Messages
        </button>
      </div>

      <h3 id="fetchSectionTitle">Fetch Group Messages</h3>
      <form id="groupForm" class="group-form">
        <input
          type="text"
          id="groupNameInput"
          name="groupName"
          placeholder="Enter WhatsApp group name"
          autocomplete="off"
          required
        >
        <button type="submit" id="fetchMessagesBtn">
          Fetch Messages
        </button>
      </form>
      <p id="channelHint" class="helper-text" hidden>
        Enter a <strong>followed channel name</strong>, invite link (<code>https://whatsapp.com/channel/...</code>), invite code, or <code>@newsletter</code> JID.
      </p>

      <div id="groupStatus"></div>

      <section id="forwardSection" class="forward-section" hidden>
        <h4>Latest Message</h4>
        <div id="forwardMeta" class="forward-meta"></div>
        <div id="forwardPreview" class="forward-preview"></div>
        <p class="forward-prompt">Enter a WhatsApp group name to send this message:</p>
        <form id="forwardForm" class="forward-form">
          <input
            type="text"
            id="recipientInput"
            name="recipient"
            placeholder="Enter WhatsApp group name"
            autocomplete="off"
            required
          >
          <button type="submit" id="forwardBtn">
            Send to Group
          </button>
        </form>
        <div id="forwardStatus"></div>
      </section>

      <div id="messagesList" class="messages-list"></div>
    </section>
  </main>

  <script src="/assets/app.js" defer></script>
</body>
</html>
