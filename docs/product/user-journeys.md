# FYC Aviation Operating System — End-to-End User Journeys

This document defines the primary end-to-end user journeys for **FYC Aviation OS**, mapping business workflows across the three operational domains (**Charter Sales & CRM**, **Flight Operations & Dispatch**, and **Crew, Maintenance & Finance**) and all three architectural layers (**Layer 1: Operational Core**, **Layer 2: Deterministic Backbone**, and **Layer 3: Dual-Mode Agentic Layer**).

Each journey explicitly demonstrates how the **Three Hard Truths** (`AC-10`, `AC-11`, `AC-12`) are enforced in practice, along with error, empty, and edge states.

---

## Cross-Cutting Architecture & The Three Hard Truths

| Hard Truth | Architectural Enforcement Across Journeys | Acceptance Criteria |
| :--- | :--- | :--- |
| **Hard Truth 1: Interactive vs. Autonomous Split** | Unattended, repeatable pipelines (SSIM/ASM/SSM ingestion, HMAC webhooks, mathematical solver dispatch, BI warehouse exports) execute exclusively in **Layer 2 (Deterministic Backbone)** with zero LLM dependency. Interactive human triage runs in **Layer 3 (Wingman AI)** as a read/advisory copilot that cannot silently mutate production state. | `AC-05`, `AC-06`, `AC-07`, `AC-10` |
| **Hard Truth 2: Production Write Risk & Idempotency** | Every write path (UI, GraphQL, SSIM/ASM, MCP) enforces natural-key matching `(flightNumber, operationalDate, depIcao, arrIcao)` and `idempotencyKey` update-vs-create rules to prevent duplicate flight legs. MCP writes default to `SANDBOX` and require a `dryRun: true` validation gate before `PRODUCTION` commit. Domain-layer FTL/MEL/AOG guards reject unsafe writes prior to SQLite commit. | `AC-02`, `AC-03`, `AC-06`, `AC-09`, `AC-11` |
| **Hard Truth 3: Fleet Cost & Data Ownership** | Charter pricing and operational costs are attributed deterministically by **MTOW Tier** (`LIGHT`–`ULTRA_LONG`). Wingman AI usage is metered against a **3,000,000 monthly token pool** (80% soft warning, 100% hard block) under a strict `no_model_training: true` policy. Operators retain 100% data ownership via on-demand JSON/NDJSON/CSV BI/Audit Warehouse exports. | `AC-03`, `AC-04`, `AC-07`, `AC-08`, `AC-12` |

---

## Journey 1: Charter Sales & CRM — Avinode RFQ to Owner-Approved Flight Leg

**Primary Personas:** `SALES_CHARTER`, `OWNER`  
**Layers Involved:** Layer 1 (Sales/Charter, Fleet MTOW, OPS) → Layer 2 (Webhooks) → Layer 3 (Wingman AI)  
**Acceptance Criteria:** `AC-03`, `AC-04`, `AC-05`, `AC-08`, `AC-12`

### Step-by-Step Flow
1. **RFQ Ingestion (Layer 1):** A `SALES_CHARTER` user opens the Charter Sales module and ingests a simulated Avinode RFQ payload (route, dates, pax count, requested cabin class).
2. **MTOW-Tier Pricing Calculation (Layer 1 — Hard Truth 3):** The quote builder queries the Fleet Registry for eligible aircraft and computes deterministic pricing using the aircraft's **MTOW Tier** (`LIGHT`, `MIDSIZE`, `SUPER_MID`, `HEAVY`, `ULTRA_LONG`) hourly rate, positioning legs, handling/navigation fees, and target margin.
3. **Interactive Margin & Availability Check (Layer 3 — Hard Truth 1 & 3):** The `SALES_CHARTER` user asks **Wingman AI** (docked in the UI) to compare historical margins or check aircraft availability. Wingman AI responds strictly within `SALES_CHARTER` RBAC scope, displays the `Zero-Training Data Policy` badge (`no_model_training: true`), and deducts tokens from the **3M monthly token pool**.
4. **Owner Board Submission (Layer 1):** For a managed aircraft, the `SALES_CHARTER` user submits the quote to the **Owner Board**, surfacing net owner revenue, block hours, and schedule impact.
5. **Owner Decision & OPS Handoff (Layer 1 + Layer 2 — Hard Truth 2):**
   - The `OWNER` logs in, reviews the pending request, and clicks `APPROVE`.
   - The system transitions the quote to `APPROVED` and performs an idempotent `upsert` into OPS to create the confirmed flight leg (`SCHEDULED`).
   - **Layer 2 Webhook Dispatcher** emits an `HMAC-SHA256`-signed `quote.owner_approved` event and logs the delivery attempt.

### Flow Diagram

```mermaid
sequenceDiagram
    actor Sales as SALES_CHARTER
    participant UI as Layer 1: Sales & Owner Board
    participant Wingman as Layer 3: Wingman AI
    actor Owner as OWNER
    participant OPS as Layer 1: OPS Core (SQLite)
    participant WH as Layer 2: Webhook Dispatcher

    Sales->>UI: Ingest Avinode RFQ & select aircraft
    UI->>OPS: Fetch Fleet MTOW Tier rates & availability
    OPS-->>UI: MTOW Tier pricing & positioning legs
    Sales->>Wingman: Query charter margin / fleet fit
    Wingman-->>Sales: Role-scoped answer (Zero-Training badge, 3M pool metered)
    Sales->>UI: Submit Quote to Owner Board
    Owner->>UI: Review net revenue & click APPROVE
    UI->>OPS: Idempotent upsert confirmed flight leg
    OPS-->>UI: Flight leg created (SCHEDULED)
    OPS->>WH: Emit quote.owner_approved (HMAC-SHA256)
```

### Error, Empty & Edge States
- **Empty State (Owner Board):** When no quotes await owner release, the Owner Board renders an empty state card ("No pending charter requests for your managed aircraft") with a read-only link to the confirmed aircraft schedule.
- **Owner Rejection:** If the `OWNER` clicks `REJECT`, the quote transitions to `REJECTED` and is archived; zero OPS flight legs are created or modified.
- **AOG Aircraft Selection:** If `SALES_CHARTER` attempts to quote an aircraft flagged `AOG` due to an expired MEL/HIL item (`AC-03`), the UI displays a warning banner and blocks direct confirmation until maintenance clearance.
- **Token Pool Exhausted (Hard Truth 3):** If Wingman AI usage reaches 80% (2.4M tokens), a soft warning banner appears. At 100% (3.0M tokens), Wingman AI returns `TOKEN_POOL_EXHAUSTED` while core Layer 1 quoting continues unaffected.

---

## Journey 2: Flight Operations & Dispatch — Schedule Ingestion, Flight Watch & IROPS Recovery

**Primary Personas:** `DISPATCHER`, External Automation / AI Agent (via MCP or GraphQL)  
**Layers Involved:** Layer 2 (SSIM/ASM/SSM, GraphQL, Solver Hook, Webhooks) → Layer 1 (OPS Multi-View, Flight Watch, Checklists) → Layer 3 (Wingman AI & FYC MCP Server)  
**Acceptance Criteria:** `AC-01`, `AC-05`, `AC-06`, `AC-07`, `AC-09`, `AC-10`, `AC-11`

### Step-by-Step Flow
1. **Unattended Schedule Ingestion (Layer 2 — Hard Truth 1 & 2):** An external schedule feed submits IATA **SSIM / ASM / SSM** messages (`NEW`, `TIM`, `EQT`, `CNL`) to the deterministic ingestion pipeline. No LLM is involved. The parser matches on the natural key `(flightNumber, operationalDate, depIcao, arrIcao)` to update existing legs in place rather than creating duplicates.
2. **Multi-View Schedule Synchronization (Layer 1):** The `DISPATCHER` opens OPS and inspects the schedule across **Table**, **Calendar**, and **Timeline (Gantt)** views—all synchronized against the same SQLite ledger, including maintenance blocks from AMOS MRO.
3. **Pre-Flight Checklists & Dispatch Release Gate (Layer 1 — Hard Truth 2):** Before releasing a leg, the `DISPATCHER` verifies the simulated ForeFlight briefing and completes mandatory `DISPATCH_RELEASE` checklist items (each stamped with UTC timestamp and actor attribution). Attempting release with any incomplete mandatory item or an `AOG` aircraft is blocked.
4. **Live Flight Watch & Disruption (Layer 1 + Layer 2):** During execution, the `DISPATCHER` updates ETD/ATD and IATA delay codes in **Flight Watch**. Status transitions (`DISPATCHED` → `AIRBORNE` → `LANDED` or `DELAYED`) persist immediately and trigger signed `flight.status_changed` webhooks.
5. **IROPS Recovery via Solver & Governed MCP Write (Layer 2 + Layer 3 — Hard Truth 1 & 2):**
   - For a cascading disruption, the `DISPATCHER` triages options in **Wingman AI** (interactive copilot) and dispatches the disruption payload to the **External Solver Hook** (`/api/solver/dispatch`) for deterministic, FTL-compliant recovery.
   - If an external agent applies the schedule adjustment via the **FYC MCP Server** (`upsert_flight_leg`), it must authenticate with a `DISPATCHER` token, pass an `idempotencyKey`, run a mandatory `dryRun: true` validation gate (returning diff + FTL/MEL compliance result), and obtain explicit `environment: "PRODUCTION"` authorization before committing.

### Flow Diagram

```mermaid
flowchart TD
    A["External Feed: SSIM/ASM/SSM Message"] --> B["Layer 2: Deterministic Parser (No LLM)"]
    B --> C{"Natural Key Match?\n(flightNumber, date, dep, arr)"}
    C -->|Yes| D["Update Existing Flight Leg (Idempotent)"]
    C -->|No| E["Insert New Flight Leg"]
    D --> F["Layer 1: OPS Multi-View\n(Table / Calendar / Timeline)"]
    E --> F
    F --> G["DISPATCHER: Flight Watch & Checklists"]
    G --> H{"Mandatory Checklist Complete\n& Aircraft Not AOG?"}
    H -->|No| I["BLOCK RELEASE\n(Return Missing Items / AOG Error)"]
    H -->|Yes| J["Release Flight (DISPATCHED)\nEmit Signed Webhook"]
    J --> K{"IROPS Disruption?"}
    K -->|Yes| L["Layer 2: /api/solver/dispatch\n(Deterministic Recovery)"]
    L --> M["Layer 3: MCP upsert_flight_leg\n(dryRun: true -> PRODUCTION Gate)"]
    M --> F
```

### Error, Empty & Edge States
- **Duplicate SSIM/ASM Message (Hard Truth 2):** Re-ingesting an identical `NEW` or `TIM` message updates the existing record in place; total flight leg count remains unchanged (`AC-06`, `AC-11`).
- **Incomplete Mandatory Checklist:** Attempting to transition a leg to `DISPATCHED` while any mandatory `DISPATCH_RELEASE` item is unchecked returns a structured validation error listing the remaining items (`AC-01`).
- **Unauthorized or Unvalidated MCP Write (Hard Truth 2):**
  - Calling `upsert_flight_leg` as `OWNER` or `SALES_CHARTER` returns `403 FORBIDDEN` and writes an audit entry (`AC-09`).
  - Calling `upsert_flight_leg` without specifying `environment: "PRODUCTION"` executes safely in `SANDBOX` mode without touching production SQLite tables.
  - Calling `PRODUCTION` commit without a passing `dryRun: true` validation is rejected with a structured validation diff.
- **Empty State (Flight Watch):** When no legs are active for the selected operational window, Flight Watch displays an empty state ("No active flight legs in window") with a quick action to switch date range or import SSIM/ASM schedules.

---

## Journey 3: Crew, Maintenance & Finance — FTL Enforcement, MEL/HIL Expiry & BI Audit Export

**Primary Personas:** `CREW_PLANNER`, `MAINTENANCE_CAMO`, `ADMIN`  
**Layers Involved:** Layer 1 (Crew/FTL, Per Diems, Auto-Rostering, Fleet/MEL, AMOS MRO) → Layer 2 (GraphQL, Webhooks, BI/Audit Warehouse Export) → Layer 3 (MCP Read/Write Tools)  
**Acceptance Criteria:** `AC-02`, `AC-03`, `AC-05`, `AC-07`, `AC-09`, `AC-11`, `AC-12`

### Step-by-Step Flow
1. **Auto-Rostering & FTL/FDP/Rest Enforcement (Layer 1 — Hard Truth 2):** A `CREW_PLANNER` triggers **Auto-Rostering** for unassigned flight legs. The deterministic FTL engine evaluates type rating, currency, rolling 28-day/365-day Flight Time Limitations, FDP maximums by sector count/report time, and minimum Rest periods. Only compliant crew are assigned.
2. **FTL Violation Guard & Audited Override (Layer 1 + Layer 2):** If a manual or API/MCP assignment (`assign_crew_to_leg`) breaches FTL, FDP, or Rest limits, the domain service rejects the write with a structured `COMPLIANCE_VIOLATION` error and emits a signed `crew.ftl_violation` webhook. An authorized `CREW_PLANNER` may only override with an explicit, persisted audit reason.
3. **Per Diem Calculation (Layer 1):** Upon duty completion, the system deterministically calculates crew Per Diems from duty duration, overnight layovers, and station tier.
4. **MEL/HIL Tracking, Expiry & AMOS MRO Sync (Layer 1 + Layer 2 — Hard Truth 2):**
   - A `MAINTENANCE_CAMO` engineer logs a defect via UI or MCP (`log_mel_item`) with ATA chapter, MEL category (`A`, `B`, `C`, `D`), and rectification due date, or syncs scheduled A/B/C checks from the simulated **AMOS MRO** adapter.
   - Scheduled maintenance blocks appear on the OPS Timeline and prevent overlapping flight scheduling.
   - If an open MEL/HIL item passes its rectification due date without closure, the system automatically flags the aircraft `AOG`, blocks new dispatch releases, and emits a `fleet.mel_expired` webhook.
5. **BI / Audit Data Warehouse Export (Layer 2 — Hard Truth 1 & 3):** An `ADMIN` triggers `/api/warehouse/export` (on-demand or scheduled) in JSON, NDJSON, or CSV format to extract complete, schema-consistent snapshots of Flights, Crew Duties, FTL Compliance Logs, MEL/HIL Events, Charter Financials, and Agentic Audit Trails—guaranteeing 100% operator data ownership with zero vendor lock-in.

### Flow Diagram

```mermaid
flowchart TD
    subgraph Crew["Crew & FTL Compliance"]
        C1["CREW_PLANNER: Assign Crew / Auto-Roster"] --> C2{"FTL / FDP / Rest\nCompliant?"}
        C2 -->|No| C3["Reject with COMPLIANCE_VIOLATION\nEmit crew.ftl_violation Webhook"]
        C2 -->|Yes| C4["Persist Roster Assignment\nCalculate Per Diems on Completion"]
    end

    subgraph Maint["Fleet & MEL/HIL Maintenance"]
        M1["MAINTENANCE_CAMO: Log MEL/HIL\nor Sync AMOS MRO"] --> M2{"MEL Rectification\nDue Date Passed?"}
        M2 -->|Yes| M3["Auto-Flag Aircraft AOG\nBlock OPS Dispatch\nEmit fleet.mel_expired Webhook"]
        M2 -->|No| M4["Render Maintenance Block\non OPS Timeline"]
    end

    subgraph Export["Layer 2: Data Ownership & Audit"]
        E1["ADMIN: /api/warehouse/export\n(JSON / NDJSON / CSV)"] --> E2["Export Flights, Crew, FTL,\nMEL/HIL, Financials & AI Audit Logs"]
    end

    C4 --> E1
    M3 --> E1
    M4 --> E1
```

### Error, Empty & Edge States
- **Zero Eligible Crew (Auto-Rostering Edge State):** If no type-rated, FTL-compliant crew are available for a leg, Auto-Rostering leaves the leg unassigned and returns a structured shortage report detailing the blocking constraints (e.g., `INSUFFICIENT_REST`, `CURRENCY_EXPIRED`) rather than forcing an illegal assignment.
- **Overlapping Maintenance Block:** Attempting to schedule a flight leg over an active AMOS MRO maintenance window returns a scheduling conflict error before database commit (`AC-03`).
- **Unauthorized Warehouse Export:** Any non-`ADMIN` role calling `/api/warehouse/export` receives `403 FORBIDDEN`.
- **Empty State (MEL/HIL Ledger):** When an aircraft has no open defects, the MEL/HIL ledger displays "Airworthy — 0 open MEL/HIL items" with a button for `MAINTENANCE_CAMO` to log a new item.
