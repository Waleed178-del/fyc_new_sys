import { doc, getDoc, setDoc } from 'firebase/firestore';
import { firestoreDb } from './firebase';
import {
  Aircraft,
  CharterQuote,
  ChecklistStatus,
  CrewMember,
  CrewPerDiemSummary,
  FlightLeg,
  McpAuditEntry,
  MelItem,
  OwnerBoardEntry,
  UserRole,
  WebhookSubscription,
  calculateLeonProTier,
  evaluateFtlCompliance,
} from '@fyc/shared';

const now = new Date();
const isoOffset = (hours: number) => new Date(now.getTime() + hours * 3600_000).toISOString();

const state = {
  fleet: [
    { id: 'ac-1', registration: 'N550FY', icaoType: 'GLF5', model: 'Gulfstream G550', mtowLbs: 91000, status: 'ACTIVE' as const, homeBase: 'KTEB', activeMelCount: 1, nextCheckHours: 42 },
    { id: 'ac-2', registration: 'OE-FYA', icaoType: 'C56X', model: 'Cessna Citation XLS+', mtowLbs: 20200, status: 'ACTIVE' as const, homeBase: 'LOWW', activeMelCount: 0, nextCheckHours: 118 },
    { id: 'ac-3', registration: 'G-FYCB', icaoType: 'A320', model: 'Airbus A320neo (ACMI)', mtowLbs: 174165, status: 'ACTIVE' as const, homeBase: 'EGLL', activeMelCount: 2, nextCheckHours: 19 },
    { id: 'ac-4', registration: '9H-FYD', icaoType: 'GLEX', model: 'Bombardier Global 6500', mtowLbs: 99500, status: 'MAINTENANCE' as const, homeBase: 'LMML', activeMelCount: 1, nextCheckHours: 0 },
  ].map((ac): Aircraft => ({ ...ac, ...calculateLeonProTier(ac.mtowLbs) })),

  crew: [
    { id: 'cr-1', code: 'CPT-MK', name: 'Capt. Marcus Vance', rank: 'CPT', baseIcao: 'EGLL', aircraftRatings: ['A320', 'GLF5'], fdpHoursLast24h: 4.5, maxFdpHours: 13, flightHoursLast28d: 62, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: false, status: 'AVAILABLE' },
    { id: 'cr-2', code: 'FO-SL', name: 'FO Sara Lindqvist', rank: 'FO', baseIcao: 'EGLL', aircraftRatings: ['A320'], fdpHoursLast24h: 3.0, maxFdpHours: 13, flightHoursLast28d: 54, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: false, status: 'AVAILABLE' },
    { id: 'cr-3', code: 'CPT-AH', name: 'Capt. Ahmed Hassan', rank: 'CPT', baseIcao: 'KTEB', aircraftRatings: ['GLF5', 'GLEX'], fdpHoursLast24h: 11.2, maxFdpHours: 13, flightHoursLast28d: 88, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: true, status: 'ON_DUTY' },
    { id: 'cr-4', code: 'FO-ER', name: 'FO Elena Rossi', rank: 'FO', baseIcao: 'LOWW', aircraftRatings: ['C56X', 'GLF5'], fdpHoursLast24h: 0, maxFdpHours: 13, flightHoursLast28d: 41, maxFlightHours28d: 100, restRemainingHours: 9.5, currencyExpiringSoon: false, status: 'REST' },
  ] as CrewMember[],

  flights: [
    {
      id: 'flt-101', flightNumber: 'FYC101', aircraftId: 'ac-3', registration: 'G-FYCB',
      departureIcao: 'EGLL', arrivalIcao: 'EDDF', stdUtc: isoOffset(1), staUtc: isoOffset(2.5),
      status: 'SCHEDULED', flightType: 'ACMI', paxCount: 162, captainId: 'cr-1', firstOfficerId: 'cr-2',
      checklists: [
        { id: 'chk-1', label: 'Eurocontrol Slot Confirmed', category: 'PERMITS', status: 'COMPLETED', updatedBy: 'OPS_DISPATCH', updatedAt: isoOffset(-1) },
        { id: 'chk-2', label: 'ForeFlight OFP & Fuel Release', category: 'FUEL', status: 'IN_PROGRESS', updatedBy: 'OPS_DISPATCH', updatedAt: isoOffset(-0.5) },
        { id: 'chk-3', label: 'EDDF Ground Handling Confirmed', category: 'HANDLING', status: 'PENDING', updatedBy: 'SYSTEM', updatedAt: isoOffset(-2) },
      ],
      movementMessages: ['MVT FYC101/15.GFYCB.LHR ETD1400'], version: 1,
    },
    {
      id: 'flt-204', flightNumber: 'FYC204', aircraftId: 'ac-1', registration: 'N550FY',
      departureIcao: 'KTEB', arrivalIcao: 'LSGG', stdUtc: isoOffset(3), staUtc: isoOffset(10.5),
      status: 'DELAYED', flightType: 'CHARTER', paxCount: 9, captainId: 'cr-3',
      checklists: [
        { id: 'chk-4', label: 'NAT Track & Overflight Permits', category: 'PERMITS', status: 'COMPLETED', updatedBy: 'OPS_DISPATCH', updatedAt: isoOffset(-2) },
        { id: 'chk-5', label: 'VIP Catering & Passenger Manifest', category: 'SALES', status: 'COMPLETED', updatedBy: 'SALES', updatedAt: isoOffset(-1) },
        { id: 'chk-6', label: 'MEL 21-51-01 Operational Procedure Brief', category: 'OPS', status: 'BLOCKED', updatedBy: 'MAINTENANCE', updatedAt: isoOffset(-0.3) },
      ],
      movementMessages: ['DLA FYC204/15.N550FY.TEB SI MEL CHECK'], version: 1,
    },
    {
      id: 'flt-309', flightNumber: 'FYC309', aircraftId: 'ac-2', registration: 'OE-FYA',
      departureIcao: 'LOWW', arrivalIcao: 'LFMN', stdUtc: isoOffset(-1), staUtc: isoOffset(0.8),
      status: 'EN_ROUTE', flightType: 'CHARTER', paxCount: 6,
      checklists: [
        { id: 'chk-7', label: 'Flight Watch Active', category: 'OPS', status: 'COMPLETED', updatedBy: 'OPS_DISPATCH', updatedAt: isoOffset(-1) },
      ],
      movementMessages: ['MVT FYC309/15.OEFYA.VIE AD1140/1152 EA1325 NCE'], version: 1,
    },
  ] as FlightLeg[],

  melItems: [
    { id: 'mel-1', aircraftId: 'ac-1', registration: 'N550FY', ataChapter: '21-51-01', category: 'C', description: 'Pack 2 Secondary Temp Sensor Inop', dueDateUtc: isoOffset(120), status: 'OPEN' },
    { id: 'mel-2', aircraftId: 'ac-3', registration: 'G-FYCB', ataChapter: '34-43-02', category: 'B', description: 'Weather Radar Predictive Windshear Advisory', dueDateUtc: isoOffset(48), status: 'DEFERRED' },
    { id: 'mel-3', aircraftId: 'ac-3', registration: 'G-FYCB', ataChapter: '25-20-04', category: 'D', description: 'Row 14B Reading Light Inop', dueDateUtc: isoOffset(1400), status: 'OPEN' },
  ] as MelItem[],

  quotes: [
    { id: 'qt-1', reference: 'AVN-88412', clientName: 'Helvetia Capital', aircraftId: 'ac-1', route: 'KTEB -> LSGG', departureDateUtc: isoOffset(3), priceEur: 84500, taxEur: 4225, avinodeSynced: true, status: 'ACCEPTED' },
    { id: 'qt-2', reference: 'AVN-88499', clientName: 'Vanguard Media', aircraftId: 'ac-2', route: 'LOWW -> LFMN -> EGGW', departureDateUtc: isoOffset(26), priceEur: 28900, taxEur: 1445, avinodeSynced: true, status: 'SENT' },
  ] as CharterQuote[],

  webhooks: [
    { id: 'wh-1', name: 'AMOS MRO Airworthiness Sync', targetUrl: 'https://mro.internal/webhooks/fyc', events: ['mel.updated', 'flight.arrived'], active: true, lastDeliveryStatus: 200, lastDeliveredAt: isoOffset(-0.2) },
    { id: 'wh-2', name: 'BI Data Warehouse Mirror', targetUrl: 'https://warehouse.internal/ingest/ops', events: ['flight.upserted', 'checklist.updated', 'crew.rostered'], active: true, lastDeliveryStatus: 200, lastDeliveredAt: isoOffset(-0.1) },
  ] as WebhookSubscription[],

  mcpAuditLog: [] as McpAuditEntry[],
  wingmanPool: { monthlyLimitTokens: 3_000_000, usedTokens: 142_500, nonTrainingPolicy: true as const },
};

const MCP_TOOLS = [
  { name: 'leon_list_flights', action: 'READ', allowedRoles: ['OPS_DISPATCH', 'CREW_PLANNER', 'SALES', 'MAINTENANCE', 'ADMIN', 'READONLY_AUDITOR'], description: 'List active flight legs, flight watch status, and checklists.' },
  { name: 'leon_get_crew_ftl', action: 'READ', allowedRoles: ['OPS_DISPATCH', 'CREW_PLANNER', 'ADMIN', 'READONLY_AUDITOR'], description: 'Inspect crew FDP/FTL compliance and rest windows.' },
  { name: 'leon_list_mel_items', action: 'READ', allowedRoles: ['OPS_DISPATCH', 'MAINTENANCE', 'ADMIN', 'READONLY_AUDITOR'], description: 'List open and deferred Hold Item List (MEL/HIL) defects.' },
  { name: 'leon_list_quotes', action: 'READ', allowedRoles: ['SALES', 'OPS_DISPATCH', 'ADMIN', 'READONLY_AUDITOR'], description: 'List charter quotes and Avinode sync status.' },
  { name: 'leon_update_checklist', action: 'WRITE', allowedRoles: ['OPS_DISPATCH', 'ADMIN'], description: 'Update an OPS/Handling/Fuel checklist item on a flight leg.' },
  { name: 'leon_upsert_flight_leg', action: 'WRITE', allowedRoles: ['OPS_DISPATCH', 'ADMIN'], description: 'Create or update a flight leg with mandatory idempotencyKey in production.' },
  { name: 'leon_create_mel', action: 'WRITE', allowedRoles: ['MAINTENANCE', 'ADMIN'], description: 'Create a new MEL/HIL defect item on an aircraft.' },
  { name: 'leon_auto_roster_flight', action: 'WRITE', allowedRoles: ['CREW_PLANNER', 'OPS_DISPATCH', 'ADMIN'], description: 'Auto-roster FTL-compliant crew onto a flight leg.' },
];

let firestoreHydrated = false;

async function hydrateFromFirestore(): Promise<void> {
  if (firestoreHydrated) return;
  firestoreHydrated = true;
  try {
    const ref = doc(firestoreDb, 'fyc_state', 'ledger');
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const remote = snap.data() as Partial<typeof state>;
      if (Array.isArray(remote.fleet)) state.fleet = remote.fleet;
      if (Array.isArray(remote.flights)) state.flights = remote.flights;
      if (Array.isArray(remote.crew)) state.crew = remote.crew;
      if (Array.isArray(remote.melItems)) state.melItems = remote.melItems;
      if (Array.isArray(remote.quotes)) state.quotes = remote.quotes;
      if (Array.isArray(remote.webhooks)) state.webhooks = remote.webhooks;
      if (Array.isArray(remote.mcpAuditLog)) state.mcpAuditLog = remote.mcpAuditLog;
      if (remote.wingmanPool) state.wingmanPool = remote.wingmanPool;
    } else {
      await setDoc(ref, state);
    }
  } catch {
    // Firestore unavailable or rules blocked; keep local state
  }
}

function persistToFirestore(): void {
  void setDoc(doc(firestoreDb, 'fyc_state', 'ledger'), state).catch(() => {
    // ignore offline/rules errors
  });
}

export async function handleLocalApi(url: string, init?: RequestInit): Promise<Response> {
  await hydrateFromFirestore();
  const method = (init?.method ?? 'GET').toUpperCase();
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  const json = (data: unknown, status = 200) => {
    if (method !== 'GET') persistToFirestore();
    return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  };

  if (url === '/api/overview') {
    return json({
      ...state,
      warehouseSnapshot: {
        exportedAtUtc: new Date().toISOString(),
        monthlyFleetLicenseEur: state.fleet.reduce((s, a) => s + a.monthlyLicenseEur, 0),
        counts: { fleet: state.fleet.length, flights: state.flights.length, crew: state.crew.length, melItems: state.melItems.length, quotes: state.quotes.length },
      },
    });
  }

  if (url === '/api/crew/per-diems') {
    const perDiems: CrewPerDiemSummary[] = state.crew.map((c) => {
      const dailyRateEur = c.rank === 'CPT' ? 95 : c.rank === 'FO' ? 75 : 60;
      const dutyDays = c.status === 'ON_DUTY' ? 3 : c.status === 'AVAILABLE' ? 2 : 1;
      return {
        crewId: c.id,
        code: c.code,
        name: c.name,
        rank: c.rank,
        baseIcao: c.baseIcao,
        dutyDays,
        dailyRateEur,
        totalAllowanceEur: dutyDays * dailyRateEur,
        currency: 'EUR',
      };
    });
    return json({
      perDiems,
      totalEur: perDiems.reduce((s, p) => s + p.totalAllowanceEur, 0),
    });
  }

  if (url === '/api/owner-board') {
    const aircraft: OwnerBoardEntry[] = state.fleet.map((a) => {
      const acFlights = state.flights.filter((f) => f.aircraftId === a.id);
      const charterRevenueEur = state.quotes.filter((q) => q.aircraftId === a.id && q.status === 'ACCEPTED').reduce((s, q) => s + q.priceEur, 0);
      return {
        aircraftId: a.id,
        registration: a.registration,
        model: a.model,
        tier: a.tier,
        status: a.status,
        flightCount: acFlights.length,
        utilizationHours: Number((acFlights.length * 3.5).toFixed(1)),
        activeMelCount: a.activeMelCount,
        monthlyLicenseEur: a.monthlyLicenseEur,
        charterRevenueEur,
        netOwnerContributionEur: charterRevenueEur - a.monthlyLicenseEur,
      };
    });
    return json({
      generatedAtUtc: new Date().toISOString(),
      totalMonthlyLicenseEur: aircraft.reduce((s, a) => s + a.monthlyLicenseEur, 0),
      totalCharterRevenueEur: aircraft.reduce((s, a) => s + a.charterRevenueEur, 0),
      aircraft,
    });
  }

  if (url === '/api/mcp/tools') {
    return json({ tools: MCP_TOOLS, auditLog: state.mcpAuditLog });
  }

  if (url.startsWith('/api/reports/wizard')) {
    return json({ generatedAtUtc: new Date().toISOString(), mode: 'standalone-demo', fleet: state.fleet.length, flights: state.flights.length, crew: state.crew.length, quotes: state.quotes.length });
  }

  if (url === '/api/wingman/chat' && method === 'POST') {
    const prompt = String(body.prompt ?? '').toLowerCase();
    const role = (body.role ?? 'OPS_DISPATCH') as UserRole;
    let reply = `Wingman (${role}): Tracking ${state.flights.length} flights, ${state.fleet.length} aircraft, and ${state.melItems.length} MEL items. Ask about delays/MEL, crew FTL, or fleet MTOW cost.`;
    if (prompt.includes('delay') || prompt.includes('mel')) {
      const delayed = state.flights.filter((f) => f.status === 'DELAYED');
      reply = `OPS Status: ${delayed.length} delayed flight(s) (${delayed.map((f) => `${f.flightNumber} ${f.registration}`).join(', ') || 'none'}). Open/Deferred MEL items: ${state.melItems.length}.`;
    } else if (prompt.includes('crew') || prompt.includes('ftl')) {
      reply = role === 'SALES'
        ? 'Access restricted: Your SALES role does not include Crew FTL/Rest records.'
        : `Crew FTL Summary: ${state.crew.filter((c) => c.status === 'AVAILABLE').length} crew AVAILABLE; ${state.crew.filter((c) => c.currencyExpiringSoon).length} currency expiring soon.`;
    } else if (prompt.includes('cost') || prompt.includes('mtow') || prompt.includes('fleet')) {
      const totalEur = state.fleet.reduce((s, a) => s + a.monthlyLicenseEur, 0);
      reply = `Fleet Licensing (Leon PRO MTOW Tiers): ${state.fleet.length} tails totaling €${totalEur.toLocaleString()}/month.`;
    }
    const tokensUsed = Math.max(80, Math.round((prompt.length + reply.length) * 1.4));
    state.wingmanPool.usedTokens += tokensUsed;
    return json({ reply, role, tokensUsed, poolRemaining: state.wingmanPool.monthlyLimitTokens - state.wingmanPool.usedTokens, nonTrainingPolicy: true });
  }

  if (url === '/graphql' && method === 'POST') {
    return json({ data: { flights: state.flights, fleet: state.fleet, crew: state.crew } });
  }

  if (url === '/api/pipelines/ssim' && method === 'POST') {
    const parts = String(body.message ?? '').trim().split(/\s+/);
    if (parts.length >= 7) {
      const [, flightNumber, aircraftId, dep, arr, stdUtc, staUtc] = parts;
      const ac = state.fleet.find((a) => a.id === aircraftId) ?? state.fleet[0];
      state.flights.push({
        id: `flt-${Date.now()}`, flightNumber, aircraftId: ac.id, registration: ac.registration,
        departureIcao: dep.toUpperCase(), arrivalIcao: arr.toUpperCase(), stdUtc, staUtc,
        status: 'SCHEDULED', flightType: 'AIRLINE', paxCount: 0, checklists: [], movementMessages: [], version: 1,
      });
    }
    return json({ parsedCount: 1 });
  }

  if (url === '/api/pipelines/solver' && method === 'POST') {
    return json({
      solver: 'FYC-IROPS-MILP-v1 (Standalone Demo)',
      evaluatedDelayedFlights: state.flights.filter((f) => f.status === 'DELAYED').length,
      recommendations: state.flights.filter((f) => f.status === 'DELAYED').map((f) => ({ flightId: f.id, flightNumber: f.flightNumber, action: `Swap standby crew for ${f.registration}` })),
    });
  }

  const chkMatch = url.match(/^\/api\/flights\/([^/]+)\/checklists\/([^/]+)$/);
  if (chkMatch && method === 'PATCH') {
    const flight = state.flights.find((f) => f.id === chkMatch[1]);
    const item = flight?.checklists.find((c) => c.id === chkMatch[2]);
    if (item) {
      item.status = body.status as ChecklistStatus;
      item.updatedBy = String(body.actor ?? 'OPS_DISPATCH');
      item.updatedAt = new Date().toISOString();
    }
    return json(flight ?? {});
  }

  const mvtMatch = url.match(/^\/api\/flights\/([^/]+)\/movements$/);
  if (mvtMatch && method === 'POST') {
    const flight = state.flights.find((f) => f.id === mvtMatch[1]);
    if (flight) {
      const msg = String(body.message ?? '').trim();
      flight.movementMessages.push(msg);
      if (msg.toUpperCase().startsWith('DLA')) flight.status = 'DELAYED';
    }
    return json(flight ?? {});
  }

  const rosterMatch = url.match(/^\/api\/flights\/([^/]+)\/auto-roster$/);
  if (rosterMatch && method === 'POST') {
    const flight = state.flights.find((f) => f.id === rosterMatch[1]);
    if (flight) {
      const ac = state.fleet.find((a) => a.id === flight.aircraftId);
      const cpt = state.crew.find((c) => c.rank === 'CPT' && ac && c.aircraftRatings.includes(ac.icaoType) && evaluateFtlCompliance(c, 2).compliant);
      if (cpt) flight.captainId = cpt.id;
    }
    return json({ flight, warnings: [] });
  }

  const melMatch = url.match(/^\/api\/mel\/([^/]+)$/);
  if (melMatch && method === 'PATCH') {
    const mel = state.melItems.find((m) => m.id === melMatch[1]);
    if (mel) mel.status = body.status;
    return json(mel ?? {});
  }

  if (url === '/api/quotes' && method === 'POST') {
    const priceEur = Number(body.priceEur ?? 0);
    const created: CharterQuote = {
      id: `qt-${Date.now()}`,
      reference: `AVN-${Math.floor(10000 + Math.random() * 89999)}`,
      clientName: String(body.clientName ?? 'Client'),
      aircraftId: String(body.aircraftId ?? 'ac-1'),
      route: String(body.route ?? 'LOWW -> LFMN'),
      departureDateUtc: String(body.departureDateUtc ?? isoOffset(24)),
      priceEur,
      taxEur: Math.round(priceEur * 0.05),
      avinodeSynced: Boolean(body.avinodeSynced),
      status: 'DRAFT',
    };
    state.quotes.push(created);
    return json(created, 201);
  }

  const whMatch = url.match(/^\/api\/webhooks\/([^/]+)\/test$/);
  if (whMatch && method === 'POST') {
    const wh = state.webhooks.find((w) => w.id === whMatch[1]);
    if (wh) {
      wh.lastDeliveryStatus = 200;
      wh.lastDeliveredAt = new Date().toISOString();
    }
    return json(wh ?? {});
  }

  if (url === '/api/mcp/invoke' && method === 'POST') {
    const tool = MCP_TOOLS.find((t) => t.name === body.toolName);
    const allowed = Boolean(tool && tool.allowedRoles.includes(body.role));
    const entry: McpAuditEntry = {
      id: `aud-${Date.now()}`,
      timestamp: new Date().toISOString(),
      actor: String(body.actor ?? 'agent@fyc.aero'),
      role: body.role as UserRole,
      toolName: String(body.toolName),
      mode: body.mode,
      action: (tool?.action as 'READ' | 'WRITE') ?? 'READ',
      allowed,
      reason: allowed
        ? body.mode === 'SANDBOX'
          ? 'Validated in SANDBOX dry-run mode (no production state mutated)'
          : 'Executed successfully'
        : `RBAC denied: role ${body.role} cannot call ${body.toolName}`,
    };
    state.mcpAuditLog.unshift(entry);
    return json({ ok: allowed, sandbox: body.mode === 'SANDBOX', message: entry.reason }, allowed ? 200 : 403);
  }

  return json({ ok: true });
}

const API_BASE = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
let useLocalFallback = false;

export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const targetUrl = API_BASE ? `${API_BASE}${url}` : url;
  if (useLocalFallback && !API_BASE) {
    return handleLocalApi(url, init);
  }
  try {
    const res = await fetch(targetUrl, init);
    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      return res;
    }
    if (API_BASE) return res;
    useLocalFallback = true;
    return handleLocalApi(url, init);
  } catch (err) {
    if (API_BASE) throw err;
    useLocalFallback = true;
    return handleLocalApi(url, init);
  }
}
