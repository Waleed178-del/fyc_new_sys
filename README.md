# FYC Aviation OS

A three-layer aviation operating system modeled on the **Leon PRO** architectural ceiling:

1. **Operational Core (`@fyc/shared`, `apps/api/src/store/ledger.ts`):** Stateful ledger for OPS & Dispatch (Flight Watch, Checklists, Movement messages), Crew & Regulatory FTL/FDP/Rest compliance + Auto-Rostering, Fleet MTOW Tiering (€350 / €535 / €929), MEL/HIL maintenance tracking, and Charter Quoting (Avinode sync).
2. **Deterministic Backbone (`apps/api/src/graphql/schema.ts`, `/api/pipelines/*`):** GraphQL API, Webhook subscriptions, SSIM/ASM/SSM schedule ingestion, External IROPS Solver hook, and BI/Audit Data Warehouse snapshot export.
3. **Dual-Mode Agentic Layer (`apps/api/src/wingman/engine.ts`, `apps/api/src/mcp/server.ts`):**
   - **Wingman AI:** Role-scoped in-app assistant with 3M monthly token pool tracking and zero-training policy.
   - **FYC MCP Server:** Scoped read/write tools with strict RBAC, SANDBOX dry-run isolation, and mandatory `idempotencyKey` production write gates to prevent duplicate flight legs.

## Quick Start

```bash
npm install
npm run build
npm test
npm run dev
```

- **API + GraphQL:** `http://localhost:4000` (`/graphql`, `/api/overview`, `/api/wingman/chat`, `/api/mcp/invoke`)
- **Web Console:** `http://localhost:5173`

## CI & Verification

GitHub Actions (`.github/workflows/ci.yml`) runs on every `push` and `pull_request` using Node.js 22 (`ubuntu-latest`) and executes:

```bash
npm ci
npm run typecheck
npm run build
npm test
```

