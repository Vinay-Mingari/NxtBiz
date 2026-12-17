# NxtBiz

NxtBiz is a role-aware business operations console for customer management, email intelligence, CRM activity, agent workflows, invoices, reports, and notifications.

### The operational problem it tackles

Small businesses often manage billing and customer support in separate tools. That makes it easy to miss aging receivables or send a payment reminder while a serious support issue is still unresolved. NxtBiz's **Collections & Customer Risk** queue brings invoice aging and open support tickets together by customer. It shows the outstanding balance, days overdue, risk reasons, and a suggested follow-up so an operator can make a context-aware decision. The risk rules are explicit and reviewable; the queue is decision support, not an autonomous collections agent.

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

## Get a live demo on Render

GitHub hosts the source; Render runs the application. This project can serve the built client and backend from one Render web service so the UI, API, PDF downloads, cookies, and Socket.IO share one HTTPS origin.

1. In Render, create a **Web Service** from `Vinay-Mingari/NxtBiz`, using the `main` branch.
2. Set the root directory to the repository root.
3. Use these commands:

   ```text
   Build: npm ci --prefix server --omit=dev && npm ci --prefix client && npm run build
   Start: npm start --prefix server
   ```

4. Add these environment variables in Render:

   ```text
   NODE_ENV=production
   CLIENT_ORIGIN=https://<your-render-service>.onrender.com
   MONGODB_URI=<your-managed-mongodb-connection-string>
   JWT_ACCESS_SECRET=<unique-random-secret-at-least-32-characters>
   JWT_REFRESH_SECRET=<different-unique-random-secret-at-least-32-characters>
   ```

   Create a managed MongoDB database first and configure its network allowlist for the hosting service. Generate the JWT secrets locally; never commit them or send them in chat. `REDIS_URL` is optional for the first demo; without it, orchestration runs synchronously.

5. Save the service settings and deploy. When the deployment is healthy, Render shows the live HTTPS URL. Open that URL and register an Employee account, or seed an Admin using `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in the Render environment, then run `npm --prefix server run seed` from the service shell.

For durable invoice/report PDFs, attach persistent storage for `server/storage/pdfs`; otherwise generated files may be lost when the service is replaced. Set up backups and a production MongoDB plan before using real business data.

## Project layout

- `client/` — React and Vite application
- `server/` — Express API, MongoDB models, orchestration, and PDF generation
- `spec.md` — product and implementation requirements

## Collections workflow

Open **Collections** after signing in to review sent or overdue invoices whose due dates have passed. Accounts are grouped and prioritized by documented risk rules: a critical support ticket, an invoice at least 30 days late, or at least $5,000 overdue is high risk. The page explains the contributing signals and recommends an operational next step. Paid and draft invoices do not appear. The queue is read-only and refreshes when you revisit the page. Local development seeding creates one clearly labeled demo overdue invoice and support ticket; production seeding does not create demo billing records.
