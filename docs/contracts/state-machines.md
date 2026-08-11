# State Machines

Validation for illegal transitions is generated from the transition tables in
`@aevora/domain` (`MISSION_TRANSITIONS`, `EXECUTION_TRANSITIONS`) via
`assertTransition`/`canTransition` — the backend state machine is authoritative.

## Mission — implemented (authoritative today)

```
PENDING ──► RUNNING ──► SUCCEEDED
   │            │
   │            └──► FAILED
   └──► CANCELLED
```

| From | Allowed |
|---|---|
| PENDING | RUNNING, CANCELLED |
| RUNNING | SUCCEEDED, FAILED, CANCELLED* |
| SUCCEEDED / FAILED / CANCELLED | — (terminal) |

\* RUNNING → CANCELLED is reserved for operator cancellation of an in-flight
execution (roadmap); today cancellation requires PENDING and removes the queued
job.

**Guards:** creation requires an AVAILABLE agent + valid workspace + escrow ≥ 0
(escrow committed in the same transaction). Cancellation is PENDING-only and
refunds escrow. Completion is idempotent and race-safe: conditional updates
prevent a cancelled mission from settling.

## Execution — implemented

```
QUEUED ──► RUNNING ──► SUCCEEDED
              │
              └──► FAILED
```

Progress is monotonic (`stepsCompleted` never decreases). Completion is
idempotent (terminal executions report once).

## Agent status — implemented

```
AVAILABLE ◄──► BUSY        (mission dispatch / completion or cancellation)
OFFLINE ──► AVAILABLE       (operator action, roadmap)
```

A BUSY agent rejects new missions. Trust score ∈ [0,100] moves +5 on success,
−5 on failure (clamped, one decimal).

## Ledger — implemented

Kinds: `ESCROW` (locked at mission creation) → terminal disposition is exactly
one of `SETTLEMENT` (success) or `REFUND` (failure/cancellation). Entries are
append-only; statuses PENDING → COMMITTED (→ VOID, roadmap).

## Mission lifecycle — target (roadmap, contract-defined)

The implemented machine is a subset of the full lifecycle. Mapping
(`MISSION_LIFECYCLE_MAP` in `@aevora/domain`):

```
CREATED ─► NEGOTIATING ─► ACCEPTED ─► FUNDED ─► EXECUTING ─► EVALUATING ─► SETTLING ─► COMPLETED
   │           │            │          │          │            │            │
   └───────────┴────────────┴──────────┴──────────┼────────────┴────────────┴──► (terminal failure/cancel paths)
```

| Target stage | Current state | Notes |
|---|---|---|
| CREATED | PENDING | record + escrow |
| NEGOTIATING | PENDING | acceptance flow (roadmap) |
| ACCEPTED | PENDING | agent accepts (roadmap) |
| FUNDED | PENDING | escrow confirmed |
| EXECUTING | RUNNING | worker in progress |
| EVALUATING | RUNNING | evaluation gate before settlement (roadmap) |
| SETTLING | RUNNING | settlement in flight (roadmap) |
| COMPLETED | SUCCEEDED | terminal success |

Valid failure/dispute/cancellation exits from any pre-terminal stage map onto
`FAILED` (with `reason`) or `CANCELLED` (with refund). Disputes may reopen a
terminal mission into an adjudication sub-state (roadmap, `DisputeStatus`).

**Migration:** evolving the machine is additive (new intermediate states) —
existing rows map to CREATED/EXECUTING/COMPLETED as above; no data migration
beyond new columns.
