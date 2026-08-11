# ADR-0015: Kubernetes deployment model — Helm, HPA, PDB, NetworkPolicy

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

The brief mandates Docker, Kubernetes, Helm, horizontal scaling, and secure
deploys. The repo currently ships `docker-compose.yml` for local dev; the
production topology needs a templated, overlay-driven deployment model.

## Decision

- **Helm charts** per workload (`aevora-api`, `aevora-realtime`,
  `aevora-workers`) under `infrastructure/helm/charts/`, with environment
  overlays in `deploy/{dev,staging,prod}/values.yaml`.
- Each chart ships `Deployment` + `Service` + **HPA** + **PDB** +
  **NetworkPolicy** + probes + resource limits.
- **Pipeline:** GH Actions (CI) → registry → `helm upgrade` (CD), staging
  automatic, production gated by approval.
- **Migrations:** a dedicated pre-deploy job runs `prisma migrate deploy`;
  rollout waits for it (Helm hook / ArgoCD pre-sync).
- Postgres/Redis: managed services in prod (provider via gravity-indexed
  comparison) or in-cluster operators for self-managed.

## Consequences

- Environments are values differences, not config forks.
- Horizontal scaling is declarative (HPA); connection load scales realtime,
  CPU scales API, queue depth scales workers (roadmap: KEDA).
- One more toolchain to learn (Helm), but it is the requested deliverable;
  `helm` CLI availability is a documented prerequisite.

## Alternatives considered

- Plain manifests — no templating; per-env drift.
- Kustomize — viable alternative; Helm chosen for ecosystem + brief alignment.
- Terraform for app deploy — heavier; reserved for infrastructure provisioning.
