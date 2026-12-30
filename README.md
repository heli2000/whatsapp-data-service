# whatsapp-data-service

Node.js backend API service (MVC + Service architecture) using `@whiskeysockets/baileys` for WhatsApp connection, group lookup, channel final-result extraction, and forwarding, with MySQL-backed user authentication.

The PHP frontend lives in a separate standalone project: `../whatsapp-php-frontend`.

## Getting Started

1. Copy `.env.example` to `.env` and set `DATABASE_URL` (recommended for Hostinger, e.g. `mysql://user:password@host:3306/database`).
   - Alternatively, you can set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` individually if `DATABASE_URL` is omitted.
   - If your password contains special characters (like `@`, `#`, `/`, `:`, `?`), URL-encode them in `DATABASE_URL`.
   - On startup, the service connects directly to your database and automatically creates the `users` and `user_sessions` tables (and creates the database locally if it doesn't exist yet and privileges allow).
   - You can also run `database/schema.sql` manually if needed.
2. Install dependencies and start the server:

```bash
npm install
npm run dev    # Node.js API on port 3001 with nodemon
# or
npm start      # Node.js API without nodemon
```

## API Endpoints

### Health
- `GET /health` — Service and MySQL database health check

### Authentication (MySQL-backed)
- `POST /api/auth/register` — Create a user account (`{ name, email, password }`). The first registered user is assigned the `admin` role.
- `POST /api/auth/login` — Sign in (`{ email, password }`) and receive a Bearer session token.
- `GET /api/auth/me` — Return the authenticated user profile (requires `Authorization: Bearer <token>`).
- `POST /api/auth/logout` — Revoke the current session token (requires `Authorization: Bearer <token>`).

### Auto-Forward Configuration (Protected — requires `Authorization: Bearer <token>`)
- `GET /api/config` — Fetch the current user's saved configuration and recent forwarded message logs
- `PUT /api/config` (or `POST /api/config`) — Save `{ channelInput, groupNames, currentBrandName, brandTitle, brandPosition: "top" | "bottom", isEnabled }` (both `currentBrandName` and `brandTitle` are mandatory; supports bold/italic markers, emojis, and multi-line text)
- `POST /api/config/check` — Trigger an immediate channel check and forward any unseen new messages

### WhatsApp (Protected — requires `Authorization: Bearer <token>`)
- `POST /api/whatsapp/connect` — Start WhatsApp connection and generate QR code
- `GET /api/whatsapp/status` — Poll connection status (`disconnected`, `connecting`, `qr_ready`, `connected`) and QR code
- `POST /api/whatsapp/logout` — Log out of WhatsApp, close the socket, and clear saved session credentials (`auth_info/`)
- `GET /api/whatsapp/groups/messages?groupName=<name>` — Find a WhatsApp group by name and return fetched messages captured from the active session
- `GET /api/whatsapp/channels/messages?channel=<nameOrInviteLinkOrJid>&count=<1-100>` — Scan recent messages from a WhatsApp Channel (default `count=50`) and return only the latest matching final result message (`messages: [latestFinalResult]`, `matchedDate`)
- `POST /api/whatsapp/channels/forward` — Send the most recent message from a channel to a group name, person name (from synced contacts), or phone number (`{ channel?, messageText?, channelName?, recipient, recipientType?: "auto" | "group" | "person" }`)

## Project Structure

- `database/schema.sql` — MySQL schema for `users` and `user_sessions`
- `src/index.js` — Server entry point, DB initialization, and graceful shutdown
- `src/app.js` — HTTP server setup and request error handling
- `src/config/env.js` — `.env` loader, environment variables, paths, DB and CORS config
- `src/config/database.js` — MySQL connection pool and schema bootstrap
- `src/middleware/auth.middleware.js` — Bearer token authentication guard
- `src/utils/auth.js` — Scrypt password hashing and SHA-256 session token utilities
- `src/utils/http.js` — Shared JSON / preflight / body-parsing helpers
- `src/utils/resultMatcher.js` — Final-result pattern matcher for channel messages
- `src/models/user.model.js` — MySQL user queries and serializer
- `src/models/authSession.model.js` — MySQL auth session queries
- `src/models/whatsappSession.model.js` — Session state model and serializer
- `src/models/messageStore.model.js` — In-memory message store and Baileys message parser
- `src/models/contactStore.model.js` — In-memory contact store for matching person recipients by name
- `src/services/auth.service.js` — User registration, login, token verification, and logout
- `src/services/whatsapp.service.js` — Baileys client, QR generation, reconnect, logout, group lookup, channel final-result fetch, and forwarding
- `src/controllers/auth.controller.js` — Auth endpoint controllers
- `src/controllers/health.controller.js` — Health endpoint controller
- `src/controllers/whatsapp.controller.js` — WhatsApp endpoint controllers
- `src/routes/index.js` — Main router combining all route modules
- `src/routes/auth.routes.js` — Auth routes (`/api/auth/*`)
- `src/routes/health.routes.js` — Health routes (`/`, `/health`)
- `src/routes/whatsapp.routes.js` — Protected WhatsApp routes (`/api/whatsapp/*`)
- `.env.example` — Sample environment variables
