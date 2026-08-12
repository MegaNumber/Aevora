# Aevora — Deployment Architecture

> **Phase:** PROMPT 09 — Implemented. **Decision:** Multi-stage non-root Docker
> images → GitHub Actions CI (build + scan + Helm validation) → GHCR → Helm
> charts with overlays → Kubernetes behind an ingress gateway (ADR-0015).
> Dockerfiles: `apps/*/Dockerfile`, `services/*/Dockerfile`. Charts:
> `infrastructure/helm/` (see its README). Overlays: `deploy/{dev,staging,prod}`.

---

## 1. Pipeline

```
Developer ──► git push ──► CI (GitHub Actions)
                              │  install (frozen lockfile)
                              │  prisma generate
                              │  typecheck · lint · test · build
                              │  container build (4 images) + trivy scan
                              │  helm lint · helm template · kubeconform
                              ▼
                      Container registry (GHCR)
                              │  (multi-stage, non-root, prod deps only)
                              ▼
                      Helm upgrade (dev/staging/prod overlays) — cd.yml
                              ▼
                      Kubernetes cluster
                              │  ingress gateway (TLS) → services
                              ▼
                      API · Realtime · Workers · Control Plane
                      (+ Postgres/Redis, managed or in-cluster)
```

Environments are **overlays, not forks**: `deploy/dev|staging|prod` provide
values differences (replicas, resources, domains, secrets) over one chart set.
CD gates: staging deploys on push to main (after CI); production deploys
require an approval (GitHub environment + `workflow_dispatch`).

## 2. Deployables (workloads)

| Workload | Image | Ports | Scale | Notes |
|---|---|---|---|---|
| `aevora-api` | Node 24 (distroless-slim) | 4000 (HTTP), 9464 (metrics) | HPA on CPU | global prefix `/api/v1` |
| `aevora-realtime` | Node 24 | 5000 (WS) | HPA on connections | Redis adapter |
| `aevora-workers` | Node 24 | none | Deployment (concurrency per pod) | BullMQ consumers |

## 3. Helm structure (implemented)

```
infrastructure/helm/charts/
├── aevora-api/            # + pre-install/pre-upgrade migrate Job (hook)
├── aevora-realtime/
├── aevora-workers/
└── aevora-control-plane/  # stateless Next.js standalone
infrastructure/helm/README.md
```

Each chart ships: `Deployment`, `Service`, `HorizontalPodAutoscaler`,
`PodDisruptionBudget`, `NetworkPolicy`, `ConfigMap`, Secret references,
probes, resource requests/limits, and a least-privilege `ServiceAccount`.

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

`docker-compose.yml` runs Postgres 16 + Redis 7 by default; the `app` profile
adds containerized API/realtime/workers/Control Plane/migrate, and the
`observability` profile adds the OTel collector, Prometheus, Alertmanager,
Loki, Tempo, Promtail, and Grafana (:3001). `pnpm dev` still runs everything
from source. The Helm overlay values mirror the compose defaults so dev/prod
drift stays minimal.
