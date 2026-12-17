import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from './localApi';
import { MonthlyCrewScheduler } from './MonthlyCrewScheduler';
import { FomsDepartments } from './foms/FomsDepartments';
import type {
  Aircraft,
  CharterQuote,
  ChecklistStatus,
  CrewMember,
  CrewPerDiemSummary,
  FlightLeg,
  McpAuditEntry,
  MelItem,
  OwnerBoardEntry,
  ReportWizardType,
  UserRole,
  WebhookSubscription,
} from '@fyc/shared';

interface OverviewData {
  fleet: Aircraft[];
  flights: FlightLeg[];
  crew: CrewMember[];
  melItems: MelItem[];
  quotes: CharterQuote[];
  webhooks: WebhookSubscription[];
  mcpAuditLog: McpAuditEntry[];
  wingmanPool: { monthlyLimitTokens: number; usedTokens: number; nonTrainingPolicy: true };
  warehouseSnapshot: { exportedAtUtc: string; monthlyFleetLicenseEur: number; counts: Record<string, number> };
}

interface PerDiemsResponse {
  perDiems: CrewPerDiemSummary[];
  totalEur: number;
}

interface OwnerBoardResponse {
  generatedAtUtc: string;
  totalMonthlyLicenseEur: number;
  totalCharterRevenueEur: number;
  aircraft: OwnerBoardEntry[];
}

interface McpToolSpec {
  name: string;
  action: 'READ' | 'WRITE';
  allowedRoles: UserRole[];
  description: string;
  requiresIdempotencyKey?: boolean;
}

type Tab = 'OPS' | 'CREW' | 'FLEET' | 'BACKBONE' | 'MCP' | 'SCHEDULER' | 'FOMS';
type OpsView = 'TABLE' | 'TIMELINE' | 'CALENDAR';

const CHECKLIST_CYCLE: ChecklistStatus[] = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'];
const MEL_CYCLE: MelItem['status'][] = ['OPEN', 'DEFERRED', 'CLEARED'];

const GQL_PRESETS: Record<'FLEET' | 'FLIGHTS' | 'CREW', string> = {
  FLEET: '{ fleet { registration model mtowLbs tier monthlyLicenseEur status activeMelCount } }',
  FLIGHTS: '{ flights { flightNumber registration departureIcao arrivalIcao stdUtc staUtc status flightType } }',
  CREW: '{ crew { code name rank baseIcao fdpHoursLast24h maxFdpHours flightHoursLast28d maxFlightHours28d status } }',
};

const QUICK_PROMPTS = [
  { label: 'Delays & MEL', prompt: 'Summarize current flight delays and open MEL items.' },
  { label: 'Crew FTL', prompt: 'Check crew FTL and FDP compliance limits.' },
  { label: 'Fleet MTOW Cost', prompt: 'What is our monthly Fleet MTOW Leon PRO licensing cost?' },
];

function nextChecklistStatus(current: ChecklistStatus): ChecklistStatus {
  const idx = CHECKLIST_CYCLE.indexOf(current);
  return CHECKLIST_CYCLE[(idx + 1) % CHECKLIST_CYCLE.length];
}

function nextMelStatus(current: MelItem['status']): MelItem['status'] {
  const idx = MEL_CYCLE.indexOf(current);
  return MEL_CYCLE[(idx + 1) % MEL_CYCLE.length];
}

function checklistBadgeTone(status: ChecklistStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'ok';
    case 'IN_PROGRESS':
      return 'info';
    case 'BLOCKED':
      return 'danger';
    default:
      return 'warn';
  }
}

function melBadgeTone(status: MelItem['status']): string {
  if (status === 'CLEARED') return 'ok';
  if (status === 'DEFERRED') return 'warn';
  return 'danger';
}

function progressTone(ratio: number): string {
  if (ratio >= 0.9) return 'danger';
  if (ratio >= 0.7) return 'warn';
  return 'ok';
}

function formatUtcTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(11, 16) + 'Z';
}

function formatUtcDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function App() {
  const [tab, setTab] = useState<Tab>('OPS');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [wingmanOpen, setWingmanOpen] = useState(false);
  const [opsView, setOpsView] = useState<OpsView>('TABLE');
  const [role, setRole] = useState<UserRole>('OPS_DISPATCH');
  const [data, setData] = useState<OverviewData | null>(null);
  const [perDiems, setPerDiems] = useState<PerDiemsResponse | null>(null);
  const [ownerBoard, setOwnerBoard] = useState<OwnerBoardResponse | null>(null);
  const [mcpTools, setMcpTools] = useState<McpToolSpec[]>([]);
  const [selectedMcpTool, setSelectedMcpTool] = useState<string>('leon_upsert_flight_leg');

  const [banner, setBanner] = useState<string>('');
  const [gqlQuery, setGqlQuery] = useState<string>(GQL_PRESETS.FLIGHTS);
  const [gqlOutput, setGqlOutput] = useState<string>('');
  const [ssimInput, setSsimInput] = useState<string>(
    'ASM FYC410 ac-2 LOWW EGLL 2026-12-16T08:00:00Z 2026-12-16T10:30:00Z',
  );
  const [solverOutput, setSolverOutput] = useState<string>('');
  const [reportType, setReportType] = useState<ReportWizardType>('ops');
  const [reportOutput, setReportOutput] = useState<string>('');
  const [mcpMode, setMcpMode] = useState<'SANDBOX' | 'PRODUCTION'>('SANDBOX');
  const [mcpResult, setMcpResult] = useState<string>('');
  const [chatInput, setChatInput] = useState<string>('');
  const [chatLog, setChatLog] = useState<Array<{ who: 'user' | 'ai'; text: string }>>([
    {
      who: 'ai',
      text: 'Wingman AI online (Zero-Training Policy). Ask about delays/MEL, crew FTL, or fleet MTOW licensing.',
    },
  ]);

  const [movementFlightId, setMovementFlightId] = useState<string>('');
  const [movementMessage, setMovementMessage] = useState<string>('');

  const [quoteClientName, setQuoteClientName] = useState<string>('');
  const [quoteAircraftId, setQuoteAircraftId] = useState<string>('');
  const [quoteRoute, setQuoteRoute] = useState<string>('');
  const [quoteDepartureDate, setQuoteDepartureDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [quotePriceEur, setQuotePriceEur] = useState<string>('');
  const [quoteAvinodeSynced, setQuoteAvinodeSynced] = useState<boolean>(false);

  const loadAll = useCallback(async () => {
    const [overviewRes, perDiemsRes, ownerBoardRes, mcpRes] = await Promise.all([
      apiFetch('/api/overview'),
      apiFetch('/api/crew/per-diems'),
      apiFetch('/api/owner-board'),
      apiFetch('/api/mcp/tools'),
    ]);
    if (overviewRes.ok) setData(await overviewRes.json());
    if (perDiemsRes.ok) setPerDiems(await perDiemsRes.json());
    if (ownerBoardRes.ok) setOwnerBoard(await ownerBoardRes.json());
    if (mcpRes.ok) {
      const mcpJson = await mcpRes.json();
      setMcpTools(mcpJson.tools ?? []);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const sendWingmanPrompt = async (promptText: string) => {
    const prompt = promptText.trim();
    if (!prompt) return;
    setChatLog((prev) => [...prev, { who: 'user', text: prompt }]);
    setChatInput('');
    const res = await apiFetch('/api/wingman/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, role }),
    });
    const json = await res.json();
    setChatLog((prev) => [...prev, { who: 'ai', text: `${json.reply} (${json.tokensUsed} tokens)` }]);
    void loadAll();
  };

  const handleWingmanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendWingmanPrompt(chatInput);
  };

  const cycleChecklist = async (flightId: string, itemId: string, current: ChecklistStatus) => {
    const next = nextChecklistStatus(current);
    const res = await apiFetch(`/api/flights/${flightId}/checklists/${itemId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next, actor: role }),
    });
    if (res.ok) {
      setBanner(`Updated checklist item to ${next} as ${role}.`);
      await loadAll();
    }
  };

  const runAutoRoster = async (flightId: string, flightNumber: string) => {
    const res = await apiFetch(`/api/flights/${flightId}/auto-roster`, { method: 'POST' });
    const json = await res.json();
    if (res.ok) {
      const assigned = [json.assignedCaptain && `CPT: ${json.assignedCaptain}`, json.assignedFo && `FO: ${json.assignedFo}`]
        .filter(Boolean)
        .join(', ');
      const warnText = json.warnings?.length ? ` Warnings: ${json.warnings.join('; ')}` : '';
      setBanner(`Auto-Roster ${flightNumber}: ${assigned || 'No eligible crew found'}.${warnText}`);
      await loadAll();
    } else {
      setBanner(`Auto-Roster failed for ${flightNumber}: ${json.error ?? 'Unknown error'}`);
    }
  };

  const toggleMelStatus = async (mel: MelItem) => {
    const next = nextMelStatus(mel.status);
    const res = await apiFetch(`/api/mel/${mel.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    });
    if (res.ok) {
      setBanner(`MEL ${mel.ataChapter} (${mel.registration}) set to ${next}.`);
      await loadAll();
    }
  };

  const handleLogMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetFlightId = movementFlightId || data?.flights[0]?.id || '';
    const message = movementMessage.trim();
    if (!targetFlightId || !message) {
      setBanner('Select a flight and enter a movement message.');
      return;
    }
    const res = await apiFetch(`/api/flights/${targetFlightId}/movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    });
    const json = await res.json();
    if (res.ok) {
      const flightLabel = json.flight?.flightNumber ?? targetFlightId;
      setBanner(`Logged movement message for ${flightLabel}.`);
      setMovementMessage('');
      await loadAll();
    } else {
      setBanner(`Movement log failed: ${json.error ?? 'Unknown error'}`);
    }
  };

  const handleCreateQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientName = quoteClientName.trim();
    const aircraftId = quoteAircraftId || data?.fleet[0]?.id || '';
    const route = quoteRoute.trim();
    const priceEur = Number(quotePriceEur);
    const departureDateUtc = quoteDepartureDate ? `${quoteDepartureDate}T10:00:00Z` : new Date().toISOString();

    if (!clientName || !aircraftId || !route || !Number.isFinite(priceEur) || priceEur <= 0) {
      setBanner('Please fill client name, aircraft, route, and a valid positive EUR price.');
      return;
    }

    const res = await apiFetch('/api/quotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName,
        aircraftId,
        route,
        departureDateUtc,
        priceEur,
        avinodeSynced: quoteAvinodeSynced,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setBanner(`Created charter quote ${json.quote?.reference ?? ''} for ${clientName}.`);
      setQuoteClientName('');
      setQuoteRoute('');
      setQuotePriceEur('');
      setQuoteAvinodeSynced(false);
      await loadAll();
    } else {
      setBanner(`Quote creation failed: ${json.error ?? 'Unknown error'}`);
    }
  };

  const runGraphql = async (queryOverride?: string) => {
    const queryToRun = queryOverride ?? gqlQuery;
    const res = await apiFetch('/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: queryToRun }),
    });
    setGqlOutput(JSON.stringify(await res.json(), null, 2));
  };

  const ingestSsim = async () => {
    const res = await apiFetch('/api/pipelines/ssim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: ssimInput }),
    });
    const json = await res.json();
    setBanner(`SSIM/ASM ingested: ${json.parsedCount ?? 0} flight(s) upserted.`);
    await loadAll();
  };

  const runIropsSolver = async () => {
    const res = await apiFetch('/api/pipelines/solver', { method: 'POST' });
    setSolverOutput(JSON.stringify(await res.json(), null, 2));
  };

  const testWebhookDelivery = async (webhookId: string, name: string) => {
    const res = await apiFetch(`/api/webhooks/${webhookId}/test`, { method: 'POST' });
    const json = await res.json();
    if (res.ok) {
      setBanner(`Webhook "${name}" test delivery succeeded (HTTP ${json.status ?? 200}).`);
      await loadAll();
    }
  };

  const runReportWizard = async (type: ReportWizardType) => {
    const res = await apiFetch(`/api/reports/wizard?type=${type}`);
    setReportOutput(JSON.stringify(await res.json(), null, 2));
  };

  const testMcpTool = async () => {
    const argsByTool: Record<string, Record<string, unknown>> = {
      leon_upsert_flight_leg: {
        flightNumber: 'FYC888',
        aircraftId: 'ac-2',
        departureIcao: 'LOWW',
        arrivalIcao: 'LFMN',
        stdUtc: '2026-12-17T09:00:00Z',
        staUtc: '2026-12-17T11:00:00Z',
        idempotencyKey: mcpMode === 'PRODUCTION' ? `mcp-${Date.now()}` : undefined,
      },
      leon_update_checklist: {
        flightId: data?.flights[0]?.id ?? 'flt-1',
        itemId: data?.flights[0]?.checklists[0]?.id ?? 'chk-1',
        status: 'COMPLETED',
      },
      leon_create_mel: {
        aircraftId: 'ac-1',
        ataChapter: '34-40',
        category: 'C',
        description: 'WX Radar tilt advisory',
        dueDateUtc: '2026-12-28T00:00:00Z',
      },
      leon_auto_roster_flight: {
        flightId: data?.flights[0]?.id ?? 'flt-1',
      },
    };

    const res = await apiFetch('/api/mcp/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolName: selectedMcpTool,
        actor: 'external-agent@fyc.aero',
        role,
        mode: mcpMode,
        args: argsByTool[selectedMcpTool] ?? {},
      }),
    });
    setMcpResult(JSON.stringify(await res.json(), null, 2));
    await loadAll();
  };

  // Timeline & Calendar derivations
  const timelineBounds = useMemo(() => {
    const flights = data?.flights ?? [];
    if (flights.length === 0) return { minMs: 0, maxMs: 1 };
    const starts = flights.map((f) => new Date(f.stdUtc).getTime());
    const ends = flights.map((f) => new Date(f.staUtc).getTime());
    const minMs = Math.min(...starts);
    const maxMs = Math.max(...ends);
    return { minMs, maxMs: Math.max(maxMs, minMs + 3600_000) };
  }, [data?.flights]);

  const calendarByDate = useMemo(() => {
    const grouped = new Map<string, FlightLeg[]>();
    for (const f of data?.flights ?? []) {
      const day = formatUtcDate(f.stdUtc);
      const list = grouped.get(day) ?? [];
      list.push(f);
      grouped.set(day, list);
    }
    return Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [data?.flights]);

  const poolRatio = data
    ? Math.min(1, data.wingmanPool.usedTokens / data.wingmanPool.monthlyLimitTokens)
    : 0;
  const poolPct = Math.round(poolRatio * 100);

  const navItems: Array<{ id: Tab; icon: string; label: string }> = [
    { id: 'OPS', icon: '✈', label: '1. OPS & Dispatch' },
    { id: 'CREW', icon: '👨‍✈️', label: '2. Crew & FTL' },
    { id: 'FLEET', icon: '🛩', label: '3. Fleet, MEL & Sales' },
    { id: 'BACKBONE', icon: '⚙', label: '4. Backbone & API' },
    { id: 'MCP', icon: '🛡', label: '5. MCP Governance' },
    { id: 'SCHEDULER', icon: '📅', label: '6. Monthly Scheduler' },
    { id: 'FOMS', icon: '🏢', label: '7. FOMS Departments' },
  ];

  return (
    <div className="layout">
      <aside className={`sidebar ${sidebarOpen ? '' : 'collapsed'}`}>
        <div className="sidebar-header">
          {sidebarOpen && <strong style={{ fontSize: 14 }}>FYC Nav</strong>}
          <button
            className="secondary"
            style={{ padding: '4px 8px', fontSize: 13 }}
            title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            onClick={() => setSidebarOpen((v) => !v)}
          >
            {sidebarOpen ? '◀' : '☰'}
          </button>
        </div>
        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`tab ${tab === item.id ? 'active' : ''}`}
              title={item.label}
              onClick={() => setTab(item.id)}
            >
              <span>{item.icon}</span>
              {sidebarOpen && <span>{item.label}</span>}
            </button>
          ))}
        </nav>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1 style={{ margin: 0, fontSize: 20 }}>FYC Aviation OS</h1>
            <small style={{ color: 'var(--muted)' }}>
              Three-Layer Leon PRO Architecture: Operational Core · Deterministic Backbone · Dual-Mode Agentic Layer
            </small>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Active Role:</label>
            <select value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
              <option value="OPS_DISPATCH">OPS_DISPATCH</option>
              <option value="CREW_PLANNER">CREW_PLANNER</option>
              <option value="SALES">SALES</option>
              <option value="MAINTENANCE">MAINTENANCE</option>
              <option value="READONLY_AUDITOR">READONLY_AUDITOR</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </div>
        </header>

        {banner && (
          <div className="toast">
            <span>{banner}</span>
            <button className="secondary sm" onClick={() => setBanner('')}>
              Dismiss
            </button>
          </div>
        )}

        {!data ? (
          <div className="card">Connecting to FYC Aviation OS API...</div>
        ) : (
          <>
            <div className="grid">
              <div className="card">
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>Active Flights</div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>{data.flights.length}</div>
              </div>
              <div className="card">
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>Fleet Monthly License (Leon PRO)</div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>
                  €{data.warehouseSnapshot.monthlyFleetLicenseEur.toLocaleString()}
                </div>
              </div>
              <div className="card">
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>Open / Deferred MEL</div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>
                  {data.melItems.filter((m) => m.status !== 'CLEARED').length} / {data.melItems.length}
                </div>
              </div>
              <div className="card">
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>Wingman Pool Used</div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>{poolPct}%</div>
              </div>
            </div>

            {tab === 'OPS' && (
              <div className="card">
                <div className="card-header">
                  <h2 className="card-title">Flight Watch & OPS Checklists</h2>
                  <div className="segmented">
                    <button
                      className={opsView === 'TABLE' ? 'active' : ''}
                      onClick={() => setOpsView('TABLE')}
                    >
                      Table
                    </button>
                    <button
                      className={opsView === 'TIMELINE' ? 'active' : ''}
                      onClick={() => setOpsView('TIMELINE')}
                    >
                      Timeline
                    </button>
                    <button
                      className={opsView === 'CALENDAR' ? 'active' : ''}
                      onClick={() => setOpsView('CALENDAR')}
                    >
                      Calendar
                    </button>
                  </div>
                </div>

                {opsView === 'TABLE' && (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Flight</th>
                          <th>Tail</th>
                          <th>Route & Schedule</th>
                          <th>Type</th>
                          <th>Status</th>
                          <th>Checklists (Click to Cycle)</th>
                          <th>Crew Roster</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.flights.map((f) => {
                          const cpt = data.crew.find((c) => c.id === f.captainId);
                          const fo = data.crew.find((c) => c.id === f.firstOfficerId);
                          return (
                            <tr key={f.id}>
                              <td><strong>{f.flightNumber}</strong></td>
                              <td>{f.registration}</td>
                              <td>
                                <div>{f.departureIcao} → {f.arrivalIcao}</div>
                                <small style={{ color: 'var(--muted)' }}>
                                  {formatUtcDate(f.stdUtc)} {formatUtcTime(f.stdUtc)}–{formatUtcTime(f.staUtc)}
                                </small>
                              </td>
                              <td>{f.flightType}</td>
                              <td>
                                <span
                                  className={`badge ${
                                    f.status === 'DELAYED' ? 'danger' : f.status === 'EN_ROUTE' ? 'info' : 'ok'
                                  }`}
                                >
                                  {f.status}
                                </span>
                              </td>
                              <td>
                                <div className="checklist-wrap">
                                  {f.checklists.map((c) => (
                                    <button
                                      key={c.id}
                                      type="button"
                                      className={`badge badge-btn ${checklistBadgeTone(c.status)}`}
                                      title={`Click to cycle status (updated by ${c.updatedBy})`}
                                      onClick={() => cycleChecklist(f.id, c.id, c.status)}
                                    >
                                      {c.label}: {c.status}
                                    </button>
                                  ))}
                                </div>
                              </td>
                              <td>
                                <div style={{ fontSize: 12, marginBottom: 4, color: 'var(--muted)' }}>
                                  {cpt ? cpt.code : '—'} / {fo ? fo.code : '—'}
                                </div>
                                <button
                                  className="secondary sm"
                                  onClick={() => runAutoRoster(f.id, f.flightNumber)}
                                >
                                  Auto-Roster
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {opsView === 'TIMELINE' && (
                  <div className="gantt-container">
                    <div className="gantt-axis">
                      <span>Tail</span>
                      <div className="gantt-ticks">
                        <span>{formatUtcDate(new Date(timelineBounds.minMs).toISOString())} {formatUtcTime(new Date(timelineBounds.minMs).toISOString())}</span>
                        <span>Schedule Span (UTC)</span>
                        <span>{formatUtcDate(new Date(timelineBounds.maxMs).toISOString())} {formatUtcTime(new Date(timelineBounds.maxMs).toISOString())}</span>
                      </div>
                    </div>
                    {data.fleet.map((ac) => {
                      const tailFlights = data.flights.filter((f) => f.aircraftId === ac.id);
                      const span = timelineBounds.maxMs - timelineBounds.minMs;
                      return (
                        <div key={ac.id} className="gantt-row">
                          <div className="gantt-tail">
                            {ac.registration}
                            <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 400 }}>{ac.icaoType}</div>
                          </div>
                          <div className="gantt-track">
                            {tailFlights.map((f) => {
                              const startMs = new Date(f.stdUtc).getTime();
                              const endMs = new Date(f.staUtc).getTime();
                              const leftPct = Math.max(0, ((startMs - timelineBounds.minMs) / span) * 100);
                              const widthPct = Math.max(8, ((endMs - startMs) / span) * 100);
                              const tone = f.status === 'DELAYED' ? 'danger' : f.status === 'EN_ROUTE' ? 'info' : 'ok';
                              return (
                                <div
                                  key={f.id}
                                  className={`gantt-bar ${tone}`}
                                  style={{ left: `${Math.min(leftPct, 92)}%`, width: `${Math.min(widthPct, 100 - leftPct)}%` }}
                                  title={`${f.flightNumber}: ${f.departureIcao}→${f.arrivalIcao} (${f.status})`}
                                >
                                  {f.flightNumber} {f.departureIcao}→{f.arrivalIcao}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {opsView === 'CALENDAR' && (
                  <div className="calendar-grid">
                    {calendarByDate.map(([day, flights]) => (
                      <div key={day} className="calendar-day">
                        <div className="calendar-day-header">
                          <span>{day}</span>
                          <span className="badge info">{flights.length} leg(s)</span>
                        </div>
                        {flights.map((f) => (
                          <div key={f.id} className="calendar-item">
                            <div>
                              <strong>{f.flightNumber}</strong> ({f.registration})
                              <div style={{ color: 'var(--muted)' }}>
                                {f.departureIcao} → {f.arrivalIcao} · {formatUtcTime(f.stdUtc)}
                              </div>
                            </div>
                            <span
                              className={`badge ${
                                f.status === 'DELAYED' ? 'danger' : f.status === 'EN_ROUTE' ? 'info' : 'ok'
                              }`}
                            >
                              {f.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleLogMovement}
                  style={{
                    marginTop: 14,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                  }}
                >
                  <strong style={{ fontSize: 13 }}>Movement Message Quick-Log:</strong>
                  <select
                    aria-label="Movement flight"
                    value={movementFlightId || data.flights[0]?.id || ''}
                    onChange={(e) => setMovementFlightId(e.target.value)}
                  >
                    {data.flights.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.flightNumber} ({f.registration}) {f.departureIcao}→{f.arrivalIcao}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    aria-label="Movement message"
                    placeholder="DLA FYC101/17.GFYCB.LHR SI WX"
                    value={movementMessage}
                    onChange={(e) => setMovementMessage(e.target.value)}
                    style={{ flex: '1 1 260px' }}
                  />
                  <button type="submit">Log Movement</button>
                </form>
              </div>
            )}

            {tab === 'CREW' && (
              <>
                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Crew & Regulatory FTL / FDP Compliance</h2>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Crew</th>
                          <th>Rank / Base</th>
                          <th>Ratings</th>
                          <th>FDP (24h)</th>
                          <th>Flight Hours (28d)</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.crew.map((c) => {
                          const fdpRatio = c.maxFdpHours > 0 ? c.fdpHoursLast24h / c.maxFdpHours : 0;
                          const fhRatio = c.maxFlightHours28d > 0 ? c.flightHoursLast28d / c.maxFlightHours28d : 0;
                          return (
                            <tr key={c.id}>
                              <td>
                                <strong>{c.name}</strong> ({c.code})
                              </td>
                              <td>{c.rank} · {c.baseIcao}</td>
                              <td>{c.aircraftRatings.join(', ')}</td>
                              <td>
                                <div className="progress-block">
                                  <div className="progress-label">
                                    <span>{c.fdpHoursLast24h}h / {c.maxFdpHours}h</span>
                                    <span>{Math.round(fdpRatio * 100)}%</span>
                                  </div>
                                  <div className="progress-track">
                                    <div
                                      className={`progress-fill ${progressTone(fdpRatio)}`}
                                      style={{ width: `${Math.min(100, Math.round(fdpRatio * 100))}%` }}
                                    />
                                  </div>
                                </div>
                              </td>
                              <td>
                                <div className="progress-block">
                                  <div className="progress-label">
                                    <span>{c.flightHoursLast28d}h / {c.maxFlightHours28d}h</span>
                                    <span>{Math.round(fhRatio * 100)}%</span>
                                  </div>
                                  <div className="progress-track">
                                    <div
                                      className={`progress-fill ${progressTone(fhRatio)}`}
                                      style={{ width: `${Math.min(100, Math.round(fhRatio * 100))}%` }}
                                    />
                                  </div>
                                </div>
                              </td>
                              <td>
                                <span className={`badge ${c.status === 'AVAILABLE' ? 'ok' : c.status === 'REST' ? 'danger' : 'warn'}`}>
                                  {c.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Crew Per Diems Summary</h2>
                    {perDiems && (
                      <span className="badge info">Total Allowance: €{perDiems.totalEur.toLocaleString()}</span>
                    )}
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Crew</th>
                          <th>Rank</th>
                          <th>Base</th>
                          <th>Duty Days</th>
                          <th>Daily Rate</th>
                          <th>Total Allowance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(perDiems?.perDiems ?? []).map((p) => (
                          <tr key={p.crewId}>
                            <td><strong>{p.name}</strong> ({p.code})</td>
                            <td>{p.rank}</td>
                            <td>{p.baseIcao}</td>
                            <td>{p.dutyDays}</td>
                            <td>€{p.dailyRateEur}</td>
                            <td><strong>€{p.totalAllowanceEur.toLocaleString()}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {tab === 'FLEET' && (
              <>
                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Fleet MTOW Tiers & Leon PRO Licensing</h2>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Tail</th>
                          <th>Model</th>
                          <th>MTOW (lbs)</th>
                          <th>Tier</th>
                          <th>Monthly Fee</th>
                          <th>Active MEL</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.fleet.map((a) => (
                          <tr key={a.id}>
                            <td><strong>{a.registration}</strong></td>
                            <td>{a.model}</td>
                            <td>{a.mtowLbs.toLocaleString()}</td>
                            <td>{a.tier}</td>
                            <td>€{a.monthlyLicenseEur}</td>
                            <td>{a.activeMelCount}</td>
                            <td>
                              <span className={`badge ${a.status === 'ACTIVE' ? 'ok' : 'warn'}`}>{a.status}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Interactive MEL / HIL Tracker (Click Status to Toggle)</h2>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Tail</th>
                          <th>ATA</th>
                          <th>Cat</th>
                          <th>Description</th>
                          <th>Due (UTC)</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.melItems.map((m) => (
                          <tr key={m.id}>
                            <td><strong>{m.registration}</strong></td>
                            <td>{m.ataChapter}</td>
                            <td>Cat {m.category}</td>
                            <td>{m.description}</td>
                            <td>{formatUtcDate(m.dueDateUtc)}</td>
                            <td>
                              <button
                                type="button"
                                className={`badge badge-btn ${melBadgeTone(m.status)}`}
                                title="Click to toggle OPEN → DEFERRED → CLEARED"
                                onClick={() => toggleMelStatus(m)}
                              >
                                {m.status}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Charter Quotes (Avinode Sync)</h2>
                  </div>
                  <form
                    onSubmit={handleCreateQuote}
                    style={{
                      display: 'flex',
                      gap: 8,
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      marginBottom: 12,
                    }}
                  >
                    <input
                      type="text"
                      aria-label="Client name"
                      placeholder="Client name"
                      value={quoteClientName}
                      onChange={(e) => setQuoteClientName(e.target.value)}
                      style={{ flex: '1 1 150px' }}
                    />
                    <select
                      aria-label="Quote aircraft"
                      value={quoteAircraftId || data.fleet[0]?.id || ''}
                      onChange={(e) => setQuoteAircraftId(e.target.value)}
                    >
                      {data.fleet.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.registration} ({a.model})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      aria-label="Route"
                      placeholder="Route (e.g. LOWW-LFMN)"
                      value={quoteRoute}
                      onChange={(e) => setQuoteRoute(e.target.value)}
                      style={{ flex: '1 1 140px' }}
                    />
                    <input
                      type="date"
                      aria-label="Departure date (UTC)"
                      value={quoteDepartureDate}
                      onChange={(e) => setQuoteDepartureDate(e.target.value)}
                    />
                    <input
                      type="number"
                      aria-label="Price EUR"
                      placeholder="Price (EUR)"
                      min={1}
                      step="1"
                      value={quotePriceEur}
                      onChange={(e) => setQuotePriceEur(e.target.value)}
                      style={{ width: 120 }}
                    />
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={quoteAvinodeSynced}
                        onChange={(e) => setQuoteAvinodeSynced(e.target.checked)}
                      />
                      Avinode Synced
                    </label>
                    <button type="submit">Create Quote</button>
                  </form>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Ref</th>
                          <th>Client</th>
                          <th>Route</th>
                          <th>Price</th>
                          <th>Avinode</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.quotes.map((q) => (
                          <tr key={q.id}>
                            <td><strong>{q.reference}</strong></td>
                            <td>{q.clientName}</td>
                            <td>{q.route}</td>
                            <td>€{q.priceEur.toLocaleString()}</td>
                            <td>{q.avinodeSynced ? 'Synced' : 'Local'}</td>
                            <td><span className="badge info">{q.status}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Owner Board Summary</h2>
                    {ownerBoard && (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <span className="badge ok">
                          Charter Rev: €{ownerBoard.totalCharterRevenueEur.toLocaleString()}
                        </span>
                        <span className="badge warn">
                          License Cost: €{ownerBoard.totalMonthlyLicenseEur.toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Tail</th>
                          <th>Model</th>
                          <th>Flights</th>
                          <th>Utilization</th>
                          <th>Charter Revenue</th>
                          <th>License Fee</th>
                          <th>Net Owner Contribution</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(ownerBoard?.aircraft ?? []).map((ob) => (
                          <tr key={ob.aircraftId}>
                            <td><strong>{ob.registration}</strong></td>
                            <td>{ob.model}</td>
                            <td>{ob.flightCount}</td>
                            <td>{ob.utilizationHours}h</td>
                            <td>€{ob.charterRevenueEur.toLocaleString()}</td>
                            <td>€{ob.monthlyLicenseEur.toLocaleString()}</td>
                            <td>
                              <span className={`badge ${ob.netOwnerContributionEur >= 0 ? 'ok' : 'danger'}`}>
                                €{ob.netOwnerContributionEur.toLocaleString()}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {tab === 'BACKBONE' && (
              <>
                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Deterministic GraphQL API Explorer</h2>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="secondary sm"
                        onClick={() => {
                          setGqlQuery(GQL_PRESETS.FLEET);
                          void runGraphql(GQL_PRESETS.FLEET);
                        }}
                      >
                        Preset: Fleet
                      </button>
                      <button
                        className="secondary sm"
                        onClick={() => {
                          setGqlQuery(GQL_PRESETS.FLIGHTS);
                          void runGraphql(GQL_PRESETS.FLIGHTS);
                        }}
                      >
                        Preset: Flights
                      </button>
                      <button
                        className="secondary sm"
                        onClick={() => {
                          setGqlQuery(GQL_PRESETS.CREW);
                          void runGraphql(GQL_PRESETS.CREW);
                        }}
                      >
                        Preset: Crew
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    style={{ width: '100%' }}
                    value={gqlQuery}
                    onChange={(e) => setGqlQuery(e.target.value)}
                  />
                  <div style={{ marginTop: 8 }}>
                    <button className="primary" onClick={() => runGraphql()}>
                      Run GraphQL Query
                    </button>
                  </div>
                  {gqlOutput && <pre className="output">{gqlOutput}</pre>}
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">SSIM / ASM Schedule Ingestor & External IROPS Solver</h2>
                  </div>
                  <input
                    style={{ width: '100%', marginBottom: 8 }}
                    value={ssimInput}
                    onChange={(e) => setSsimInput(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="primary" onClick={ingestSsim}>
                      Ingest ASM/SSIM Line
                    </button>
                    <button className="secondary" onClick={runIropsSolver}>
                      Run External IROPS Solver
                    </button>
                  </div>
                  {solverOutput && <pre className="output">{solverOutput}</pre>}
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Webhooks & Report Wizard</h2>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <select
                        value={reportType}
                        onChange={(e) => setReportType(e.target.value as ReportWizardType)}
                      >
                        <option value="ops">Report: OPS</option>
                        <option value="crew">Report: Crew</option>
                        <option value="fleet">Report: Fleet</option>
                        <option value="sales">Report: Sales</option>
                      </select>
                      <button className="primary sm" onClick={() => runReportWizard(reportType)}>
                        Generate Report Wizard
                      </button>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>Target URL</th>
                          <th>Events</th>
                          <th>Last Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.webhooks.map((w) => (
                          <tr key={w.id}>
                            <td><strong>{w.name}</strong></td>
                            <td style={{ fontSize: 12, color: 'var(--muted)' }}>{w.targetUrl}</td>
                            <td>{w.events.join(', ')}</td>
                            <td>
                              {w.lastDeliveryStatus ? (
                                <span className="badge ok">HTTP {w.lastDeliveryStatus}</span>
                              ) : (
                                <span className="badge muted">Never</span>
                              )}
                            </td>
                            <td>
                              <button
                                className="secondary sm"
                                onClick={() => testWebhookDelivery(w.id, w.name)}
                              >
                                Test Delivery
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {reportOutput && <pre className="output">{reportOutput}</pre>}
                </div>
              </>
            )}

            {tab === 'MCP' && (
              <>
                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">MCP Tool Registry ({mcpTools.length} Tools)</h2>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Tool Name</th>
                          <th>Action</th>
                          <th>Allowed Roles</th>
                          <th>Description</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mcpTools.map((t) => (
                          <tr key={t.name}>
                            <td><strong>{t.name}</strong></td>
                            <td>
                              <span className={`badge ${t.action === 'WRITE' ? 'warn' : 'info'}`}>
                                {t.action}
                              </span>
                            </td>
                            <td style={{ fontSize: 12 }}>{t.allowedRoles.join(', ')}</td>
                            <td style={{ fontSize: 12, color: 'var(--muted)' }}>{t.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">MCP Governance Tester (RBAC + Sandbox Isolation + Idempotency)</h2>
                    <div className="segmented">
                      <button
                        className={mcpMode === 'SANDBOX' ? 'active' : ''}
                        onClick={() => setMcpMode('SANDBOX')}
                      >
                        SANDBOX
                      </button>
                      <button
                        className={mcpMode === 'PRODUCTION' ? 'active' : ''}
                        onClick={() => setMcpMode('PRODUCTION')}
                      >
                        PRODUCTION
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                    <select
                      value={selectedMcpTool}
                      onChange={(e) => setSelectedMcpTool(e.target.value)}
                    >
                      {mcpTools.map((t) => (
                        <option key={t.name} value={t.name}>
                          {t.name} ({t.action})
                        </option>
                      ))}
                    </select>
                    <button className="primary" onClick={testMcpTool}>
                      Invoke {selectedMcpTool} as {role} ({mcpMode})
                    </button>
                  </div>
                  {mcpResult && <pre className="output">{mcpResult}</pre>}

                  <h3 style={{ fontSize: 14, marginTop: 16 }}>Live MCP Audit Trail</h3>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Tool</th>
                          <th>Role</th>
                          <th>Mode</th>
                          <th>Allowed</th>
                          <th>Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.mcpAuditLog.map((a) => (
                          <tr key={a.id}>
                            <td>{a.toolName}</td>
                            <td>{a.role}</td>
                            <td>{a.mode}</td>
                            <td>
                              <span className={`badge ${a.allowed ? 'ok' : 'danger'}`}>
                                {a.allowed ? 'ALLOW' : 'DENY'}
                              </span>
                            </td>
                            <td>{a.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {tab === 'SCHEDULER' && <MonthlyCrewScheduler />}
            {tab === 'FOMS' && <FomsDepartments onOpenRostering={() => setTab('SCHEDULER')} />}
          </>
        )}
      </main>

      {wingmanOpen && (
        <aside className="wingman-popup">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong>✈ Wingman AI</strong>
              <span className="badge ok">Non-Training</span>
            </div>
            <button
              className="secondary"
              style={{ padding: '2px 8px', fontSize: 12 }}
              title="Close Wingman AI"
              onClick={() => setWingmanOpen(false)}
            >
              ✕
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
            <small style={{ color: 'var(--muted)' }}>Role Scope:</small>
            <span className="badge info">{role}</span>
          </div>

          <div className="progress-block" style={{ marginTop: 10 }}>
            <div className="progress-label">
              <span style={{ color: 'var(--muted)' }}>3M Token Pool</span>
              <span>
                {data ? `${data.wingmanPool.usedTokens.toLocaleString()} / 3,000,000 (${poolPct}%)` : '—'}
              </span>
            </div>
            <div className="progress-track">
              <div className={`progress-fill ${progressTone(poolRatio)}`} style={{ width: `${poolPct}%` }} />
            </div>
          </div>

          <div className="chip-row">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp.label}
                type="button"
                className="chip"
                onClick={() => void sendWingmanPrompt(qp.prompt)}
              >
                {qp.label}
              </button>
            ))}
          </div>

          <div className="chat-log">
            {chatLog.map((m, i) => (
              <div key={i} className={`msg ${m.who}`}>
                {m.text}
              </div>
            ))}
          </div>
          <form onSubmit={handleWingmanSubmit} style={{ display: 'flex', gap: 6 }}>
            <input
              style={{ flex: 1 }}
              placeholder="Ask about delays, MEL, FTL, MTOW..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button className="primary" type="submit">
              Send
            </button>
          </form>
        </aside>
      )}

      <button
        className="wingman-fab"
        title={wingmanOpen ? 'Close Wingman AI' : 'Open Wingman AI'}
        onClick={() => setWingmanOpen((v) => !v)}
      >
        {wingmanOpen ? '✕' : '✈'}
      </button>
    </div>
  );
}
