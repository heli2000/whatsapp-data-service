# whatsapp-data-service

Node.js backend API service (MVC + Service architecture) using `@whiskeysockets/baileys` for WhatsApp connection, group lookup, channel final-result extraction, and forwarding.

The PHP frontend lives in a separate standalone project: `../whatsapp-php-frontend`.

## Getting Started

```bash
npm install
npm run dev    # Node.js API on port 3001 with nodemon
# or
npm start      # Node.js API without nodemon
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
- `src/utils/http.js` — Shared JSON / preflight / body-parsing helpers
- `src/utils/resultMatcher.js` — Final-result pattern matcher for channel messages
- `src/models/whatsappSession.model.js` — Session state model and serializer
- `src/models/messageStore.model.js` — In-memory message store and Baileys message parser
- `src/models/contactStore.model.js` — In-memory contact store for matching person recipients by name
- `src/services/whatsapp.service.js` — Baileys client, QR generation, reconnect, logout, group lookup, channel final-result fetch, and forwarding
- `src/controllers/health.controller.js` — Health endpoint controller
- `src/controllers/whatsapp.controller.js` — WhatsApp endpoint controllers
- `src/routes/index.js` — Main router combining all route modules
- `src/routes/health.routes.js` — Health routes (`/`, `/health`)
- `src/routes/whatsapp.routes.js` — WhatsApp routes (`/api/whatsapp/*`)
- `.env.example` — Sample environment variables
