# Aevora — Security Architecture

> **Phase:** PROMPT 02 — Security target. Deny-by-default everywhere.

---

## 1. Authentication

- **Interim (implemented):** in-repo credentials — scrypt password hashing with
  per-user salt, `timingSafeEqual` verification, HS256 JWTs signed with jose
  (`JWT_SECRET` ≥16 chars), claims `{ sub, email, orgId, role }`.
- **Target (ADR-0014):** OIDC/OAuth2 front door. Researched options: **Clerk**
  (managed; gravity recommendation for Next.js + B2B orgs, SSO/MFA/RBAC) or
  **Keycloak** (self-hosted). The IdP issues short-lived access tokens; the API
  validates them and maps claims to `{ sub, email, orgId, role }` — the guards
  change once, the contract does not.
- **Sessions:** short-lived access tokens + rotating refresh tokens; refresh
  tokens are httpOnly, Secure, SameSite=Strict cookies; access tokens never in
  localStorage long-term (roadmap: cookie-only for the Control Plane).

## 2. Authorization

- **RBAC (today):** `MembershipRole` OWNER/ADMIN/MEMBER on memberships; global
  `RolesGuard` + per-route `@Roles(...)`; `assertMembership` enforces tenancy on
  every org-scoped service call (defense in depth).
- **ABAC / policies (roadmap):** `GovernanceModule` policies evaluated server-side
  against `{ user, role, org, resource }` attributes — deny-by-default.
- **Resource authorization:** mission/agent/ledger lookups verify the caller's
  membership in the owning org *before* returning data (`getMission`,
  `cancelMission`, ledger, agents — all member-checked).
- **Machine-to-machine:** the internal worker API is guarded by
  `x-internal-api-key` (per-environment secret) and is the only surface exempt
  from JWT auth. **Known limitation (documented):** the internal key is
  tenant-global; scoping it per-tenant is roadmap.

## 3. Tenant isolation

- Every table carries `orgId`; every org-scoped query filters by it.
- Realtime sockets join `org:{orgId}` rooms derived from the verified JWT — a
  client can never subscribe to another tenant's stream.
- Outbox events and audit entries carry `orgId` for tenant-scoped replay.

## 4. Audit

- `AuditLog` append-only; records eventType, aggregate, actor, org, payload.
- Authorization decisions and money movements are audited at creation time.
- Audit writes are best-effort by design — they must never take down the
  request that produced them (failures are logged).

## 5. Secrets management

- No secrets in the repo or images. `.env` is gitignored; `.env.example` holds
  placeholders only.
- Production: Kubernetes Secrets or a vault, injected as env; keys rotated.
- `INTERNAL_API_KEY` and `JWT_SECRET` are environment-specific.

## 6. Web security (Control Plane)

- **CSP:** strict Content-Security-Policy in `next.config.ts` (default-src
  'self'; connect-src derived from configured API + realtime origins; no
  external origins; frame-ancestors none) — **implemented (PROMPT 10)**.
- **Security headers:** HSTS (non-dev), X-Content-Type-Options: nosniff,
  X-Frame-Options DENY, Referrer-Policy, Permissions-Policy — set on every
  response via Next.js `headers()` (PROMPT 10).
- **CORS:** API restricts origins to the Control Plane origin(s) with
  credentials (already enforced via `CORS_ORIGIN`).
- **Cookies:** secure, httpOnly, SameSite for any session cookies (roadmap: the
  Control Plane currently keeps the access token in localStorage per ADR-0014;
  cookie-only is the documented migration).
- **XSS posture:** React escaping by default; no `dangerouslySetInnerHTML`;
  user content rendered as text.
- **Credentials never persisted (PROMPT 10):** the login → org-onboarding
  re-auth flow hands the password between screens via an in-memory module
  variable only — no password in sessionStorage/localStorage; cleared on
  logout.

## 7. API security

- Zod validation at every boundary; errors are machine-readable and never leak
  stack traces (see `docs/contracts/errors.md`).
- Idempotency keys on money endpoints; conditional updates prevent double-payout
  races.
- Rate limiting per-IP/per-user on auth and mission endpoints (roadmap; gateway).
- SSRF posture: any future outbound agent-execution traffic uses egress
  allow-listing; no unfiltered URL fetching.

## 8. Network security

- TLS everywhere (API, realtime, UI); internal traffic inside the cluster.
- Kubernetes `NetworkPolicy`: deny-by-default; only gateway → api → db/redis
  and api → workers paths allowed (ADR-0015).

## 9. Container & Kubernetes security

- Multi-stage Dockerfiles: non-root user, read-only root FS where feasible,
  no privileged containers, resource limits.
- Images scanned in CI (grype/trivy — roadmap), signed where feasible.
- Least-privilege RBAC for workloads; secrets never in env strings committed.

## 10. Threat-model highlights

| Threat | Mitigation |
|---|---|
| Cross-tenant data access | org scoping + membership checks + org-scoped realtime/mission rooms |
| Cross-tenant realtime leak (mission room) | mission rooms embed org id; fixed + regression-tested (PROMPT 10) |
| Global broadcast from malformed payloads | relay validates event shape; drops invalid — regression-tested |
| Double-payout / settlement after refund | idempotency keys + conditional status updates |
| Token theft | short-lived tokens, refresh rotation, cookie-only roadmap |
| Internal API abuse | per-environment key; per-tenant scoping roadmap |
| Auth brute force | rate limiting (roadmap) |
| Malicious evidence payloads | JSON normalization + size caps at schema level |
| Credential leakage (browser storage) | password only in memory; cleared on logout (PROMPT 10) |
| Supply-chain | `pnpm audit` clean; OTel deps pinned to patched line (PROMPT 10) |
