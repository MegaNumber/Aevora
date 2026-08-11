# ADR-0013: Object storage — S3-compatible, MinIO dev → Cloudflare R2 prod

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

Evidence and execution artifacts (logs, reports, payloads) will outgrow JSON
columns. The platform needs durable, tenant-scoped, immutable object storage
with local-dev parity. Provider choice researched via gravity index.

## Decision

- **S3-compatible API as the abstraction** (AWS SDK v3 `@aws-sdk/client-s3` or
  equivalent), so any S3-compatible backend is a config change.
- **Local dev:** MinIO container (S3-compatible) in `docker-compose`.
- **Production (researched):** **Cloudflare R2** — S3-compatible with zero
  egress fees; alternative managed options considered: Google Cloud Storage,
  Supabase Storage, Azure Blob. Final provider pinned by a gravity-indexed
  comparison at integration time (per operating rules).
- Objects are **immutable**: key = `{orgId}/{aggregateType}/{aggregateId}/{hash}.{ext}`;
  the DB stores the object ref + content hash; deletion is soft (roadmap: WORM
  policy for evidence).

## Consequences

- Evidence scales beyond JSON; hash-verifiable integrity.
- Dev/prod parity via the S3 abstraction.
- One new dependency surface; guarded by a narrow `ObjectStore` interface so the
  backend can swap without touching domain code.

## Alternatives considered

- Postgres BYTEA/JSON only — fine today, unworkable for real artifacts.
- Single-vendor lock-in (direct R2 SDK everywhere) — avoid; abstraction first.
