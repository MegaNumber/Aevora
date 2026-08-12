# Aevora — Domain Model (Bounded Contexts)

> **Phase:** PROMPT 02 — Domain boundaries and ownership.
> Every context states: **ownership · entities · value objects · commands ·
> queries · events · invariants · persistence · API surface.**
> Implemented parts are marked ✅; designed-but-not-implemented 📐.

The dependency rule (target-architecture §4) is per-context: a context may
consume contracts (`@aevora/domain`, `@aevora/contracts`, `@aevora/events`) and
its own persistence, never another context's tables.

---

## 1. Identity

- **Ownership:** `AuthModule` + future IdP integration (ADR-0014).
- **Entities:** `User` (id, email, passwordHash, name). Identity is owned by the
  platform; profiles extend via UserProfile.
- **Value objects:** `Email`, `PasswordHash` (scrypt salt:hash), `UserId`.
- **Commands:** `RegisterUser`, `LoginUser`, `RotateCredentials`.
- **Queries:** `GetUser`, `Me`.
- **Events:** — (identity is written by the IdP; no domain events needed).
- **Invariants:** email unique; password ≥ 8 chars, never stored in plaintext;
  no secrets in the browser.
- **Persistence:** `User` table (Prisma). Interim in-repo auth; target OIDC.
- **API surface:** `POST /auth/register` ✅ · `POST /auth/login` ✅ · `GET /auth/me` ✅.

## 2. Organizations

- **Ownership:** `OrgsModule`.
- **Entities:** `Organization` (id, name, slug), `Membership` (userId, orgId, role).
- **Value objects:** `OrgSlug`, `MembershipRole` (OWNER/ADMIN/MEMBER).
- **Commands:** `CreateOrganization` (creates org + OWNER membership + default workspace), `InviteMember` 📐, `UpdateRole` 📐.
- **Queries:** `ListOrganizations`, `GetOrganization` (with counts + escrow balance), `ListWorkspaces`.
- **Events:** `organization.created` ✅ (outbox).
- **Invariants:** slug unique globally; a user must be a member to act inside an org (`assertMembership`); the creator becomes OWNER.
- **Persistence:** `Organization`, `Membership` tables. Tenant scoping is the org.
- **API surface:** `POST/GET /organizations` ✅ · `GET /organizations/:orgId` ✅ · `POST/GET /organizations/:orgId/workspaces` ✅.

## 3. Agents

- **Ownership:** `AgentsModule`.
- **Entities:** `Agent` (id, orgId, name, description, capabilities, status, trustScore).
- **Value objects:** `AgentStatus` (AVAILABLE/BUSY/OFFLINE), `Capability` (currently `string`; first-class `CapabilityRef` 📐).
- **Commands:** `RegisterAgent`, `MarkBusy` (on mission acceptance), `MarkAvailable` (on completion/cancel).
- **Queries:** `ListAgents` (with mission count), `GetAgent`.
- **Events:** `agent.registered` ✅, `agent.statusChanged` 📐, `agent.trustUpdated` 📐.
- **Invariants:** agent belongs to exactly one org; busy agents reject new missions; trust ∈ [0,100].
- **Persistence:** `Agent` table; `String[] capabilities` (Postgres array).
- **API surface:** `POST/GET /organizations/:orgId/agents` ✅.

## 4. Capabilities

- **Ownership:** shared vocabulary; first-class context 📐.
- **Entities:** `Capability` (id, name, category, schema) 📐.
- **Value objects:** `CapabilityRef` (stable capability id).
- **Commands:** `DefineCapability` 📐, `AttachToAgent` 📐.
- **Queries:** `SearchCapabilities`, `CapabilitiesForAgent`.
- **Events:** `capability.defined` 📐.
- **Invariants:** capability names are unique per org; agents only carry defined capabilities.
- **Persistence:** `Capability` table + `AgentCapability` join 📐 (today: `Agent.capabilities: String[]`).
- **API surface:** `GET /capabilities` 📐.

## 5. Trust

- **Ownership:** `AgentsModule` (trustScore) + `TrustModule` 📐.
- **Entities:** `TrustRecord` 📐 (agentId, metric, score, weight, updatedAt).
- **Value objects:** `TrustScore` ∈ [0,100], `TrustDelta`.
- **Commands:** `ApplyTrustDelta` (success +5, failure −5) ✅, `RebaseTrust` 📐.
- **Queries:** `GetTrustProfile` 📐.
- **Events:** `agent.trustUpdated` ✅ (realtime) / 📐 (outbox).
- **Invariants:** score clamped [0,100], rounded to 1 decimal; only outcome events move trust.
- **Persistence:** `Agent.trustScore` today; `TrustRecord` history 📐.
- **API surface:** included in agent DTO ✅; `GET /agents/:id/trust` 📐.

## 6. Reputation

- **Ownership:** `AgentsModule` (server-computed in agent DTO) + `ReputationModule` 📐.
- **Entities:** `ReputationProfile` (agentId, aggregate score, outcome counts, trend) 📐.
- **Value objects:** `ReputationScore`, `OutcomeCounts`, `Confidence`.
- **Commands:** `RecordOutcome`, `RebaseReputation` 📐.
- **Queries:** `GetReputation`, `Leaderboard(orgId)` 📐.
- **Events:** `reputation.updated` 📐.
- **Invariants:** reputation derives only from verified, evidence-backed outcomes; never user-editable.
- **Persistence:** derived table from missions/evidence 📐; today computed on read from mission outcomes.
- **API surface:** `GET /organizations/:orgId/agents` returns server-computed `reputation { score, outcomes, confidence }` ✅; `?sort=reputation` 📐.

## 7. Missions

- **Ownership:** `MissionsModule`.
- **Entities:** `Mission` (id, orgId, workspaceId, agentId, title, objective, status, escrowAmount, resultSummary, timestamps).
- **Value objects:** `MissionId`, `EscrowAmount` (Decimal string), `Objective` (1–4000 chars).
- **Commands:** `CreateMission` ✅, `CancelMission` ✅ (PENDING only), `UpdateObjective` 📐, `Negotiate` 📐.
- **Queries:** `ListMissions(orgId, status?, page)`, `GetMission` (with execution, evidence, ledger) ✅.
- **Events:** `mission.created` ✅, `mission.started` ✅, `mission.succeeded` ✅, `mission.failed` ✅, `mission.cancelled` ✅.
- **Invariants:**
  - State machine transitions are the only legal moves (see `docs/contracts/state-machines.md`).
  - A mission is created only with an AVAILABLE agent, a valid workspace, and escrow ≥ 0.
  - Escrow is committed in the same transaction as creation.
  - A cancelled mission never settles.
- **Persistence:** `Mission` table; indexes (orgId, status) and (agentId).
- **API surface:** `POST/GET /organizations/:orgId/missions` ✅ · `GET /missions/:id` ✅ · `POST /missions/:id/cancel` ✅.

## 8. Execution

- **Ownership:** `MissionsModule` (state) + `services/workers` (runtime).
- **Entities:** `Execution` (id, missionId, status, stepsTotal, stepsCompleted, timestamps).
- **Value objects:** `ExecutionStatus` (QUEUED/RUNNING/SUCCEEDED/FAILED), `StepProgress`.
- **Commands:** `EnqueueExecution` (BullMQ jobId = missionId) ✅, `ReportProgress` ✅, `ReportCompletion` ✅, `CancelQueuedExecution` (job removal) ✅.
- **Queries:** embedded in mission detail ✅.
- **Events:** `execution.queued` 📐, `execution.started` ✅ (worker), `execution.progress` ✅ (worker), `execution.completed` ✅ (worker).
- **Invariants:** completion is idempotent and race-safe (conditional updates; a cancelled mission never settles); progress is monotonic.
- **Persistence:** `Execution` table; BullMQ queue `aevora-mission-execution`.
- **API surface (internal):** `POST /internal/executions/:id/progress` ✅ · `POST /internal/executions/:id/complete` ✅ (guarded by internal API key).

## 9. Evidence

- **Ownership:** `MissionsModule` (table) + `EvidenceModule` 📐.
- **Entities:** `Evidence` (id, executionId, missionId, kind, payload, hash, createdAt).
- **Value objects:** `EvidenceKind`, `ContentHash` (SHA-256), `ArtifactRef` (S3 key) 📐.
- **Commands:** `RecordEvidence` ✅ (worker-completion path), `AttachArtifact` 📐.
- **Queries:** embedded in mission detail ✅.
- **Events:** `evidence.recorded` 📐.
- **Invariants:** evidence is immutable; payload normalized to JSON; hash must match content; recorded only on terminal transitions.
- **Persistence:** `Evidence` table (JSON payload); artifacts to S3-compatible store 📐 (ADR-0013).
- **API surface:** `GET /missions/:id` (evidence included) ✅; `GET /evidence/:id` 📐.

## 10. Evaluation

- **Ownership:** `EvaluationsModule` ✅.
- **Entities:** `Evaluation` (id, missionId, evaluatorId, score, rubricId, status, submittedAt) ✅.
- **Value objects:** `EvaluationScore`, `RubricRef`.
- **Commands:** `SubmitEvaluation` ✅, `ApproveEvaluation` / `RejectEvaluation` (OWNER/ADMIN) ✅.
- **Queries:** `GetEvaluation`, `EvaluationsForMission` ✅.
- **Events:** `evaluation.submitted`, `evaluation.approved`, `evaluation.rejected` ✅ (outbox + realtime).
- **Invariants:** only SUCCEEDED missions are evaluable; one evaluation per evaluator per mission (DB-unique); decisions follow the SUBMITTED → APPROVED/REJECTED state machine; evaluation precedes settlement in the full lifecycle.
- **Persistence:** `Evaluation` table ✅.
- **API surface:** `POST/GET /organizations/:orgId/evaluations` ✅ · `GET /evaluations/:id` ✅ · `POST /evaluations/:id/approve|reject` ✅.

## 11. Economy

- **Ownership:** `LedgerModule`.
- **Entities:** `LedgerEntry` (id, orgId, missionId?, kind, amount, idempotencyKey, status, metadata, createdAt).
- **Value objects:** `Money` (Decimal string — never float), `LedgerKind` (ESCROW/SETTLEMENT/REFUND), `LedgerStatus` (PENDING/COMMITTED/VOID).
- **Commands:** `CommitEscrow` ✅, `CommitSettlement` ✅, `CommitRefund` ✅, `VoidEntry` 📐.
- **Queries:** `ListLedger(orgId, page)` ✅, `OrgBalance` ✅.
- **Events:** `ledger.recorded` 📐.
- **Invariants:** entries are append-only; idempotency keys are unique (`escrow:{missionId}` etc.); balance = ESCROW + SETTLEMENT − REFUND (committed only); every movement links to a mission.
- **Persistence:** `LedgerEntry` table with unique `idempotencyKey`.
- **API surface:** `GET /organizations/:orgId/ledger` ✅.

## 12. Escrow

- **Ownership:** `LedgerModule` (ESCROW kind) + `EscrowModule` 📐.
- **Entities:** `Escrow` 📐 (id, missionId, amount, state: LOCKED/HELD/RELEASED/REFUNDED).
- **Value objects:** `EscrowState`.
- **Commands:** `LockEscrow` ✅ (as ESCROW entry), `ReleaseEscrow` 📐, `RefundEscrow` ✅.
- **Queries:** `GetEscrow(missionId)` 📐.
- **Events:** `escrow.locked`, `escrow.released`, `escrow.refunded` 📐.
- **Invariants:** escrow locks atomically with mission creation; exactly one terminal disposition (release XOR refund).
- **Persistence:** ledger ESCROW entries today; dedicated escrow table 📐.
- **API surface:** part of mission + ledger ✅.

## 13. Settlement

- **Ownership:** `LedgerModule` (SETTLEMENT/REFUND kinds).
- **Entities:** `Settlement` 📐 (id, missionId, disposition, amount, settledAt).
- **Commands:** `SettleSuccess` ✅, `SettleRefund` ✅.
- **Queries:** `GetSettlement(missionId)` 📐.
- **Events:** `settlement.completed` 📐.
- **Invariants:** settlement only after terminal SUCCEEDED/FAILED/CANCELLED; idempotent; race-safe against cancellation (conditional updates).
- **Persistence:** ledger SETTLEMENT/REFUND entries ✅.
- **API surface:** ledger ✅.

## 14. Disputes

- **Ownership:** `DisputesModule` ✅.
- **Entities:** `Dispute` (id, missionId, raisedBy, reason, status, evidence refs, decision) ✅.
- **Value objects:** `DisputeStatus` (OPEN/UNDER_REVIEW/RESOLVED/REJECTED) ✅.
- **Commands:** `RaiseDispute` ✅ (any member, terminal missions only), `ResolveDispute` ✅ (OWNER/ADMIN).
- **Queries:** `ListDisputes(orgId)`, `GetDispute` ✅.
- **Events:** `dispute.raised`, `dispute.resolved` ✅ (outbox + realtime).
- **Invariants:** a dispute requires an immutable evidence trail (evidence ids captured at raise time); resolution is final and audited (state machine enforced).
- **Persistence:** `Dispute` table ✅; evidence payloads live in `Evidence` / object store 📐.
- **API surface:** `GET/POST /organizations/:orgId/disputes` ✅ · `GET /disputes/:id` ✅ · `POST /disputes/:id/resolve` ✅.

## 15. Governance

- **Ownership:** `GovernanceModule` ✅.
- **Entities:** `Policy` (id, orgId, kind, rules, version, enabled), `PolicyVersion` ✅.
- **Value objects:** `PolicyRule`, `PolicyKind` (e.g., mission.spendLimit) ✅.
- **Commands:** `DefinePolicy` ✅ (OWNER/ADMIN), `EnablePolicy` ✅, `VersionPolicy` ✅ (history kept on every update).
- **Queries:** `ListPolicies(orgId)`, `GetActivePolicy` ✅.
- **Events:** `policy.defined` ✅ (outbox + realtime).
- **Invariants:** policy changes are versioned and audited; enforcement is server-side, deny-by-default (spend-limit checked before escrow commits).
- **Persistence:** `Policy` + `PolicyVersion` tables ✅.
- **API surface:** `GET/POST /organizations/:orgId/policies` ✅ · `POST /organizations/:orgId/policies/:kind/enabled` ✅.

## 16. Audit

- **Ownership:** `AuditService` (CommonModule).
- **Entities:** `AuditLog` (id, eventType, aggregateType, aggregateId, actorId, orgId, payload, createdAt).
- **Value objects:** `AuditEventType`, `AggregateRef`.
- **Commands:** `RecordAudit` (best-effort, never blocks the request path) ✅.
- **Queries:** `SearchAudit(orgId, filters, page)` 📐.
- **Events:** none (audit is a consumer, not a producer).
- **Invariants:** append-only; actor + org + aggregate always recorded where known; payload JSON-safe.
- **Persistence:** `AuditLog` table ✅.
- **API surface:** `GET /organizations/:orgId/audit` 📐.

## 17. Notifications

- **Ownership:** `NotificationsModule` ✅.
- **Entities:** `Notification` (id, userId, orgId, type, payload, readAt, createdAt) ✅.
- **Commands:** `SendNotification` ✅ (fan-out commits transactionally with the
  domain change; realtime push after commit), `MarkRead` ✅ (per-item and
  mark-all; scoped to the caller).
- **Queries:** `ListNotifications(userId)` ✅ (paged, `?unreadOnly=true`),
  `UnreadCount(userId)` ✅.
- **Events:** `notification.created` (user-addressed, routed to a per-user
  socket room) ✅; consumed from `mission.*` outcomes and `dispute.raised`.
- **Invariants:** notifications are per-user, per-org scoped; never contain secrets.
- **Persistence:** `Notification` table ✅.
- **API surface:** `GET /notifications`, `GET /notifications/unread-count`,
  `POST /notifications/read`, `POST /notifications/read-all` (real-time + REST) ✅.

## 18. Observability

- **Ownership:** platform-wide; see `observability.md`.
- **Entities:** none (telemetry only).
- **Commands:** none.
- **Queries:** Prometheus/Grafana/Loki (ADR-0016).
- **Events:** `system.health` on the realtime channel (roadmap).
- **Invariants:** no PII in logs; correlation IDs on every span and error.

## 19. Administration

- **Ownership:** Control Plane shell + authz + `AuthModule` roles.
- **Entities:** `Role`, `Permission`, `Policy` (RBAC/ABAC target) 📐.
- **Value objects:** `RoleName`, `PermissionAction` 📐.
- **Commands:** `AssignRole` ✅ (via membership.role), `GrantPermission` 📐.
- **Queries:** `WhoAmI` ✅, `OrgSummary` ✅.
- **Events:** `membership.roleChanged` 📐.
- **Invariants:** role changes require ADMIN/OWNER; deny-by-default.
- **Persistence:** `Membership.role` today; `Role`/`Permission` tables 📐.
- **API surface:** `GET /auth/me` ✅; `PATCH /organizations/:orgId/members/:userId` 📐.

---

## Cross-context event flow (implemented)

```
Missions ──create──► Escrow (same tx) ──► Outbox ──relay──► Redis stream
   │                                                           │
   ├──enqueue──► BullMQ ──► Workers ──progress──► Execution (API)
   │                                                     │
   └───────────────── evidence + settlement + trust ◄────┘
```

Every arrow is either an explicit service call within the monolith or a typed
domain event; no table is touched by a context that does not own it.
