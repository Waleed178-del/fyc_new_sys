# FYC Aviation Operating System — Product Specification

## 1. Product Overview
**FYC Aviation OS** is a three-layer aviation operations management platform modeled on the Leon PRO architectural ceiling. It unifies real-time flight operations, regulatory compliance, fleet airworthiness, commercial charter workflows, deterministic system-to-system automation, and governed agentic AI within a single zero-config TypeScript monorepo.

### Target Personas & RBAC Roles
| Role | Scope |
| :--- | :--- |
| `DISPATCHER` | Full read/write on OPS, Flight Watch, Checklists, and Schedule Ingestion. Read-only on Crew/Fleet/Sales. |
| `CREW_PLANNER` | Full read/write on Crew Rosters, FTL/FDP overrides (with audit), Per Diems, and Auto-Rostering. |
| `MAINTENANCE_CAMO` | Full read/write on Fleet, MTOW tiers, MEL/HIL items, and Maintenance/AMOS MRO sync. |
| `SALES_CHARTER` | Full read/write on Charter Quotes, Avinode (simulated) requests, and Owner Board submissions. |
| `OWNER` | Read-only on assigned aircraft schedule/financials; Approve/Reject actions on Owner Board. |
| `ADMIN` | Full system access, Webhook/API key management, MCP RBAC policy, and BI Warehouse export. |

---

## 2. Layer 1 — The Operational Core (System of Record)
The stateful transactional ledger persisted in embedded SQLite (`node:sqlite`), requiring zero external database servers.

### 2.1 OPS & Dispatch
- **Multi-View Schedule Engine:** Synchronized **Table**, **Calendar**, and **Timeline (Gantt)** views displaying flight legs by aircraft tail number, flight number, route (ICAO dep/arr), STD/STA, ETD/ETA, ATD/ATA, and operational status (`SCHEDULED`, `DISPATCHED`, `AIRBORNE`, `LANDED`, `CANCELLED`, `DELAYED`).
- **Flight Watch:** Live operational board tracking active legs, delay codes (IATA), block/flight time variance, fuel uplift/burn, and simulated ForeFlight dispatch briefing status.
- **Operational Checklists:** Per-flight-leg structured checklists (`PRE_FLIGHT`, `DISPATCH_RELEASE`, `POST_FLIGHT`) with item-level completion timestamps, actor attribution, and mandatory-item release gates.

### 2.2 Crew & FTL Compliance
- **FTL / FDP / Rest Engine:** Deterministic regulatory calculator enforcing Flight Time Limitations (rolling 28-day / 365-day limits), Flight Duty Period (FDP) maximums by sector count and report time, and minimum Rest periods between duties. Violations return structured `COMPLIANCE_VIOLATION` errors and block unsafe dispatch unless explicitly overridden by an authorized role with audit reason.
- **Per Diems:** Automated calculation of crew daily allowances based on duty duration, overnight layovers, and station tier.
- **Auto-Rostering:** Constraint-aware crew assignment generator that matches type-rated, currency-valid, FTL-compliant crew to unassigned flight legs.

### 2.3 Fleet & Maintenance
- **Fleet Registry & MTOW Tiers:** Aircraft registry with tail number, type, ICAO code, base, and **MTOW Tier** classification (`LIGHT`, `MIDSIZE`, `SUPER_MID`, `HEAVY`, `ULTRA_LONG`) driving cost rates, handling fees, and crew requirements.
- **MEL / HIL Tracking:** Minimum Equipment List and Hold Item List defect ledger with ATA chapter, MEL category (`A`, `B`, `C`, `D`), deferral date, rectification due date, and operational restrictions. Expired Category A/B/C/D items automatically flag aircraft as `AOG` (Aircraft on Ground).
- **Maintenance & AMOS MRO (Simulated):** Scheduled maintenance checks (A/B/C checks, calendar/FH/FC intervals) and simulated AMOS MRO work-order sync.

### 2.4 Sales, Charter & Owner Board
- **Avinode Quoting (Simulated):** Charter quote builder ingesting simulated Avinode RFQ payloads, computing pricing from MTOW-tier hourly rates, positioning legs, handling/navigation fees, and target margin.
- **Owner Board:** Dedicated approval workflow for managed aircraft. Charter quotes requiring owner release appear on the Owner Board with net owner revenue, block hours, and one-click `APPROVE` / `REJECT` actions that transition the quote to a confirmed OPS flight leg.

---

## 3. Layer 2 — The Deterministic Backbone
Unattended, repeatable, schema-enforced system-to-system pipelines designed for high-reliability automation without human-in-the-loop prompts.

### 3.1 GraphQL API
- Unified `/graphql` endpoint exposing strongly typed Queries and Mutations across OPS, Crew, Fleet, Maintenance, Sales, and Audit domains.
- Supports unattended service-to-service authentication via scoped API tokens and enforces the same RBAC and FTL/MEL compliance guards as the UI.

### 3.2 Webhooks Dispatcher
- Event-driven outbound webhook engine emitting signed JSON payloads (`HMAC-SHA256`) for key domain events: `flight.created`, `flight.updated`, `flight.status_changed`, `crew.ftl_violation`, `fleet.mel_expired`, `quote.owner_approved`.
- Persists delivery attempts, HTTP status codes, and retry metadata in an immutable webhook audit log.

### 3.3 SSIM / ASM / SSM Schedule Ingestion
- Deterministic parser for IATA **SSIM** (Standard Schedules Information Manual), **ASM** (Ad-hoc Schedules Message), and **SSM** (Standard Schedules Message) text payloads (`NEW`, `CNL`, `TIM`, `EQT` action identifiers).
- Enforces idempotent **update-vs-create** matching on `(flightNumber, operationalDate, depIcao, arrIcao)` so re-ingesting identical messages updates existing legs rather than creating duplicates.

### 3.4 External Solver Hook
- Standardized JSON request/response contract (`/api/solver/dispatch`) for external mathematical optimization solvers covering **Crew Pairing** and **IROPS Recovery** (disruption re-accommodation).
- Includes a built-in deterministic local solver implementation so end-to-end solver workflows execute out of the box.

### 3.5 BI / Audit Data Warehouse Export
- On-demand and scheduled export endpoint (`/api/warehouse/export`) producing structured JSON/NDJSON/CSV snapshots of Flights, Crew Duties, FTL Compliance Logs, MEL/HIL Events, Charter Financials, and Agentic Audit Trails, guaranteeing full operator data ownership.

---

## 4. Layer 3 — The Dual-Mode Agentic Layer
AI capabilities strictly bifurcated between interactive in-app assistance and governed external tool execution.

### 4.1 Wingman AI (In-App Interactive Assistant)
- **Role-Scoped Context:** Docked inside the web UI; inherits the logged-in user's RBAC role and cannot surface data outside their permission boundary.
- **3M Monthly Token Pool:** Tracks prompt and completion token consumption against a **3,000,000 token/month** fleet pool with real-time usage meter, soft warning at 80% (2.4M), and hard throttle/block at 100% (3.0M).
- **Zero-Training Data Policy:** Enforces and displays a strict non-training policy (`no_model_training: true`) on all inference payloads and audit records; operational data is never used to train external foundation models.
- **Zero-Config Execution:** Backed by a deterministic local operational query engine out of the box, with an optional environment-variable hook for external LLM providers (Gemini/OpenAI).

### 4.2 FYC MCP Server (Model Context Protocol)
- Exposes scoped read tools (`list_flights`, `get_crew_ftl_status`, `get_fleet_mel_status`, `get_charter_quotes`) and write tools (`upsert_flight_leg`, `assign_crew_to_leg`, `log_mel_item`, `update_checklist_item`).
- **Strict RBAC:** Every MCP tool invocation requires a caller role/token; unauthorized roles receive `403 FORBIDDEN`.
- **Sandbox Isolation:** Runs in `SANDBOX` mode by default. Production writes require explicit `environment: "PRODUCTION"` authorization and pass through a mandatory **Dry-Run Validation Gate** (`dryRun: true` preview returning diff + compliance check result before commit).
- **Idempotent Update-vs-Create Rules:** Write tools require an `idempotencyKey` and natural key matching (`flightNumber + operationalDate + depIcao + arrIcao` for legs) to guarantee zero duplicate flight legs and prevent FTL/MEL compliance bypasses.

---

## 5. The Three Hard Truths
1. **Interactive vs. Autonomous Split:** Unattended, high-frequency system-to-system workflows (schedule ingestion, webhook fan-out, mathematical solver dispatch, BI warehouse export) execute exclusively through the **Deterministic Backbone** with zero LLM dependency. Interactive human decision workflows (operational Q&A, disruption triage) execute through **Wingman AI** as a human-in-the-loop copilot that cannot silently mutate production state.
2. **Production Write Risk & Idempotency:** All write paths (UI, GraphQL, SSIM/ASM ingestion, and MCP tools) enforce domain-level FTL/Rest and MEL/AOG compliance guards before database commit. Flight-leg mutations enforce explicit **update-vs-create idempotency** via `idempotencyKey` and natural key `(flightNumber, operationalDate, depIcao, arrIcao)` to eliminate duplicate legs, while MCP production writes require sandbox isolation and a mandatory dry-run validation gate.
3. **Fleet Cost & Data Ownership:** Operational and charter economics are attributed accurately by **MTOW Tier**, and AI consumption is transparently metered against the **3M monthly token pool**. Operator data is protected by a strict **Zero-Training Data Policy** (`no_model_training: true`) and 100% on-demand exportability via the BI/Audit Data Warehouse Export without vendor lock-in.

---

## 6. Technical & Architectural Constraints
- **Stack:** TypeScript monorepo — Node.js 22 + Express + GraphQL + embedded SQLite (`node:sqlite`) backend; MCP Server package; React + Vite + Tailwind CSS frontend.
- **Zero External Infrastructure:** Must boot and run seeded end-to-end with `npm run dev` without external DB servers or paid API keys.
- **Simulated Integrations:** Avinode, AMOS MRO, and ForeFlight are implemented as realistic local adapters with deterministic fixtures.
