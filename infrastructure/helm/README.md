# Aevora Helm Charts

Charts per workload under `charts/`:

| Chart | Workload | Notes |
|---|---|---|
| `aevora-api` | API (modular monolith) | Deployment, Service, HPA, PDB, NetworkPolicy, ConfigMap, Secret refs, probes, pre-install migration Job |
| `aevora-realtime` | Socket.IO gateway | Deployment, Service, HPA, PDB, NetworkPolicy, probes |
| `aevora-workers` | BullMQ consumers | Deployment (headless metrics Service), HPA, PDB, NetworkPolicy, probes |
| `aevora-control-plane` | Next.js UI (stateless) | Deployment, Service, Ingress, HPA, PDB, NetworkPolicy |

## Environments

Overlays in `deploy/{dev,staging,prod}/` are values differences, not forks.

```bash
# Lint + render + schema-validate (same as CI)
helm lint infrastructure/helm/charts/aevora-api
helm template aevora-api infrastructure/helm/charts/aevora-api \
  -f deploy/dev/aevora-api.yaml --namespace aevora-dev

# Deploy (staging example)
helm upgrade --install --wait \
  --namespace aevora-staging \
  -f deploy/staging/aevora-api.yaml \
  infrastructure/helm/charts/aevora-api aevora-api
```

## Secrets

- **Dev** overlay sets `secrets.create: true` with dev-only credentials.
- **Staging/Prod** set `secrets.create: false` and `secrets.existingSecret: <name>`.
  The Secret is created out-of-band (Vault, SealedSecrets, SOPS) — plaintext
  production credentials never enter Git.

## Migrations

`aevora-api` ships a `migrate` Job (helm hook `pre-install,pre-upgrade`) that
runs `prisma migrate deploy` from the `migrate` image stage. Rollout waits for
the hook (`--wait`). The app container never runs migrations.

## HPA / autoscaling

- API, realtime, control-plane: CPU utilization (safe default).
- Workers: CPU today; **queue depth (`aevora_worker_queue_depth`) is the truest
  load signal** — wire a KEDA `ScaledObject` to scale on it (roadmap).

## NetworkPolicy

Deny-by-default per workload. Ingress sources are scoped to the Control Plane
and (optionally) the ingress-controller namespace via
`networkPolicy.extraIngressNamespaceSelectors`. Egress is limited to
Postgres/Redis/API/DNS. Prometheus is allowed to scrape the metrics ports.

## Image builds

Dockerfiles are multi-stage and non-root (see repo root `.dockerignore`):

- `apps/api/Dockerfile` — targets: `runtime` (app), `migrate` (prisma CLI job)
- `services/realtime/Dockerfile`
- `services/workers/Dockerfile`
- `apps/control-plane/Dockerfile` — Next.js standalone output
