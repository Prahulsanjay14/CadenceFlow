![CadenceFlow Architecture Banner](preview_03_cadenceflow.png)
# CadenceFlow

A MERN workspace for tracking sales leads through five stages and logging outreach steps across email, phone and LinkedIn. It tracks outreach activity manually.

## Architecture

```mermaid
flowchart LR
    A["Bulk CSV Upload"] --> B["Schema & Row-Level Validation"]
    B --> C["MongoDB Aggregation Pipelines"]
    C --> D["Optimistic Concurrency (HTTP 409)"]
    D --> E["Workspace Analytics & Sequence Tracking"]
```

## Run locally

Install Node.js 22+ and start MongoDB. Create a local .env file with a unique JWT_SECRET of at least 32 characters and MONGO_URL set to mongodb://127.0.0.1:27017/cadenceflow.

```sh
npm ci
node --env-file=.env server.js
```

Open http://localhost:3000 and create an account. The React client loads modules from esm.sh. The server binds to localhost by default. To run the app and database together, set JWT_SECRET in .env and run `docker compose up --build`.

## 60-second demo

1. Create a local account and add **Jordan Lee** with the email **jordan@example.test**. Change the stage to **Contacted**.
2. Edit the sequence to **Email, LinkedIn**. Select **Advance step** once. **LinkedIn** now appears as the next step.
3. Save the CSV below as `demo.csv` and import it. The result reports one lead added and one duplicate skipped.
4. Search for **Taylor**. One record appears, and the dashboard reports one contacted lead, one replied lead, and a **50%** reply rate in a fresh workspace.

```csv
name,email,stage
"Taylor, Kim",taylor@example.test,Replied
Jordan Lee,jordan@example.test,Contacted
```

MongoDB scopes lead queries to the authenticated account and enforces a unique index on account plus email. Sequence replacement and advancement match the current version in an atomic update to prevent double advancement. Passwords are hashed using bcrypt. Session access tokens are kept in browser memory.

## API

| Operations | Routes |
| --- | --- |
| Health and accounts | GET /api/health, POST /api/register, POST /api/login, GET /api/me |
| Leads and metrics | GET /api/leads, POST /api/leads, GET /api/metrics |
| Lead details | GET, PUT, DELETE /api/leads/:id |
| Sequences | PUT /api/leads/:id/sequence, POST /api/leads/:id/advance |
| Bulk import | POST /api/import |

Run `npm test` for validation and HTTP smoke tests. On a fresh local Compose workspace, run the same MongoDB integration suite as GitHub Actions:

```sh
docker compose up --build -d --wait
node --test compose.integration.js
```

GitHub Actions also runs `browser.integration.js` in headless Chromium using Playwright. It covers registration, lead editing, sequence progression, CSV import, filtering, logout, sign-in and deletion through the React UI.
The integration suite creates sample accounts, exercises the public HTTP API, checks workspace isolation and CSV import, and sends two simultaneous requests with the same lead version. One succeeds, one returns HTTP 409, and MongoDB stores exactly one advance. It also stops and restarts the Compose services to verify that the lead and sequence state survive. Use a dedicated test workspace because the suite restarts its containers and creates test data.

This repository contains a fresh implementation based on the CadenceFlow project description. Keep the local demo private until deployment protections such as TLS and authentication rate limits are configured.
