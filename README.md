# TracePoint

TracePoint is an implemented full-stack API-monitoring MVP. It lets authenticated developers configure public HTTPS endpoints, schedule five-minute checks with a persistent worker, and review health, response-time, incident, and monitoring-coverage history in a Next.js dashboard.

The web application and monitoring worker share MongoDB. Monitoring does not depend on an open browser, but it does depend on MongoDB and an active worker process. The repository does not claim that TracePoint is deployed.

## Implemented functionality

- Google and GitHub OAuth sign-in through Auth.js with database sessions.
- Authenticated, owner-scoped monitor creation, listing, editing, pause, resume, and deletion.
- Public HTTPS targets, SSRF/DNS validation, 10-second timeouts, redirect blocking, and no automatic retries.
- Five-minute scheduled slots and a local five-request execution pool in the monitoring worker.
- HTTP response, timeout, and network-error outcomes.
- Configurable expected HTTP status codes; timeout/network outcomes are unhealthy.
- Two consecutive unhealthy checks open an incident; one healthy check resolves it.
- Check history, incident history, workspace/per-monitor analytics, and 24-hour, 7-day, and 30-day windows.
- Optional incident-opened and incident-resolved email notifications through a separate Resend-backed worker.
- Atomic monitor limits, slot claims, worker leases, heartbeats, fenced writes, and recovery tooling.

## Architecture

```text
Browser
  -> Next.js application (Auth.js, server pages, API routes)
  -> MongoDB <- monitoring worker -> public HTTPS endpoints
                         |
                         -> optional notification worker -> Resend
```

MongoDB stores users, monitors, scheduled slots, check results, incidents, worker locks, and notification jobs. MongoDB transactions cover coupled workflows such as monitor-count reservation and check/incident updates.

## Technology

| Area | Technology |
|---|---|
| Web/API | Next.js 16 App Router, React 19, TypeScript |
| Authentication | Auth.js / NextAuth 5, MongoDB adapter, Google and GitHub |
| Database | MongoDB Node.js driver 6, Mongoose 9 |
| Validation | Zod 4 |
| UI | Tailwind CSS 4 |
| Testing | Vitest 5 |
| Email | Resend HTTP API, optional |

## Installation

### Prerequisites

- Node.js compatible with Next.js 16.
- npm.
- MongoDB configured as a replica set for multi-document transactions.
- Google and GitHub OAuth applications.

### Install and configure

```sh
npm ci
Copy-Item .env.example .env.local
npm run db:init
```

Edit `.env.local` with real local values. Do not commit `.env.local` or secrets. `.env.example` is a placeholder-only template intended to be tracked.

For local OAuth callbacks:

```text
http://localhost:3000/api/auth/callback/google
http://localhost:3000/api/auth/callback/github
```

Create a persistent 32-byte base64 encryption key:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Set the result as `MONITOR_ENCRYPTION_KEY` everywhere that application or worker components must decrypt monitor configuration.

### Start processes

Start the web application and monitoring worker in separate terminals:

```sh
npm run dev
npm run worker
```

Start optional email delivery separately:

```sh
npm run worker:notifications
```

MongoDB initialization and the worker scripts require their server-side environment variables. The local sample URI assumes a replica set named `rs0`; a standalone MongoDB deployment cannot support the transactional workflows.

## Environment variables

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection/database; required for web app and workers and must support transactions. |
| `AUTH_URL` | Public application URL and trusted mutation-origin source. |
| `AUTH_SECRET` | Auth.js signing/encryption secret. |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth credentials. |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | GitHub OAuth credentials. |
| `MONITOR_ENCRYPTION_KEY` | Base64-encoded 32-byte AES-256-GCM key. |
| `SITE_URL` | Optional canonical site URL. |
| `SITE_INDEXABLE` | Optional; defaults to false. |
| `NOTIFICATION_EMAIL_MODE` | Set to `resend` to enable email delivery. |
| `RESEND_API_KEY` | Required for Resend delivery. |
| `NOTIFICATION_EMAIL_FROM` | Verified sender identity. |
| `NOTIFICATION_TEST_RECIPIENT` | Optional delivery restriction for testing. |

The legacy Auth.js aliases `NEXTAUTH_URL` and `NEXTAUTH_SECRET` are accepted, but `AUTH_URL` and `AUTH_SECRET` are preferred. Forwarded headers are not trusted for origin validation.

## Worker-lock recovery

Before recovery, stop every monitoring-worker process and verify that no old or replacement worker is still running. Confirm that the worker ID and database are correct, and that the lock's lease is expired.

Run the exact recovery command with the lock owner's worker ID:

```sh
npm run worker:recover -- <worker-id> --confirm-stopped
```

`--confirm-stopped` is an operator safety assertion. Recovery is rejected unless it matches the lock owner and the lease is expired. It also rejects active leases, missing or inconsistent locks, and lock changes between read and update. Do not run it while a worker instance can still acquire or renew the lock.

The lock may be released safely only when all monitoring workers for that database are stopped or otherwise proven unable to run, the target worker ID matches, and the observed lease is expired.

## Database initialization

```sh
npm run db:init
```

This repeatable initializer creates monitoring collections and ensures model/Auth.js indexes. It does not drop collections or resolve conflicting duplicate records. If an index cannot be created, correct the database data or index conflict and rerun it.

`npm run db:init-incidents` is a guarded incident-state initialization script for the `test` database. It defaults to preview mode and requires `--apply` to write; it is not routine production initialization.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start Next.js development server. |
| `npm run build` | Build the web application. |
| `npm run start` | Run the built application. |
| `npm run lint` | Run ESLint. |
| `npm test` | Run the default Vitest suite. |
| `npm run test:watch` | Run Vitest in watch mode. |
| `npm run test:database` | Run database integration tests using `.env.local`. |
| `npm run test:integration:local` | Run local HTTP integration tests using `tests/integration/.env.test`. |
| `npm run test:integration` | Run the standalone HTTP executor scenario script. |
| `npm run db:init` | Initialize collections and indexes. |
| `npm run db:init-incidents` | Preview incident-state initialization. |
| `npm run worker` | Start the monitoring worker. |
| `npm run worker:recover -- <worker-id> --confirm-stopped` | Recover an expired lock after all workers are stopped. |
| `npm run worker:notifications` | Start the notification worker. |

## Verification results

- 642 unit tests passed across 38 test files.
- 177 database integration tests passed across 11 test files.
- 819 passing tests in total.

These are verified repository test results, not claims of deployment, hosting, or complete production-readiness verification. Database tests require a transaction-capable isolated test database.

## API and technical documentation

- [API specification](./docs/api-specification.md)
- [Project overview](./docs/overview.md)
- [Product requirements](./docs/prd.md)
- [User stories](./docs/user-stories.md)
- [System architecture](./docs/architecture.md)
- [Database design](./docs/database-design.md)
- [Architecture Decision Records](./docs/adr/)

The PRD references planned documents `ui-ux.md` and `test-plan.md`; neither file currently exists. They should be treated as planned documentation, not missing implemented requirements.

## Known limitations

- No deployment platform or live production deployment is claimed.
- The accepted concurrency design assumes exactly one active monitoring worker. Deployment overlap must prevent multiple active workers; global distributed capacity control is not implemented.
- No application-wide API rate limiting is implemented.
- Notification delivery is best effort and requires Resend configuration, a separate worker, and a verified account email.
- Detailed check and slot records expire after 90 days; incident records remain until monitor deletion.
- Check-based uptime is not continuous availability. Coverage depends on retained terminal scheduled slots and may not reconstruct a prolonged worker/database outage.
- Team workspaces, public status pages, custom intervals, multi-region execution, and guaranteed notification delivery are not implemented.

## License

No license file or license selection is currently present.
