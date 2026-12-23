# whatsapp-data-service

Node.js backend service with a separated PHP frontend for WhatsApp connection.

## Getting Started

Run the Node.js API (defaults to port `3001`):

```bash
npm start
```

Run in watch mode for development:

```bash
npm run dev
```

Run the PHP frontend (defaults to port `8000`):

```bash
php -S localhost:8000 -t public
```

## API Endpoints

- `GET /health` — Service health check
- `POST /api/whatsapp/connect` — Start WhatsApp connection and generate QR code
- `GET /api/whatsapp/status` — Poll connection status (`disconnected`, `connecting`, `qr_ready`, `connected`) and QR code
- `POST /api/whatsapp/logout` — Log out of WhatsApp, close the socket, and clear saved session credentials (`auth_info/`)

## Project Structure

- `src/index.js` — Node.js HTTP API entry point
- `public/index.php` — PHP frontend entry point
- `public/assets/style.css` — Frontend stylesheet
- `public/assets/app.js` — Frontend polling & button logic
- `php/app.php` — PHP config and view data helpers
- `php/views/home.php` — WhatsApp Connection UI template
- `.env.example` — Sample environment variables
