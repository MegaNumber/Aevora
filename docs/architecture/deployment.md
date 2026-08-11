# Aevora — Deployment Architecture

> **Phase:** PROMPT 02 — Deployment target. **Decision:** Docker images →
> GitHub Actions CI → container registry → Kubernetes (Helm) behind an ingress
> gateway (ADR-0015).

---

## 1. Pipeline

```
Developer ──► git push ──► CI (GitHub Actions)
                              │  install (frozen lockfile)
                              │  prisma generate
                              │  typecheck · lint · test · build
                              │  security scan (grype/trivy) 📐
                              ▼
                      Container registry
                              │  (multi-stage, non-root, distroless-slim)
                              ▼
                      Helm upgrade (dev/staging/prod overlays)
                              ▼
                      Kubernetes cluster
                              │  ingress gateway (TLS) → services
                              ▼
                      API · Realtime · Workers (+ Postgres/Redis, managed or in-cluster)
```

Environments are **overlays, not forks**: `deploy/dev|staging|prod` provide
values differences (replicas, resources, domains, secrets) over one chart set.
CD gates: staging deploys on push to main (after CI); production deploys require
an approval.

## 2. Deployables (workloads)

| Workload | Image | Ports | Scale | Notes |
|---|---|---|---|---|
| `aevora-api` | Node 24 (distroless-slim) | 4000 (HTTP), 9464 (metrics) | HPA on CPU | global prefix `/api/v1` |
| `aevora-realtime` | Node 24 | 5000 (WS) | HPA on connections | Redis adapter |
| `aevora-workers` | Node 24 | none | Deployment (concurrency per pod) | BullMQ consumers |

## 3. Helm structure (target)

```
infrastructure/helm/
├── charts/
│   ├── aevora-api/
│   ├── aevora-realtime/
│   └── aevora-workers/
└── (shared infra deps: postgres/redis or managed references)
deploy/
├── dev/values.yaml
├── staging/values.yaml
└── prod/values.yaml
```

Each chart ships: `Deployment`, `Service`, `HorizontalPodAutoscaler`,
`PodDisruptionBudget`, `NetworkPolicy`, probes, resource requests/limits, and
RBAC (least privilege).

## 4. Kubernetes hardening

- **HPA:** API + realtime scale on CPU/connections; workers scale by queue depth
  (roadmap: KEDA).
- **PDB:** `minAvailable: 1` on API/realtime so deploys and node drains never
  drop the control surface.
- **NetworkPolicy:** deny-by-default; allow only `ingress → api`,
  `api → db/redis`, `workers → db/redis/api(internal)`, `realtime → redis`.
- **Probes:** liveness = `/api/v1/health` (API) / TCP (realtime); readiness =
  DB-connectivity-aware health (degraded ≠ dead — the health endpoint returns
  `degraded` with DB down but stays alive).
- **Resources:** requests/limits per workload; workers bounded by concurrency
  and limiter.
- **Topology:** pods spread across zones (`topologySpreadConstraints`); PDB +
  `maxUnavailable: 0` during migrations (migration job runs before rollout via
  Helm hook / ArgoCD pre-sync).

## 5. Database & migrations in deploy

- Migrations are **committed artifacts** (`apps/api/prisma/migrations/`) and are
  applied by a dedicated `migrate` job (`prisma migrate deploy`) — never by the
  API pod at startup.
- Postgres/Redis: managed services in prod (provider selection via
  gravity-indexed comparison before integration) or in-cluster operators for
  self-managed environments.

## 6. Secrets in deploy

- K8s Secrets (or vault) per environment; referenced by env vars; never in
  values.yaml or images.

## 7. Zero-downtime characteristics

- Replicas ≥ 2 for API and realtime; PDBs; rolling updates with readiness gates.
- Realtime connections survive deploys via the Redis adapter (rooms outlive a
  replica; clients reconnect to survivors).
- Idempotent workers retry in-flight jobs across restarts (BullMQ attempts/backoff).

## 8. Local dev parity

`docker-compose.yml` runs Postgres 16 + Redis 7 with healthchecks; `pnpm dev`
runs API, realtime, workers, and the Control Plane locally. The Helm overlay
values mirror the compose defaults so dev/prod drift stays minimal.
