# Aevora — Verification & Hardening (PROMPT 10 + PROMPT 11)

> **Phase:** PROMPT 10 (adversarial testing, security verification, hardening) +
> PROMPT 11 (complete end-to-end system integration).
> **Date:** 2026-08-12 — **Status:** implemented, all gates green.

---

## 1. What was verified

| Layer | Where | Result |
|---|---|---|
| Unit (state machines, contracts, events) | `packages/domain`, `packages/contracts`, `packages/events` | 43 tests pass |
| Integration (API vs real Postgres/Redis) | `apps/api/test/*.spec.ts` | 80 tests pass |
| Component (realtime gateway in-process) | `services/realtime/test/gateway.security.spec.ts` | 13 tests pass |
| E2E (API + real worker + realtime gateway) | `apps/api/test/integration.e2e.spec.ts` | 8 tests pass |
| Typecheck / lint / build | `pnpm typecheck` / `pnpm lint` / `pnpm build` | clean |
| Dependency audit | `pnpm audit --prod` | **0 vulnerabilities** (2 fixed) |
| Secret scan | `scripts/secret-scan.sh` | clean |
| Container scan | CI trivy (`continue-on-error`, SARIF) | wired |
| Helm/K8s validation | CI helm lint + kubeconform | wired |

Total: **136 automated tests**, all passing.

---

## 2. PROMPT 10 — findings fixed

| # | Finding | Severity | Fix |
|---|---|---|---|
| F1 | `@opentelemetry/core` < 2.8.0 — unbounded memory allocation in W3C baggage propagation (GHSA-8988-4f7v-96qf, 1 high + 1 moderate) | high | Upgraded `@aevora/telemetry` to the OTel 2.x line (exporter 0.221.0, sdk-trace-node/base/resources 2.10.0, core 2.10.0); adapted `initTracing` to the 2.x API (`resourceFromAttributes`, constructor `spanProcessors`). `pnpm audit --prod` now reports **no known vulnerabilities**. |
| F2 | Login page persisted the raw password to `sessionStorage` (readable by any XSS or same-tab script) | high | Replaced with an in-memory module holder (`lib/credentials.ts`); cleared on logout and after org-onboarding re-auth. No credential ever touches browser storage. |
| F3 | Realtime gateway: mission rooms were **not org-scoped** — a socket from another org that subscribed to a mission id could receive that org's mission events (cross-tenant leak) | high | Mission rooms now embed the org (`mission:{orgId}:{missionId}`); subscription joins the room under the socket's own org. Regression-tested. |
| F4 | Realtime gateway: a valid-JSON but non-object payload (e.g. `"just a string"`) fell through to `io.emit('event', …)` — a **global broadcast to every connected socket** | high | Deny-by-default relay: only typed object events with a non-empty `type` are relayed; events without user/org/mission targeting are dropped. Regression-tested. |
| F5 | Shutdown hygiene: the outbox relay timer could tick during teardown, logging spurious Redis "connection closed" warnings | low | Added a `shuttingDown` flag; relay ticks stop before connections close. |

## 3. PROMPT 10 — test coverage added

- **Domain:** exhaustive state-machine validation (no self-loops, closed terminal
  states, all targets declared, reachability symmetry) for mission, execution,
  dispute, and evaluation; ledger idempotency-key invariants; lifecycle-map and
  notification-type consistency. (`packages/domain/src/index.test.ts`)
- **Authorization matrix** (`authorization.matrix.spec.ts`): expired tokens,
  wrong-secret forgeries, tampered JWT bodies, role-claim escalation
  (defense-in-depth — the DB membership still decides), revoked membership,
  role demotion, wrong-workspace IDOR, cross-tenant access on every aggregate
  (missions, disputes, evaluations, notifications, ledger, orgs), and
  nonexistent-resource behavior (404 for everyone — no existence oracle).
- **Adversarial security** (`security.adversarial.spec.ts`): JWT payload hygiene
  (no hashes/secrets/tokens), error/audit responses never echo credentials,
  concurrent idempotency-key creates → one mission/one escrow, replay of
  completion → no double settlement, stale progress after completion, cancel
  after complete → 409 with settlement intact, mass-assignment attacks
  (status/version/trustScore/ids client-supplied → ignored), script-bearing
  evidence stored inert and served as JSON only, CRLF header injection,
  oversized evidence and pagination caps, internal-key brute force.
- **Performance** (`performance.spec.ts`): 600 missions / 400 agents / 600
  ledger rows; list endpoints bounded (<1.5s dev budget), deep pagination,
  status-filtered queries, 40 concurrent mission creates (all escrow committed),
  30 concurrent reads consistent, 50-mission event burst. No bottlenecks found
  in the exercised paths.
- **Accessibility** (components): notification dropdown now a proper dialog
  (`role="dialog"`, `aria-haspopup`, Escape/outside-click closes and returns
  focus, focus moves into the panel); LiveFeed connection status and event list
  are announced (`role="status"`, `aria-live="polite"`) and the indicator is
  text + icon, not color-only.

## 4. PROMPT 11 — end-to-end integration proof

`integration.e2e.spec.ts` boots the **real API, real BullMQ worker, and real
realtime gateway in one process** (startGateway/startWorker exported for this),
then proves:

**Primary workflow (19/19 steps):** authenticate → org → workspace → register
agent → create mission (escrow committed atomically) → worker claims job →
progress events → execution completes → evidence stored with hashes →
settlement (exactly one) → trust +5, agent back to AVAILABLE → audit rows with
correlationId → outbox relayed to Redis stream → notifications fanned out →
realtime UI socket receives `mission.created` / `mission.completed` → API
response consistent with DB.

**Failure scenarios (all fail predictably):**
- Failed execution → REFUND + trust −5, zero settlements.
- Cancelled mission → REFUND, late worker completion ignored/duplicated, zero settlements.
- Duplicate completion (worker retry) → no double settlement.
- Expired session mid-workflow → 401.
- Cross-tenant access during execution → 403.

**Observability:** one W3C traceparent + correlation id rides the full
workflow: request header → audit rows → outbox rows → queue job → internal API
calls → realtime event `traceId` → Redis stream envelope. An operator can
reconstruct who initiated, what happened, where (no failure), which agent, what
evidence, and the final economic state from a single correlation id.

**Data consistency:** DB rows, API responses, outbox/stream events, realtime
socket events, notifications, and audit records all agree at the end of the
scenario.

## 5. Hardening review (PROMPT 10)

- **Headers/CSP:** API already strict; **Control Plane now ships** CSP
  (default-src 'self', connect-src derived from configured API/realtime
  origins, frame-ancestors none), X-Frame-Options DENY, nosniff,
  Referrer-Policy, Permissions-Policy, HSTS (non-dev) via `next.config.ts`.
- **Cookies/auth:** bearer JWTs (short-lived) in localStorage is the documented
  ADR-0014 interim; cookie-only migration is the roadmap. CSRF surface is
  minimal (no cookie auth).
- **Docker/K8s:** all four charts enforce runAsNonRoot, read-only root
  filesystem, no privilege escalation, dropped capabilities; deny-by-default
  NetworkPolicies; production secrets via `existingSecret` (never in Git);
  HPA/PDB present. CI renders + kubeconform-validates every overlay.
- **Logging/telemetry:** structured JSON logs never record passwords/tokens;
  audit + outbox carry correlation ids; secret scan clean.

## 6. Test-run notes

- The API integration suites share one Postgres test DB, so
  `fileParallelism: false` is set in `apps/api/vitest.config.ts` (parallel
  files would race each other's DB resets).
- `integration.e2e.spec.ts` purges leftover BullMQ jobs in setup (DB resets do
  not clear the queue) and removes jobs before driving failure-scenario API
  calls, so the live worker cannot race the assertions.
- The realtime suite uses a scratch Redis DB (`/9`) so it never touches dev or
  other test state.
