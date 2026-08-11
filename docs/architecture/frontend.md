# Aevora — Frontend Architecture (Control Plane)

> **Phase:** PROMPT 02 — Frontend target architecture.
> The Control Plane is a **modular monolith UI**: one Next.js app, one design
> system, domain-oriented feature modules. It consumes backend contracts and
> never invents domain models.

---

## 1. Stack (target)

| Concern | Choice | Status |
|---|---|---|
| Framework | Next.js (App Router), React 19, TypeScript strict | ✅ in use |
| Styling | Tailwind CSS v4 | ✅ in use |
| Primitives | Radix UI via shadcn/ui-style components | 📐 roadmap (see §5) |
| Design system | `@aevora/ui` (source-consumed package) | ✅ in use |
| Server state | TanStack Query | ✅ in use |
| Tables | TanStack Table | 📐 roadmap |
| Client state | Zustand | 📐 roadmap |
| Forms | React Hook Form | 📐 roadmap |
| Validation | Zod (schemas from `@aevora/contracts`) | ✅ in use |
| E2E | Playwright | 📐 roadmap |

## 2. State architecture (strict separation)

| State kind | Owner | Notes |
|---|---|---|
| **Server state** | TanStack Query | All data fetched from the API. Never copied into Zustand. |
| **Client/UI state** | Zustand | Modal open states, ephemeral filters, selection, connection status. |
| **Navigation/shareable state** | URL + search params | Page, filters, sorting, selected mission — deep-linkable. |
| **Form state** | React Hook Form | Local to the form; submitted via mutations. |
| **Validation** | Zod | Same schemas as the backend (`@aevora/contracts`) — one source of truth. |

**Rules:**
- A fetch result appears in exactly one query key and is invalidated by
  mutations and realtime events (`useLiveInvalidation`).
- Zustand stores contain no API data; they hold UI truth only.
- Anything the user should be able to share/bookmark lives in the URL.

## 3. Data-fetching model

- **Shell & read-mostly pages:** React Server Components where possible; data via
  server-side `fetch` to the API (auth via cookie/forwarded token — roadmap).
- **Interactive pages (today):** client components + TanStack Query with typed
  hooks in `lib/queries.ts`; `z.infer` types from `@aevora/contracts`.
- **Realtime → cache:** the realtime client feeds `useLiveInvalidation`, which
  invalidates the affected query keys on `mission.*` / `execution.*` /
  `agent.*` / `ledger.*` events — the cache is the single surface the UI reads.

## 4. Application structure

```
apps/control-plane/
├── app/                    # App Router routes (login, dashboard, agents, missions, ledger)
│   └── (app)/              # authenticated shell (sidebar, auth redirect)
├── components/             # cross-page UI (LiveFeed, StatCard, …)
├── lib/
│   ├── api.ts              # typed fetch client + token handling
│   ├── queries.ts          # TanStack Query hooks + live invalidation
│   ├── realtime.tsx        # Socket.IO client provider/context
│   └── types.ts            # client DTO shapes (mirrors @aevora/contracts)
├── features/               # 📐 domain modules: agents/, missions/, ledger/, audit/, …
└── e2e/                    # 📐 Playwright suites
```

Roadmap: promote `features/<domain>/` per bounded context (agents, missions,
economy, governance, audit, observability), each owning its components,
hooks, and route segments, consuming shared contracts.

## 5. Design system

- `@aevora/ui` is source-consumed (`exports → ./src/index.tsx`) and compiled by
  the app's Tailwind v4 build (`@source` directive).
- **Roadmap:** add Radix UI primitives (Dialog, DropdownMenu, Select, Tabs,
  Toast) and shadcn/ui conventions (registry-style `components/ui/*` that wrap
  Radix + Tailwind) so the system stays consistent as screens multiply.
- Theming: dark-first zinc + emerald accent (see `app/globals.css`).

## 6. Realtime consumption

- `RealtimeProvider` owns the socket lifecycle (token-reactive connect/disconnect,
  auto-reconnect with backoff, org-scoped events).
- `LiveFeed` renders a bounded ring buffer (≤120 events).
- Every event flows through TanStack Query invalidation — components read the
  cache, never the socket directly (see `realtime.md`).

## 7. Testing

- Unit: Vitest for pure logic (formatting, derived state).
- Component: Vitest + Testing Library (roadmap).
- E2E: **Playwright** covering the money path: login → create mission → observe
  execution → evidence → settlement (roadmap).
- Contract: generated types + `z.infer` ensure the UI compiles only against
  schemas the backend validates.

## 8. Accessibility & performance

- Radix primitives are ARIA-correct; focus rings are explicit.
- Route segments are code-split automatically by Next.
- Tables are server-paginated; large lists never render whole datasets.
