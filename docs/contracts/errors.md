# Error Contract

Every failed response has this shape (contract: `errorResponseSchema` in
`@aevora/contracts`; enforced by `HttpExceptionFilter` in the API):

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Validation failed",
    "correlationId": "d3f1…",
    "retryable": false,
    "fieldErrors": [
      { "field": "email", "message": "Invalid email", "code": "invalid_string" }
    ],
    "metadata": {}
  }
}
```

## Fields

| Field | Meaning |
|---|---|
| `code` | Stable machine-readable code (below). Clients switch on this, never on messages. |
| `message` | Human-readable summary. Never a stack trace, never a secret. |
| `correlationId` | Echoes `x-correlation-id` (or a generated id). Trace the failure across API → workers → events. |
| `retryable` | `true` when retrying is safe (5xx, 429). |
| `fieldErrors` | Per-field validation failures (present on 400/422). |
| `metadata` | Optional context (e.g. `remainingRetries`). |

## Codes

| Code | HTTP | When |
|---|---|---|
| `BAD_REQUEST` | 400 | malformed request |
| `VALIDATION_FAILED` | 400 | Zod schema rejected the body/query (`fieldErrors` present) |
| `UNAUTHORIZED` | 401 | missing/invalid/expired token or bad credentials |
| `FORBIDDEN` | 403 | authenticated but not allowed (role or tenancy) |
| `NOT_FOUND` | 404 | resource missing (also used for wrong-tenant lookups) |
| `CONFLICT` | 409 | duplicate slug/email, illegal state transition (cancel a running mission) |
| `RATE_LIMITED` | 429 | rate limit exceeded (roadmap) |
| `INTERNAL_ERROR` | 500 | unexpected — `retryable: true` |

## Rules

1. No stack traces, no internal identifiers, no secrets in error bodies.
2. `retryable` is derived from status: `>= 500` or `429`.
3. Validation errors always carry `fieldErrors` so forms can bind per field.
4. Clients must render `message` and, for forms, `fieldErrors`; they must not
   parse prose.
