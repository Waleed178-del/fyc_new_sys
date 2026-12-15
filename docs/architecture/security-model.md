# FYC Aviation OS — Security Model

## 1. Role-Based Access Control (RBAC) Matrix

Access across GraphQL, REST, Wingman AI, and the FYC MCP Server is enforced via six canonical roles defined in `@fyc/shared`:

| Domain / Capability | `OPS_DISPATCH` | `CREW_PLANNER` | `SALES` | `MAINTENANCE` | `ADMIN` | `READONLY_AUDITOR` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **OPS & Dispatch (Flights / Legs)** | RW | R | R | R | RW | R |
| **Crew & FTL Rosters** | R | RW | - | - | RW | R |
| **Fleet & MEL/HIL Maintenance** | R | R | - | RW | RW | R |
| **Sales & Charter Quoting** | R | - | RW | - | RW | R |
| **SSIM / Solver / Webhooks Config** | R | R | - | - | RW | R |
| **Wingman AI (In-App)** | Scoped | Scoped | Scoped | Scoped | Scoped | Read-Only |
| **MCP Read Tools** | Scoped | Scoped | Scoped | Scoped | All | All |
| **MCP Write Tools** | OPS Only | Crew Only | Sales Only | Maint Only | All | Denied |
| **Audit Log & BI Export** | R (Own) | R (Own) | R (Own) | R (Own) | R (All) | R (All) |

*Legend: `R` = Read, `RW` = Read/Write, `-` = No Access, `Scoped` = Restricted to the role's permitted domains.*

## 2. MCP Sandbox vs. Production Write-Gate Policy

The FYC MCP Server enforces strict environment isolation and write gating:

1. **Sandbox Mode (Default for Agentic Clients):**
   - All write tools execute against an isolated sandbox state or transaction rollback.
   - Dry-run validation (`dryRun: true`) is executed and returns full compliance diffs (FTL legality, MEL/AOG conflicts, slot overlaps) without mutating production records.
2. **Production Mode (Explicitly Gated):**
   - Requires an explicit production-scoped token, a permitted non-auditor role, and prior dry-run validation (`dryRunValidated: true` or preflight hash).
   - High-impact operations (e.g., AOG release override, FTL waiver, bulk schedule cancellation) require human-in-the-loop approval or `ADMIN` elevation.
   - `READONLY_AUDITOR` is unconditionally denied all MCP write tools in both Sandbox and Production.

## 3. Idempotency & Optimistic Version Locking

To prevent duplicate flight legs, double-booked crew, and lost updates across concurrent dispatchers, SSIM feeds, and MCP agents:

- **Mandatory `idempotencyKey`:** Every write mutation and MCP write tool call MUST supply a client-generated `idempotencyKey` (UUIDv4 or deterministic composite key).
  - Replaying a request with the same `idempotencyKey` and identical payload returns the original result without re-executing.
  - Reusing an `idempotencyKey` with a different payload fails with `409 Conflict` (`IDEMPOTENCY_CONFLICT`).
- **Explicit Update-vs-Create Semantics:** MCP and API write tools separate `create*` from `update*` operations. Creating a flight leg with an existing natural key (flight number + departure UTC date + origin) is rejected rather than silently duplicated.
- **Optimistic Version Locking:** Every mutable aggregate (FlightLeg, CrewAssignment, AircraftMel, CharterQuote) carries an integer `version`.
  - All `update*` operations MUST include `expectedVersion`.
  - If `expectedVersion !== currentVersion`, the write is rejected with `409 Conflict` (`VERSION_CONFLICT`) so the caller must re-read and reconcile.

## 4. Audit Logging & AI Governance

- **Immutable Audit Trail:** Every state-mutating request (UI, GraphQL, SSIM, Solver, Wingman AI, MCP) writes an append-only audit record containing: `timestamp`, `actorId`, `role`, `channel` (`WEB | GRAPHQL | SSIM | SOLVER | WINGMAN | MCP`), `environment` (`SANDBOX | PRODUCTION`), `action`, `entityType`, `entityId`, `idempotencyKey`, `beforeVersion`, `afterVersion`, and `outcome`.
- **Wingman AI Zero-Training & Token Accounting:** Prompts and operational payloads are never retained for model training. Every Wingman invocation meters token consumption against the 3M monthly organization pool and logs redacted metadata to the audit trail.
