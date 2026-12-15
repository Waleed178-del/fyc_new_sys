# FYC Aviation OS — System Design

## 1. Monorepo Architecture

The repository (`fyc-aviation-os`) is structured as an npm workspaces monorepo with three packages:

| Package | Path | Responsibility |
| --- | --- | --- |
| `@fyc/shared` | `packages/shared` | Domain types, Zod validation schemas, RBAC permission enums/matrices, FTL compliance rules, idempotency & error contracts, and shared constants. |
| `@fyc/api` | `apps/api` | Operational Core ledger, GraphQL + REST/Webhook endpoints, SSIM/ASM/SSM ingestion, external solver bridge, BI/audit warehouse exporter, Wingman AI gateway, and FYC MCP Server. |
| `@fyc/web` | `apps/web` | Single-page operational console (OPS & Dispatch, Crew & FTL, Fleet & MEL/HIL, Sales/Charter) with docked Wingman AI assistant and MCP Sandbox/Audit inspector. |

Dependency direction: `@fyc/api` and `@fyc/web` depend on `@fyc/shared`. No circular dependencies between `@fyc/api` and `@fyc/web`.

## 2. Three-Layer Architecture & Data Flow

```mermaid
flowchart TB
  subgraph L3["Layer 3: Dual-Mode Agentic Layer"]
    WM["Wingman AI (In-App)<br/>Role-scoped, 3M token pool, zero-training"]
    MCP["FYC MCP Server<br/>RBAC + Sandbox + Dry-Run + Idempotency"]
  end

  subgraph L2["Layer 2: Deterministic Backbone"]
    GQL["GraphQL API"]
    WH["Webhook Dispatcher"]
    SSIM["SSIM / ASM / SSM Ingestion"]
    SOLV["External Math Solver Hook<br/>(Crew Pairing / IROPS Recovery)"]
    DW["BI / Audit Warehouse Export"]
  end

  subgraph L1["Layer 1: Operational Core (System of Record)"]
    OPS["OPS & Dispatch Ledger"]
    CREW["Crew & FTL Compliance"]
    FLEET["Fleet & MEL/HIL Maintenance"]
    SALES["Sales & Charter Quoting"]
    AUDIT["Immutable Audit & Event Log"]
  end

  WM -->|Authenticated Queries & Mutations| GQL
  MCP -->|Dry-Run / Validated Tool Calls| GQL
  SSIM -->|Schedule Upserts| OPS
  SOLV <-->|Pairing & Recovery Plans| CREW
  SOLV <-->|Tail & Leg Assignments| OPS
  GQL <--> OPS
  GQL <--> CREW
  GQL <--> FLEET
  GQL <--> SALES
  OPS --> AUDIT
  CREW --> AUDIT
  FLEET --> AUDIT
  SALES --> AUDIT
  AUDIT --> WH
  AUDIT --> DW
```

### Layer 1: Operational Core (System of Record)
- **OPS & Dispatch:** Flight legs, tail assignments, slot/permit status, movement messages, and IROPS state transitions. Every mutable entity carries a monotonic `version` counter.
- **Crew & FTL Compliance:** Crew rosters, qualifications, duty/rest periods, and deterministic EASA/FAA FTL legality checks executed before any roster mutation commits.
- **Fleet & MEL/HIL Maintenance:** Aircraft status, Minimum Equipment List (MEL) / Hold Item List (HIL) deferrals, AOG flags, and maintenance windows that gate dispatch release.
- **Sales & Charter Quoting:** Charter requests, pricing/quotes, customer records, and conversion of confirmed quotes into OPS flight legs.
- **Immutable Audit & Event Log:** Append-only ledger recording every state change, actor, role, correlation ID, and `idempotencyKey`.

### Layer 2: Deterministic Backbone
- **GraphQL API:** Typed, unattended system-to-system interface for queries, mutations, and subscriptions backed by Operational Core services.
- **Webhook Dispatcher:** Outbound event delivery (with retry and HMAC signing) triggered from the Operational Core event log.
- **SSIM / ASM / SSM Ingestion:** Parses IATA schedule messages into idempotent flight-leg creates/updates/cancellations without duplicating legs.
- **External Math Solver Hook:** Exports normalized crew/fleet/schedule snapshots to external optimization engines (crew pairing, IROPS recovery) and ingests validated solution proposals.
- **BI / Audit Warehouse Export:** Periodic/streaming export of normalized operational and audit tables for compliance reporting and analytics.

### Layer 3: Dual-Mode Agentic Layer
- **Wingman AI (In-App):** Docked assistant inside `@fyc/web`. Inherits the active user's JWT/role scope, enforces a 3M monthly organization token pool with per-request accounting, and operates under a strict zero-training data policy.
- **FYC MCP Server:** Exposes scoped read/write operational tools over Model Context Protocol. All write tools pass through RBAC checks, Sandbox vs Production write-gate policy, mandatory dry-run validation, and explicit update-vs-create idempotency rules before touching the Operational Core.
