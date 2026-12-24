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
      <h3>Fetch Group Messages</h3>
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

      <div id="groupStatus"></div>
      <div id="messagesList" class="messages-list"></div>
    </section>
  </main>

  <script src="/assets/app.js" defer></script>
</body>
</html>
