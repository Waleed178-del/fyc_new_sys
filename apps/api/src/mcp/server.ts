import { ChecklistStatus, MelItem, UserRole } from '@fyc/shared';
import { AviationLedger } from '../store/ledger.js';

export interface McpToolSpec {
  name: string;
  action: 'READ' | 'WRITE';
  allowedRoles: UserRole[];
  description: string;
  requiresIdempotencyKey?: boolean;
}

export const MCP_TOOLS: McpToolSpec[] = [
  {
    name: 'leon_list_flights',
    action: 'READ',
    allowedRoles: ['OPS_DISPATCH', 'CREW_PLANNER', 'SALES', 'MAINTENANCE', 'ADMIN', 'READONLY_AUDITOR'],
    description: 'List active flight legs, flight watch status, and checklists.',
  },
  {
    name: 'leon_get_crew_ftl',
    action: 'READ',
    allowedRoles: ['OPS_DISPATCH', 'CREW_PLANNER', 'ADMIN', 'READONLY_AUDITOR'],
    description: 'Inspect crew FDP/FTL compliance and rest windows.',
  },
  {
    name: 'leon_list_mel_items',
    action: 'READ',
    allowedRoles: ['OPS_DISPATCH', 'MAINTENANCE', 'ADMIN', 'READONLY_AUDITOR'],
    description: 'List open and deferred Hold Item List (MEL/HIL) defects.',
  },
  {
    name: 'leon_update_checklist',
    action: 'WRITE',
    allowedRoles: ['OPS_DISPATCH', 'ADMIN'],
    description: 'Update an OPS/Handling/Fuel checklist item on a flight leg.',
  },
  {
    name: 'leon_upsert_flight_leg',
    action: 'WRITE',
    allowedRoles: ['OPS_DISPATCH', 'ADMIN'],
    description: 'Create or update a flight leg with mandatory idempotencyKey in production.',
    requiresIdempotencyKey: true,
  },
  {
    name: 'leon_list_quotes',
    action: 'READ',
    allowedRoles: ['OPS_DISPATCH', 'SALES', 'ADMIN', 'READONLY_AUDITOR'],
    description: 'List charter sales quotes, pricing, and Avinode sync status.',
  },
  {
    name: 'leon_create_mel',
    action: 'WRITE',
    allowedRoles: ['MAINTENANCE', 'ADMIN'],
    description: 'Create a new MEL/HIL defect item and increment aircraft activeMelCount.',
  },
  {
    name: 'leon_auto_roster_flight',
    action: 'WRITE',
    allowedRoles: ['CREW_PLANNER', 'ADMIN'],
    description: 'Auto-roster FTL-compliant CPT and FO crew to a flight leg.',
  },
];

export interface McpInvokeRequest {
  toolName: string;
  actor: string;
  role: UserRole;
  mode: 'SANDBOX' | 'PRODUCTION';
  args?: Record<string, unknown>;
}

export function invokeMcpTool(ledger: AviationLedger, req: McpInvokeRequest) {
  const tool = MCP_TOOLS.find((t) => t.name === req.toolName);
  if (!tool) {
    ledger.recordMcpAudit({
      actor: req.actor,
      role: req.role,
      toolName: req.toolName,
      mode: req.mode,
      action: 'READ',
      allowed: false,
      reason: 'Unknown MCP tool',
    });
    return { ok: false, error: `Unknown MCP tool: ${req.toolName}` };
  }

  if (!tool.allowedRoles.includes(req.role)) {
    ledger.recordMcpAudit({
      actor: req.actor,
      role: req.role,
      toolName: tool.name,
      mode: req.mode,
      action: tool.action,
      allowed: false,
      reason: `Role ${req.role} lacks permission for ${tool.name}`,
    });
    return { ok: false, error: `RBAC denied: role ${req.role} cannot call ${tool.name}` };
  }

  const args = req.args ?? {};
  const idempotencyKey = typeof args.idempotencyKey === 'string' ? args.idempotencyKey : undefined;

  if (tool.action === 'WRITE' && req.mode === 'PRODUCTION' && tool.requiresIdempotencyKey && !idempotencyKey) {
    ledger.recordMcpAudit({
      actor: req.actor,
      role: req.role,
      toolName: tool.name,
      mode: req.mode,
      action: tool.action,
      allowed: false,
      reason: 'Missing idempotencyKey for production write gate',
    });
    return {
      ok: false,
      error: 'Production write gate blocked: idempotencyKey is required to prevent duplicate flight legs.',
    };
  }

  // Sandbox isolation for WRITE tools: validate without mutating production state
  if (tool.action === 'WRITE' && req.mode === 'SANDBOX') {
    ledger.recordMcpAudit({
      actor: req.actor,
      role: req.role,
      toolName: tool.name,
      mode: req.mode,
      action: tool.action,
      allowed: true,
      reason: 'Validated in SANDBOX dry-run mode (no production state mutated)',
      idempotencyKey,
    });
    return {
      ok: true,
      sandbox: true,
      message: `Dry-run validated ${tool.name} in SANDBOX mode. Production ledger untouched.`,
      proposedArgs: args,
    };
  }

  // Execute tool
  let data: unknown;
  if (tool.name === 'leon_list_flights') {
    data = ledger.flights;
  } else if (tool.name === 'leon_get_crew_ftl') {
    data = ledger.crew;
  } else if (tool.name === 'leon_list_mel_items') {
    data = ledger.melItems;
  } else if (tool.name === 'leon_update_checklist') {
    data = ledger.updateChecklistItem(
      String(args.flightId),
      String(args.itemId),
      String(args.status) as ChecklistStatus,
      `${req.actor} (MCP)`,
    );
  } else if (tool.name === 'leon_upsert_flight_leg') {
    data = ledger.upsertFlightLeg({
      id: typeof args.id === 'string' ? args.id : undefined,
      flightNumber: String(args.flightNumber),
      aircraftId: String(args.aircraftId),
      departureIcao: String(args.departureIcao),
      arrivalIcao: String(args.arrivalIcao),
      stdUtc: String(args.stdUtc),
      staUtc: String(args.staUtc),
      paxCount: typeof args.paxCount === 'number' ? args.paxCount : undefined,
      idempotencyKey,
    });
  } else if (tool.name === 'leon_list_quotes') {
    data = ledger.quotes;
  } else if (tool.name === 'leon_create_mel') {
    data = ledger.createMelItem({
      aircraftId: String(args.aircraftId),
      ataChapter: String(args.ataChapter),
      category: String(args.category) as MelItem['category'],
      description: String(args.description),
      dueDateUtc: String(args.dueDateUtc),
      status: typeof args.status === 'string' ? (args.status as MelItem['status']) : undefined,
    });
  } else if (tool.name === 'leon_auto_roster_flight') {
    data = ledger.autoRosterFlight(String(args.flightId));
  }

  ledger.recordMcpAudit({
    actor: req.actor,
    role: req.role,
    toolName: tool.name,
    mode: req.mode,
    action: tool.action,
    allowed: true,
    reason: 'Executed successfully',
    idempotencyKey,
  });

  return { ok: true, sandbox: false, data };
}
