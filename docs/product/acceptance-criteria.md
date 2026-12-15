# FYC Aviation Operating System — Acceptance Criteria

Each criterion is numbered (`AC-01` through `AC-12`), independently testable, and maps directly to the 3 architectural layers and the 3 Hard Truths of aviation operations software.

---

## Layer 1 — The Operational Core

### AC-01: OPS Multi-View Schedule, Flight Watch & Checklists
- **Given** seeded flight legs in SQLite, **when** a `DISPATCHER` opens the OPS module, **then** the same flight legs render accurately across **Table**, **Calendar**, and **Timeline** views with synchronized status updates.
- **Given** an active flight leg in **Flight Watch**, **when** ETD/ATD or delay codes are updated, **then** block-time variance and status (`DISPATCHED`, `AIRBORNE`, `LANDED`, `DELAYED`) persist immediately.
- **Given** a flight leg with incomplete mandatory `DISPATCH_RELEASE` checklist items, **when** release is attempted, **then** the system blocks release until all mandatory items are checked with timestamp and actor attribution.

### AC-02: Crew FTL / FDP / Rest Enforcement, Per Diems & Auto-Rostering
- **Given** a crew member approaching their rolling FTL limit or with insufficient Rest prior to STD, **when** an assignment is attempted, **then** the FTL engine rejects the assignment with a structured `COMPLIANCE_VIOLATION` detailing the breached rule (FTL, FDP, or Rest).
- **Given** a completed multi-day duty, **when** Per Diems are calculated, **then** the system outputs deterministic allowance totals based on duty hours, overnights, and station tier.
- **Given** unassigned flight legs, **when** Auto-Rostering runs, **then** only type-rated, currency-valid, FTL-compliant crew are assigned.

### AC-03: Fleet MTOW Tiers, MEL/HIL Expiry & Maintenance
- **Given** an aircraft in the Fleet Registry, **when** its MTOW Tier (`LIGHT` through `ULTRA_LONG`) is queried, **then** charter pricing and operational constraints reflect that tier's configured rates.
- **Given** an open MEL/HIL item with Category `A`, `B`, `C`, or `D`, **when** its rectification due date passes without closure, **then** the aircraft is automatically flagged `AOG` and blocked from new dispatch releases.
- **Given** a scheduled maintenance event or simulated AMOS MRO sync, **then** maintenance blocks appear on the OPS Timeline and prevent overlapping flight scheduling.

### AC-04: Sales/Charter Avinode Quoting & Owner Board
- **Given** a simulated Avinode RFQ payload, **when** a `SALES_CHARTER` user generates a quote, **then** pricing is computed deterministically from MTOW-tier hourly rate, positioning legs, fees, and margin.
- **Given** a quote on a managed aircraft submitted to the **Owner Board**, **when** an `OWNER` clicks `APPROVE`, **then** the quote transitions to `APPROVED` and creates/links the corresponding OPS flight leg; clicking `REJECT` archives the quote without modifying OPS.

---

## Layer 2 — The Deterministic Backbone

### AC-05: Unattended GraphQL API & Webhook Dispatcher
- **Given** a valid scoped API token, **when** an external client executes GraphQL queries and mutations against `/graphql`, **then** responses conform to the typed schema and enforce RBAC and FTL/MEL compliance guards identically to the UI.
- **Given** a registered webhook subscription, **when** a domain event (`flight.updated`, `crew.ftl_violation`, `fleet.mel_expired`, `quote.owner_approved`) occurs, **then** the dispatcher emits an `HMAC-SHA256`-signed payload and records the delivery attempt in the webhook audit log.

### AC-06: SSIM / ASM / SSM Schedule Ingestion
- **Given** valid IATA SSIM, ASM, or SSM messages (`NEW`, `TIM`, `EQT`, `CNL`), **when** submitted to the ingestion pipeline, **then** flight legs are parsed and persisted accurately.
- **Given** a duplicate `NEW` or `TIM` message for an existing `(flightNumber, operationalDate, depIcao, arrIcao)`, **when** re-ingested, **then** the existing leg is updated in place and total leg count does not increase.

### AC-07: External Solver Hook & BI / Audit Data Warehouse Export
- **Given** an IROPS disruption or unassigned crew pairing problem, **when** submitted to `/api/solver/dispatch`, **then** the solver hook returns a valid, FTL-compliant recovery/pairing solution using the standard JSON contract.
- **Given** an `ADMIN` request to `/api/warehouse/export`, **when** executed in JSON or CSV format, **then** the system exports complete, schema-consistent snapshots of Flights, Crew Duties, MEL/HIL, Charter Financials, and Audit Logs.

---

## Layer 3 — The Dual-Mode Agentic Layer

### AC-08: Wingman AI — Role Scoping, 3M Token Pool & Zero-Training Policy
- **Given** a logged-in user (e.g., `SALES_CHARTER`), **when** querying Wingman AI in the UI, **then** responses only include data permitted by their RBAC role and display the active `Zero-Training Data Policy` badge.
- **Given** token usage tracking against the **3,000,000 monthly token pool**, **when** usage reaches 80% (2.4M), **then** a soft warning is displayed; **when** usage reaches 100% (3.0M), **then** further AI queries are blocked with a `TOKEN_POOL_EXHAUSTED` error until reset.

### AC-09: FYC MCP Server — RBAC, Sandbox Isolation & Dry-Run Gate
- **Given** an MCP tool call with an unauthorized role (e.g., `OWNER` calling `upsert_flight_leg`), **then** the MCP server rejects the call with `403 FORBIDDEN` and logs the attempt.
- **Given** an MCP write tool call in default `SANDBOX` mode, **then** mutations are isolated to sandbox state and never alter production SQLite tables.
- **Given** an authorized `PRODUCTION` MCP write call, **when** invoked without a prior `dryRun: true` validation or when compliance checks fail, **then** the commit is rejected with a structured validation diff.

---

## The Three Hard Truths

### AC-10: Hard Truth 1 — Interactive vs. Autonomous Split
- **Given** an unattended, high-frequency integration workflow (schedule ingestion, webhook fan-out, solver optimization, BI export), **then** it executes exclusively through the **Deterministic Backbone** (GraphQL/REST/Parsers) with zero LLM/Wingman dependency and deterministic latency.
- **Given** an interactive human decision workflow (operational Q&A, disruption triage), **then** it executes through **Wingman AI** as a human-in-the-loop copilot that cannot silently mutate production state without explicit user/gate confirmation.

### AC-11: Hard Truth 2 — Production Write Risk & Idempotency
- **Given** repeated calls to `upsert_flight_leg` (via MCP, GraphQL, or SSIM/ASM ingestion) with the same `idempotencyKey` or natural key `(flightNumber, operationalDate, depIcao, arrIcao)`, **then** the system performs an **update** (never a duplicate **create**), preserving exactly one flight leg record.
- **Given** any write attempt (UI, GraphQL, or MCP) that violates Crew FTL/Rest or dispatches an `AOG`/expired-MEL aircraft, **then** the write is rejected at the domain service layer before database commit.

### AC-12: Hard Truth 3 — Fleet Cost & Data Ownership
- **Given** operational flights and charter quotes across different aircraft, **then** costs and margins are attributed accurately by **MTOW Tier**, and AI usage is metered transparently against the **3M token pool**.
- **Given** operator data stored in FYC Aviation OS, **then** zero operational data is marked for external model training (`no_model_training: true`), and 100% of operational and audit records are exportable on demand via the BI/Audit Warehouse Export without vendor lock-in.
