# whatsapp-data-service

Node.js backend service (MVC + Service architecture) with a separated PHP frontend for WhatsApp connection.

## Getting Started

Run both the Node.js API (with `nodemon`) and the PHP frontend together:

```bash
npm run dev:all
```

Or run them separately:

```bash
npm start      # Node.js API on port 3001
npm run dev    # Node.js API with nodemon (configured via nodemon.json)
npm run php    # PHP frontend on port 8000
```

## API Endpoints

- `GET /health` — Service health check
- `POST /api/whatsapp/connect` — Start WhatsApp connection and generate QR code
- `GET /api/whatsapp/status` — Poll connection status (`disconnected`, `connecting`, `qr_ready`, `connected`) and QR code
- `POST /api/whatsapp/logout` — Log out of WhatsApp, close the socket, and clear saved session credentials (`auth_info/`)
- `GET /api/whatsapp/groups/messages?groupName=<name>` — Find a WhatsApp group by name and return fetched messages captured from the active session
- `GET /api/whatsapp/channels/messages?channel=<nameOrInviteLinkOrJid>&count=<1-100>` — Scan recent messages from a WhatsApp Channel (default `count=50`) and return only the latest matching final result message (`messages: [latestFinalResult]`, `matchedDate`)
- `POST /api/whatsapp/channels/forward` — Send the most recent message from a channel to a group name, person name (from synced contacts), or phone number (`{ channel?, messageText?, channelName?, recipient, recipientType?: "auto" | "group" | "person" }`)

## Project Structure

- `src/index.js` — Server entry point and graceful shutdown
- `src/app.js` — HTTP server setup and request error handling
- `src/config/env.js` — Environment variables, paths, and CORS config
- `src/utils/http.js` — Shared JSON / preflight response helpers
- `src/models/whatsappSession.model.js` — Session state model and serializer
- `src/models/messageStore.model.js` — In-memory message store and Baileys message parser
- `src/models/contactStore.model.js` — In-memory contact store for matching person recipients by name
- `src/services/whatsapp.service.js` — Baileys client, QR generation, reconnect, logout, and group message lookup
- `src/controllers/health.controller.js` — Health endpoint controller
- `src/controllers/whatsapp.controller.js` — WhatsApp connect/status/logout controller
- `src/routes/index.js` — Main router combining all route modules
- `src/routes/health.routes.js` — Health routes (`/`, `/health`)
- `src/routes/whatsapp.routes.js` — WhatsApp routes (`/api/whatsapp/*`)
- `public/index.php` — PHP frontend entry point
- `public/assets/style.css` — Frontend stylesheet
- `public/assets/app.js` — Frontend polling & button logic
- `php/app.php` — PHP config and view data helpers
- `php/views/home.php` — WhatsApp Connection UI template
- `.env.example` — Sample environment variables
