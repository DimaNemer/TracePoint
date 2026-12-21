# TracePoint — REST API Specification

**Status:** Implementation-accurate baseline
**Version:** 1.1 · 2026-12-21
**Base path:** `/api`
**Scope:** Authenticated browser application API; no public developer API.

## 1. Implemented routes

| Method | Route | Authentication | Origin | Purpose |
|---|---|---|---|---|
| `GET` | `/api/dashboard` | Required | Not required | Workspace analytics and recent activity |
| `GET` | `/api/monitors` | Required | Not required | List owned monitors |
| `POST` | `/api/monitors` | Required | Required | Create a monitor |
| `PATCH` | `/api/monitors/[id]` | Required | Required | Update monitor settings |
| `DELETE` | `/api/monitors/[id]` | Required | Required | Delete a monitor |
| `POST` | `/api/monitors/[id]/pause` | Required | Required | Pause a monitor |
| `POST` | `/api/monitors/[id]/resume` | Required | Required | Resume a monitor |
| `GET` | `/api/monitors/[id]/checks` | Required | Not required | Read check history |
| `GET` | `/api/monitors/[id]/analytics` | Required | Not required | Read per-monitor analytics |
| `GET` | `/api/monitors/[id]/incidents` | Required | Not required | Read monitor incident history |
| `GET` | `/api/incidents` | Required | Not required | Read workspace incident history |
| `GET`, `POST` | `/api/auth/[...nextauth]` | Managed by Auth.js | Managed by Auth.js | OAuth, sign-in, sign-out, and session handling |

**Planned, not implemented:** `/api/me`, `/api/incidents/[id]`, a chart/time-series route, public or unauthenticated APIs, and incident mutation endpoints.

## 2. Authentication and authorization

Auth.js uses Google and GitHub OAuth with database sessions. Application routes call `auth()` and require `session.user.id`. Monitor, check, analytics, and incident queries are scoped to monitors owned by that user. Foreign or nonexistent monitor IDs generally return `MONITOR_NOT_FOUND`.

No email/password login is implemented. Account linking solely because OAuth profiles share an email is not enabled. Session secrets and OAuth credentials remain server-side.

## 3. Origin validation

The following mutation routes require a valid `Origin` header:

- `POST /api/monitors`
- `PATCH /api/monitors/[id]`
- `DELETE /api/monitors/[id]`
- `POST /api/monitors/[id]/pause`
- `POST /api/monitors/[id]/resume`

The implementation trusts `AUTH_URL`, falling back to legacy `NEXTAUTH_URL`. If neither is valid, it compares the origin with the request URL. Forwarded headers are not trusted. The origin must be an absolute HTTP(S) origin with no credentials, path, query, fragment, whitespace, or `null` value. Missing, malformed, and cross-origin values return `403 FORBIDDEN_ORIGIN`.

## 4. Request conventions

### JSON bodies

Mutation bodies must use `application/json`. The parser accepts at most 128 KiB and rejects missing or malformed JSON. Oversized bodies return `413 PAYLOAD_TOO_LARGE`; invalid media type returns `415 UNSUPPORTED_MEDIA_TYPE`. Zod rejects unexpected fields.

### Create monitor

`POST /api/monitors`

```json
{
  "name": "Products API",
  "url": "https://api.example.com/products",
  "method": "GET",
  "expectedStatuses": [200, 204],
  "headers": { "Authorization": "Bearer example-placeholder" },
  "body": { "probe": true },
  "emailNotificationsEnabled": true
}
```

- `name`: required, trimmed, 1–100 characters.
- `url`: required, trimmed, maximum 2048 characters, valid HTTPS URL, no embedded credentials.
- `method`: accepted values `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`; default `GET`.
- `expectedStatuses`: integer array of status codes 100–599, 1–500 entries; default 200–299. An empty array is rejected.
- `headers`: optional string-to-string object. Maximum 20 entries, 8 KiB combined, 128-character names, and 4 KiB values. Forbidden host, framing, hop-by-hop, and proxy headers are rejected; names are case-insensitively unique.
- `body`: optional JSON value; maximum 16 KiB of UTF-8 JSON when serialized. Allowed only for `POST`, `PUT`, `PATCH`.
- `emailNotificationsEnabled`: optional boolean.

Success is `201`. The maximum of 10 monitors is enforced with a transactionally reserved monitor count, including paused/deleting monitors.

### Update monitor

`PATCH /api/monitors/[id]`

```json
{
  "settingsVersion": 1,
  "name": "Products API",
  "url": "https://api.example.com/products",
  "method": "GET",
  "expectedStatuses": [200, 204],
  "emailNotificationsEnabled": true,
  "headersUpdate": { "action": "keep" },
  "bodyUpdate": { "action": "replace", "value": { "probe": true } }
}
```

All fields in this schema are required. `settingsVersion` is an integer 1 through `Number.MAX_SAFE_INTEGER - 1`; stale values return `409 MONITOR_EDIT_CONFLICT`. `headersUpdate` and `bodyUpdate` are discriminated unions whose action is `keep`, `clear`, or `replace`. `replace` contains `value` (header object or JSON value). Replacing or removing stored secrets may be required when changing endpoint settings. Bodies cannot be retained or introduced for methods other than `POST`, `PUT`, and `PATCH`.

### Pause and resume

Pause and resume require no JSON body. The monitor must be owned and in a valid lifecycle state. Running executions or invalid transitions return `409 MONITOR_EXECUTION_IN_PROGRESS` or `MONITOR_STATUS_CONFLICT`.

## 5. Query parameters

- Dashboard: `GET /api/dashboard?period=24h|7d|30d`; default `24h`.
- Monitor analytics: `GET /api/monitors/[id]/analytics?period=24h|7d|30d`; default `24h`.
- Check history: `GET /api/monitors/[id]/checks?limit=20&cursor=<ISO-datetime>`. `limit` is 1–100; `cursor` is the scheduled datetime of the older page boundary.
- Monitor incidents: `GET /api/monitors/[id]/incidents?limit=20&cursor=<confirmedAt>_<ObjectId>`.
- Workspace incidents: `GET /api/incidents?limit=20&cursor=<confirmedAt>_<ObjectId>&status=OPEN|RESOLVED|CLOSED_UNVERIFIED`; status is optional.

Incident cursors require an ISO datetime followed by `_` and a 24-character hexadecimal ObjectId. Invalid query values map to `400 VALIDATION_ERROR`.

## 6. Response format

Successful responses use:

```json
{ "data": <resource | array | object> }
```

History and incident responses use:

```json
{
  "data": {
    "items": [],
    "pagination": { "hasMore": false, "nextCursor": null }
  }
}
```

Delete uses `200` with a data envelope, not `204`. API JSON responses use `private, no-store` caching and `X-Content-Type-Options: nosniff`; dates are ISO-8601 strings. Plaintext headers and bodies are never returned.

Typical monitor data includes `id`, `name`, `url`, `method`, `status`, `configVersion`, `settingsVersion`, `expectedStatuses`, `emailNotificationsEnabled`, `hasCustomHeaders`, `hasRequestBody`, latest health/check fields, `nextCheckAt`, and timestamps. The exact projection can vary by route. `status` is `ACTIVE`, `PAUSED`, or `DELETING`; `lastHealth` is last known health, not proof of current availability.

Check-history items include `scheduledAt`, `startedAt`, `completedAt`, `configVersion`, `outcome`, `health`, `httpStatus`, `responseTimeMs`, and `errorCode`. `outcome` is `HTTP_RESPONSE`, `TIMEOUT`, or `NETWORK_ERROR`; `health` is `HEALTHY` or `UNHEALTHY`.

Incident items include `id`, `monitorId`, `status`, `firstFailureAt`, `confirmedAt`, `resolvedAt`, `closedAt`, and `closureReason`. Workspace incident history additionally includes `monitorName`.

Analytics include 24-hour, 7-day, or 30-day windows, completed and healthy counts, check-based uptime, terminal-slot coverage, average HTTP response time, and last-known health. Uptime is not continuous time-based availability. Coverage uses retained terminal slots and can be null when no expected slots exist.

## 7. Error format

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request parameters"
  }
}
```

The current implementation does not return a `details` object or stack trace.

| Status | Stable codes | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `UNSAFE_URL`, `INVALID_JSON`, `SECRET_UPDATE_REQUIRED`, `INVALID_REQUEST_BODY` | Invalid JSON, parameters, URL, or secret/body update |
| 401 | `UNAUTHORIZED`, `INVALID_USER`, `USER_NOT_FOUND` | Session missing or invalid user identity |
| 403 | `FORBIDDEN_ORIGIN` | Missing or cross-origin mutation request |
| 404 | `MONITOR_NOT_FOUND` | Monitor absent or not owned |
| 409 | `MONITOR_LIMIT_REACHED`, `MONITOR_EDIT_CONFLICT`, `MONITOR_DELETE_CONFLICT`, `MONITOR_STATUS_CONFLICT`, `MONITOR_EXECUTION_IN_PROGRESS`, `MONITOR_DELETE_FAILED`, `MONITOR_COUNT_UPDATE_FAILED` | State, limit, edit, deletion, or running-execution conflict |
| 413 | `PAYLOAD_TOO_LARGE` | Request body exceeds 128 KiB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Invalid JSON content type |
| 500 | `INTERNAL_SERVER_ERROR`, `MONITOR_DELETE_FAILED`, `MONITOR_COUNT_UPDATE_FAILED` | Unexpected or coupled-operation failure |

Zod failures return `VALIDATION_ERROR`. `UnsafeUrlError` returns `UNSAFE_URL` with 400. Other `AppError` values preserve their code and status.

## 8. API rate limiting

**Not implemented.** No application-wide or route-specific API rate limiter was identified. The historical design anticipated rate limiting, but this specification must not claim `429` behavior or `Retry-After` headers. API rate limiting remains a future hardening item.

## 9. Planned versus historical decisions

The original product requirements and architecture/ADR decisions remain historical requirements and are preserved in their documents. Older contracts in prior drafts that mention `/api/me`, `/api/incidents/[id]`, signed opaque cursors, or top-level pagination are not implemented API behavior today.
