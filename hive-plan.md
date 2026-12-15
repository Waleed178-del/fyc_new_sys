# FYC Aviation Operating System — Build Plan

## Vision
Build a three-layer aviation operating system in `fyc_new_sys` modeled on the Leon PRO architectural ceiling:
1. **The Operational Core (System of Record):** Stateful ledger for OPS & Dispatch, Crew & FTL Compliance, Fleet & MEL/HIL Maintenance, and Sales/Charter Quoting.
2. **The Deterministic Backbone (GraphQL API + Webhooks + Pipelines):** Unattended system-to-system GraphQL API, webhook dispatcher, SSIM/ASM/SSM schedule ingestion, external mathematical solver hook (crew pairing / IROPS recovery), and BI/audit data warehouse export.
3. **The Dual-Mode Agentic Layer (Wingman AI + FYC MCP Server):**
   - **Wingman AI (In-App):** Role-scoped operational assistant docked inside the UI with 3M monthly token pool tracking and zero-training policy.
   - **FYC MCP Server:** Scoped Model Context Protocol server exposing read/write operational tools with strict RBAC, sandbox isolation, dry-run validation gates, and explicit update-vs-create idempotency rules to prevent flight-leg duplication and compliance failures.
