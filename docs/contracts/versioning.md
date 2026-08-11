# Versioning & Compatibility

Three contract layers evolve on their own cadence: **API DTOs**, **event
schemas**, and **domain types**. Rules below keep them compatible without
coordinated releases.

## Guiding rule

> **Additive by default. Breaking only under a new version. Consumers tolerate
> compatible evolution.**

## API

- URL-prefix major version: `/api/v1`. Breaking request/response changes ship
  under `/api/v2`; the old prefix is deprecated, never mutated in place.
- Additive changes (new optional fields, new endpoints, new enum values that
  consumers treat as opaque) are backward-compatible and do not bump the prefix.
- Generated OpenAPI documents the version; clients regenerate against it.

## Events

- The **envelope** is versioned by `schemaVersion` (currently 1) — additive
  envelope fields only.
- **Payloads** evolve additively: new optional fields; relaxed constraints only.
- **Breaking payload changes** introduce a new event type
  (`mission.completed.v2`) and keep the old type emitting unchanged until all
  consumers migrate.
- Consumers must ignore unknown fields and tolerate additional enum values.
- `parseEvent` rejects only structurally invalid payloads — it never fails on
  unknown extra fields.

## Domain types (`@aevora/domain`)

- Enums are tuples (`as const`) — adding a value is additive; removing or
  renaming is breaking and coordinated via a major workspace version.
- State machines: new states are added with explicit transition entries; the
  implemented machine remains authoritative until the target lifecycle
  (state-machines.md) ships behind a migration.

## Realtime messages

- `version` field (currently 1) on every message; additive only. Clients render
  what they know and ignore the rest; authoritative state always comes from the
  cache, so message shape changes never break the UI.

## Contract tests as the gate

- `packages/events` and `packages/contracts` run schema tests in CI; a
  breaking change to a consumed schema fails the build, not production.
- The Control Plane compiles against `z.infer` of the same schemas — drift is a
  compile error.
