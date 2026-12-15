import React, { useEffect, useState } from 'react';
import type {
  Aircraft,
  CharterQuote,
  CrewMember,
  FlightLeg,
  McpAuditEntry,
  MelItem,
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

type Tab = 'OPS' | 'CREW' | 'FLEET' | 'BACKBONE' | 'MCP';

export function App() {
  const [tab, setTab] = useState<Tab>('OPS');
  const [role, setRole] = useState<UserRole>('OPS_DISPATCH');
  const [data, setData] = useState<OverviewData | null>(null);
  const [gqlQuery, setGqlQuery] = useState('{ flights { flightNumber registration departureIcao arrivalIcao status } }');
  const [gqlOutput, setGqlOutput] = useState('');
  const [ssimInput, setSsimInput] = useState('ASM FYC410 ac-2 LOWW EGLL 2026-12-16T08:00:00Z 2026-12-16T10:30:00Z');
  const [mcpMode, setMcpMode] = useState<'SANDBOX' | 'PRODUCTION'>('SANDBOX');
  const [mcpResult, setMcpResult] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatLog, setChatLog] = useState<Array<{ who: 'user' | 'ai'; text: string }>>([
    { who: 'ai', text: 'Wingman AI online (Zero-Training Policy). Ask about delays/MEL, crew FTL, or fleet MTOW licensing.' },
  ]);

  const loadOverview = async () => {
    const res = await fetch('/api/overview');
    if (res.ok) setData(await res.json());
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const sendWingman = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const prompt = chatInput.trim();
    setChatLog((prev) => [...prev, { who: 'user', text: prompt }]);
    setChatInput('');
    const res = await fetch('/api/wingman/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, role }),
    });
    const json = await res.json();
    setChatLog((prev) => [...prev, { who: 'ai', text: `${json.reply} (${json.tokensUsed} tokens)` }]);
    void loadOverview();
  };

  const runGraphql = async () => {
    const res = await fetch('/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: gqlQuery }),
    });
    setGqlOutput(JSON.stringify(await res.json(), null, 2));
  };

  const ingestSsim = async () => {
    await fetch('/api/pipelines/ssim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: ssimInput }),
    });
    void loadOverview();
  };

  const testMcpWrite = async () => {
    const res = await fetch('/api/mcp/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolName: 'leon_upsert_flight_leg',
        actor: 'external-agent@fyc.aero',
        role,
        mode: mcpMode,
        args: {
          flightNumber: 'FYC888',
          aircraftId: 'ac-2',
          departureIcao: 'LOWW',
          arrivalIcao: 'LFMN',
          stdUtc: '2026-12-17T09:00:00Z',
          staUtc: '2026-12-17T11:00:00Z',
          idempotencyKey: mcpMode === 'PRODUCTION' ? `mcp-${Date.now()}` : undefined,
        },
      }),
    });
    setMcpResult(JSON.stringify(await res.json(), null, 2));
    void loadOverview();
  };

  return (
    <div className="layout">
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

        <nav className="tabs">
          <button className={`tab ${tab === 'OPS' ? 'active' : ''}`} onClick={() => setTab('OPS')}>1. OPS & Dispatch</button>
          <button className={`tab ${tab === 'CREW' ? 'active' : ''}`} onClick={() => setTab('CREW')}>1. Crew & FTL</button>
          <button className={`tab ${tab === 'FLEET' ? 'active' : ''}`} onClick={() => setTab('FLEET')}>1. Fleet, MEL & Sales</button>
          <button className={`tab ${tab === 'BACKBONE' ? 'active' : ''}`} onClick={() => setTab('BACKBONE')}>2. GraphQL & Pipelines</button>
          <button className={`tab ${tab === 'MCP' ? 'active' : ''}`} onClick={() => setTab('MCP')}>3. MCP Governance</button>
        </nav>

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
                <div style={{ fontSize: 24, fontWeight: 700 }}>€{data.warehouseSnapshot.monthlyFleetLicenseEur.toLocaleString()}</div>
              </div>
              <div className="card">
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>Open / Deferred MEL</div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>{data.melItems.length}</div>
              </div>
              <div className="card">
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>Wingman Pool Used</div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>
                  {Math.round((data.wingmanPool.usedTokens / data.wingmanPool.monthlyLimitTokens) * 100)}%
                </div>
              </div>
            </div>

            {tab === 'OPS' && (
              <div className="card">
                <h2 style={{ marginTop: 0, fontSize: 16 }}>Flight Watch & OPS Checklists</h2>
                <table>
                  <thead>
                    <tr>
                      <th>Flight</th>
                      <th>Tail</th>
                      <th>Route</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th>Checklists</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.flights.map((f) => (
                      <tr key={f.id}>
                        <td><strong>{f.flightNumber}</strong></td>
                        <td>{f.registration}</td>
                        <td>{f.departureIcao} → {f.arrivalIcao}</td>
                        <td>{f.flightType}</td>
                        <td>
                          <span className={`badge ${f.status === 'DELAYED' ? 'danger' : f.status === 'EN_ROUTE' ? 'info' : 'ok'}`}>
                            {f.status}
                          </span>
                        </td>
                        <td>{f.checklists.map((c) => `${c.label} (${c.status})`).join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'CREW' && (
              <div className="card">
                <h2 style={{ marginTop: 0, fontSize: 16 }}>Crew & Regulatory FTL / FDP Compliance</h2>
                <table>
                  <thead>
                    <tr>
                      <th>Crew</th>
                      <th>Ratings</th>
                      <th>FDP (24h)</th>
                      <th>Flight Hours (28d)</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.crew.map((c) => (
                      <tr key={c.id}>
                        <td><strong>{c.name}</strong> ({c.code})</td>
                        <td>{c.aircraftRatings.join(', ')}</td>
                        <td>{c.fdpHoursLast24h}h / {c.maxFdpHours}h</td>
                        <td>{c.flightHoursLast28d}h / {c.maxFlightHours28d}h</td>
                        <td>
                          <span className={`badge ${c.status === 'AVAILABLE' ? 'ok' : 'warn'}`}>{c.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'FLEET' && (
              <>
                <div className="card">
                  <h2 style={{ marginTop: 0, fontSize: 16 }}>Fleet MTOW Tiers & Leon PRO Licensing</h2>
                  <table>
                    <thead>
                      <tr>
                        <th>Tail</th>
                        <th>Model</th>
                        <th>MTOW (lbs)</th>
                        <th>Tier</th>
                        <th>Monthly Fee</th>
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
                          <td><span className={`badge ${a.status === 'ACTIVE' ? 'ok' : 'warn'}`}>{a.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="card">
                  <h2 style={{ marginTop: 0, fontSize: 16 }}>Charter Quotes (Avinode Sync)</h2>
                  <table>
                    <thead>
                      <tr><th>Ref</th><th>Client</th><th>Route</th><th>Price</th><th>Avinode</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                      {data.quotes.map((q) => (
                        <tr key={q.id}>
                          <td>{q.reference}</td>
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
              </>
            )}

            {tab === 'BACKBONE' && (
              <>
                <div className="card">
                  <h2 style={{ marginTop: 0, fontSize: 16 }}>Deterministic GraphQL API Explorer</h2>
                  <textarea rows={3} style={{ width: '100%' }} value={gqlQuery} onChange={(e) => setGqlQuery(e.target.value)} />
                  <div style={{ marginTop: 8 }}>
                    <button className="primary" onClick={runGraphql}>Run GraphQL Query</button>
                  </div>
                  {gqlOutput && <pre style={{ fontSize: 12, overflowX: 'auto' }}>{gqlOutput}</pre>}
                </div>
                <div className="card">
                  <h2 style={{ marginTop: 0, fontSize: 16 }}>SSIM / ASM Schedule Ingestion</h2>
                  <input style={{ width: '100%', marginBottom: 8 }} value={ssimInput} onChange={(e) => setSsimInput(e.target.value)} />
                  <button className="primary" onClick={ingestSsim}>Ingest ASM/SSIM Line</button>
                </div>
              </>
            )}

            {tab === 'MCP' && (
              <div className="card">
                <h2 style={{ marginTop: 0, fontSize: 16 }}>MCP Server Governance (RBAC + Sandbox Isolation + Idempotency)</h2>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
                  <select value={mcpMode} onChange={(e) => setMcpMode(e.target.value as 'SANDBOX' | 'PRODUCTION')}>
                    <option value="SANDBOX">SANDBOX (Dry-Run Validation)</option>
                    <option value="PRODUCTION">PRODUCTION (Requires Idempotency Key)</option>
                  </select>
                  <button className="primary" onClick={testMcpWrite}>Test MCP Flight Upsert as {role}</button>
                </div>
                {mcpResult && <pre style={{ fontSize: 12, overflowX: 'auto' }}>{mcpResult}</pre>}
                <h3 style={{ fontSize: 14 }}>MCP Audit Trail</h3>
                <table>
                  <thead>
                    <tr><th>Tool</th><th>Role</th><th>Mode</th><th>Allowed</th><th>Reason</th></tr>
                  </thead>
                  <tbody>
                    {data.mcpAuditLog.map((a) => (
                      <tr key={a.id}>
                        <td>{a.toolName}</td>
                        <td>{a.role}</td>
                        <td>{a.mode}</td>
                        <td><span className={`badge ${a.allowed ? 'ok' : 'danger'}`}>{a.allowed ? 'ALLOW' : 'DENY'}</span></td>
                        <td>{a.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </main>

      <aside className="wingman">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>Wingman AI</strong>
          <span className="badge ok">Non-Training</span>
        </div>
        <small style={{ color: 'var(--muted)', marginTop: 4 }}>
          Scoped to {role} · 3M monthly operator token pool
        </small>
        <div className="chat-log">
          {chatLog.map((m, i) => (
            <div key={i} className={`msg ${m.who}`}>{m.text}</div>
          ))}
        </div>
        <form onSubmit={sendWingman} style={{ display: 'flex', gap: 6 }}>
          <input
            style={{ flex: 1 }}
            placeholder="Ask about delays, MEL, FTL, MTOW..."
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
          />
          <button className="primary" type="submit">Send</button>
        </form>
      </aside>
    </div>
  );
}
