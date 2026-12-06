# NxtBiz

NxtBiz is a role-aware business operations console for customer management, email intelligence, CRM activity, agent workflows, invoices, reports, and notifications.

## Requirements

- Node.js 20 or newer
- MongoDB for persistent local or production use
- Redis for queued agent orchestration (optional locally; synchronous fallback is used without it)

## Local development

1. Copy `server/.env.example` to `server/.env` and set your local MongoDB URI.
2. Install and start the backend:

   ```powershell
   cd server
   npm install
   npm run dev
   ```

3. In another terminal, start the frontend:

   ```powershell
   cd client
   npm install
   npm run dev
   ```

If `MONGODB_URI` is unset in development, the server starts a temporary in-memory database and seeds it for the current process. Its data is discarded when the server stops.

For a persistent local database, start MongoDB and configure `MONGODB_URI`. The development seed account is `admin@nxtbiz.local` / `NxtBizLocalAdmin2026!`; it is intended only for local development. Public registration creates Employee accounts only and requires a 12-character password.

## Production configuration

Set these variables in the deployment platform's secret/environment settings; never commit `.env` files:

| Variable | Required | Notes |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` |
| `PORT` | Platform-dependent | Use the port provided by the host |
| `HOST` | No | Defaults to `0.0.0.0` in production and `127.0.0.1` locally |
| `CLIENT_ORIGIN` | Yes | Comma-separated exact HTTPS frontend origins |
| `MONGODB_URI` | Yes | Persistent MongoDB connection string |
| `JWT_ACCESS_SECRET` | Yes | Unique random value, at least 32 characters |
| `JWT_REFRESH_SECRET` | Yes | Different unique random value, at least 32 characters |
| `REDIS_URL` | Recommended | Enables BullMQ orchestration; without Redis, processing is synchronous |
| `ACCESS_TOKEN_EXPIRES_IN` | No | Defaults to `15m` |
| `REFRESH_TOKEN_EXPIRES_IN` | No | Defaults to `7d` |
| `PDF_BASE_URL` | No | Public API base URL if needed by integrations |
| `EMAIL_FROM` | No | Sender identity for future email delivery |
| `SEED_ADMIN_EMAIL` | Seed only | Required for production seeding |
| `SEED_ADMIN_PASSWORD` | Seed only | Required for production seeding; use at least 12 characters |

Production startup fails when MongoDB, allowed frontend origins, or strong distinct JWT secrets are missing. Run `npm run seed` only after setting the production seed credentials and connecting to the intended database.
Generate independent JWT secrets with Node.js, for example:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Configure the frontend build with:

| Variable | Notes |
| --- | --- |
| `VITE_API_URL` | HTTPS API base URL ending in `/api` |
| `VITE_SOCKET_URL` | HTTPS Socket.IO origin |

The API uses cookie and bearer authentication, exact-origin CORS, authenticated Socket.IO connections, authenticated PDF access, Helmet, request validation, and rate-limited authentication endpoints. Put the API behind HTTPS and configure the hosting proxy correctly.

## Build and verification

From the project root:

```powershell
npm install --prefix server
npm install --prefix client
npm run build
npm test
npm run lint
```

GitHub Actions runs the server tests and both production builds for pushes and pull requests.

## Project layout

- `client/` — React and Vite application
- `server/` — Express API, MongoDB models, orchestration, and PDF generation
- `spec.md` — product and implementation requirements
