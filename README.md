# CadenceFlow

A MERN workspace for tracking sales leads through five stages and logging outreach steps across email, phone and LinkedIn. It tracks outreach activity manually.

## Run locally

Install Node.js 22+ and start MongoDB. Create a local .env file with a unique JWT_SECRET of at least 32 characters and MONGO_URL set to mongodb://127.0.0.1:27017/cadenceflow.

```sh
npm ci
node --env-file=.env server.js
```

Open http://localhost:3000 and create an account. The React client loads modules from esm.sh. The server binds to localhost by default. To run the app and database together, set JWT_SECRET in .env and run `docker compose up --build`.

## Try it

1. Add a lead, then change its stage from New to Contacted.
2. Edit its sequence using a comma-separated list of Email, Call and LinkedIn steps. Advance the sequence as each step is completed.
3. Import a CSV with name, email and optional stage headers. Quoted fields are supported. Duplicate emails within your workspace are skipped and malformed rows are reported.
4. Search by name or email. The workspace shows stage counts and the share of contacted leads at Replied, Qualified or Closed.

MongoDB scopes lead queries to the authenticated account and enforces a unique index on account plus email. Sequence replacement and advancement match the current version in an atomic update to prevent double advancement. Passwords are hashed using bcrypt. Session access tokens are kept in browser memory.

## API

| Operations | Routes |
| --- | --- |
| Health and accounts | GET /api/health, POST /api/register, POST /api/login, GET /api/me |
| Leads and metrics | GET /api/leads, POST /api/leads, GET /api/metrics |
| Lead details | GET, PUT, DELETE /api/leads/:id |
| Sequences | PUT /api/leads/:id/sequence, POST /api/leads/:id/advance |
| Bulk import | POST /api/import |

Run `npm test` for validation and HTTP smoke tests. This repository contains a fresh implementation based on the CadenceFlow project description. Keep the local demo private until deployment protections such as TLS and authentication rate limits are configured.
