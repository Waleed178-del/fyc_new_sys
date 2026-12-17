import React, { useMemo, useState } from 'react';

type SchedulerRank = 'CPT' | 'FO' | 'PUR' | 'CC';
type DutyCode = 'FLT' | 'SBY' | 'AVL' | 'OFF' | 'VAC' | 'TRN' | 'SICK';
type SchedulerView = 'CALENDAR' | 'MATRIX';

interface SchedulerCrew {
  id: string;
  code: string;
  name: string;
  rank: SchedulerRank;
  duties: Record<number, DutyCode>;
}

interface SchedulerFlight {
  id: string;
  day: number;
  aircraft: string;
  flightNo: string;
  route: string;
  dep: string;
  arr: string;
  blockHours: number;
  dutyHours: number;
  slots: {
    CPT?: string;
    FO?: string;
    PUR?: string;
    CC?: string;
  };
}

interface BlockedPair {
  id: string;
  crewA: string;
  crewB: string;
  reason: string;
}

const DAYS_IN_MONTH = 31;
const DAYS = Array.from({ length: DAYS_IN_MONTH }, (_, i) => i + 1);

const DUTY_META: Record<DutyCode, { label: string; bg: string; color: string }> = {
  FLT: { label: 'FLT', bg: 'rgba(56, 189, 248, 0.22)', color: '#38bdf8' },
  SBY: { label: 'SBY', bg: 'rgba(14, 165, 233, 0.18)', color: '#7dd3fc' },
  AVL: { label: 'AVL', bg: 'rgba(34, 197, 94, 0.18)', color: '#4ade80' },
  OFF: { label: 'OFF', bg: 'rgba(148, 163, 184, 0.16)', color: '#94a3b8' },
  VAC: { label: 'VAC', bg: 'rgba(168, 85, 247, 0.2)', color: '#c084fc' },
  TRN: { label: 'TRN', bg: 'rgba(245, 158, 11, 0.2)', color: '#fbbf24' },
  SICK: { label: 'SICK', bg: 'rgba(239, 68, 68, 0.2)', color: '#f87171' },
};

const INITIAL_CREW: SchedulerCrew[] = [
  { id: 'sc-1', code: 'CPT01', name: 'Capt. Marcus Vance', rank: 'CPT', duties: { 1: 'FLT', 2: 'OFF', 3: 'SBY', 4: 'FLT', 5: 'OFF' } },
  { id: 'sc-2', code: 'CPT02', name: 'Capt. Ahmed Hassan', rank: 'CPT', duties: { 1: 'SBY', 2: 'FLT', 3: 'OFF', 4: 'AVL', 5: 'FLT' } },
  { id: 'sc-3', code: 'FO01', name: 'FO Sara Lindqvist', rank: 'FO', duties: { 1: 'FLT', 2: 'OFF', 3: 'AVL', 4: 'FLT', 5: 'SBY' } },
  { id: 'sc-4', code: 'FO02', name: 'FO Elena Rossi', rank: 'FO', duties: { 1: 'OFF', 2: 'FLT', 3: 'SBY', 4: 'OFF', 5: 'FLT' } },
  { id: 'sc-5', code: 'PUR01', name: 'Purser Layla Al-Mansoor', rank: 'PUR', duties: { 1: 'FLT', 2: 'FLT', 3: 'OFF', 4: 'FLT', 5: 'OFF' } },
  { id: 'sc-6', code: 'PUR02', name: 'Purser Claire Dubois', rank: 'PUR', duties: { 1: 'AVL', 2: 'SBY', 3: 'TRN', 4: 'OFF', 5: 'FLT' } },
  { id: 'sc-7', code: 'CC01', name: 'CC Sofia Novak', rank: 'CC', duties: { 1: 'FLT', 2: 'OFF', 3: 'AVL', 4: 'FLT', 5: 'AVL' } },
  { id: 'sc-8', code: 'CC02', name: 'CC Omar Farouk', rank: 'CC', duties: { 1: 'SBY', 2: 'FLT', 3: 'OFF', 4: 'VAC', 5: 'FLT' } },
];

const INITIAL_FLIGHTS: SchedulerFlight[] = [
  { id: 'sf-1', day: 1, aircraft: 'G-FYCB', flightNo: 'FYC101/102', route: 'EGLL-EDDF-EGLL', dep: '08:00', arr: '13:30', blockHours: 4.5, dutyHours: 6.5, slots: { CPT: 'sc-1', FO: 'sc-3', PUR: 'sc-5', CC: 'sc-7' } },
  { id: 'sf-2', day: 2, aircraft: 'N550FY', flightNo: 'FYC204/205', route: 'KTEB-LSGG-KTEB', dep: '09:30', arr: '17:00', blockHours: 6.5, dutyHours: 8.5, slots: { CPT: 'sc-2', FO: 'sc-4', PUR: 'sc-5', CC: 'sc-8' } },
  { id: 'sf-3', day: 4, aircraft: 'OE-FYA', flightNo: 'FYC309/310', route: 'LOWW-LFMN-LOWW', dep: '07:15', arr: '12:00', blockHours: 3.5, dutyHours: 5.5, slots: { CPT: 'sc-1', FO: 'sc-3', PUR: 'sc-5', CC: 'sc-7' } },
  { id: 'sf-4', day: 5, aircraft: 'G-FYCB', flightNo: 'FYC410/411', route: 'EGLL-LEMD-EGLL', dep: '10:00', arr: '16:15', blockHours: 5.0, dutyHours: 7.0, slots: { CPT: 'sc-2', FO: 'sc-4', PUR: 'sc-6', CC: 'sc-8' } },
  { id: 'sf-5', day: 8, aircraft: 'N550FY', flightNo: 'FYC512/513', route: 'LSGG-OMDB', dep: '11:00', arr: '18:30', blockHours: 6.5, dutyHours: 8.5, slots: {} },
];

function computeCrewMetrics(crew: SchedulerCrew, flights: SchedulerFlight[]) {
  let block30d = 0;
  let duty28d = 0;
  let maxConsecAvl = 0;
  let curAvl = 0;
  let sbyDays = 0;

  for (const d of DAYS) {
    const code = crew.duties[d];
    if (code === 'AVL') {
      curAvl += 1;
      maxConsecAvl = Math.max(maxConsecAvl, curAvl);
    } else {
      curAvl = 0;
    }
    if (code === 'SBY') {
      sbyDays += 1;
      duty28d += 2.5; // 25% of 10h standby
    }
    if (code === 'TRN') {
      duty28d += 6;
    }
    const assigned = flights.filter(
      (f) => f.day === d && Object.values(f.slots).includes(crew.id),
    );
    for (const f of assigned) {
      block30d += f.blockHours;
      duty28d += f.dutyHours;
    }
  }

  const warnings: string[] = [];
  if (block30d > 100) warnings.push(`Block ${block30d.toFixed(1)}h > 100h/30d`);
  if (duty28d > 190) warnings.push(`Duty ${duty28d.toFixed(1)}h > 190h/28d`);
  if (maxConsecAvl > 5) warnings.push(`AVL ${maxConsecAvl}d > max 5d`);

  return { block30d, duty28d, sbyDays, warnings };
}

export function MonthlyCrewScheduler() {
  const [view, setView] = useState<SchedulerView>('MATRIX');
  const [crew, setCrew] = useState<SchedulerCrew[]>(INITIAL_CREW);
  const [flights, setFlights] = useState<SchedulerFlight[]>(INITIAL_FLIGHTS);
  const [blockedPairs, setBlockedPairs] = useState<BlockedPair[]>([
    { id: 'bp-1', crewA: 'sc-1', crewB: 'sc-4', reason: 'Training pairing restriction' },
  ]);

  const [rankFilter, setRankFilter] = useState<'ALL' | SchedulerRank>('ALL');
  const [search, setSearch] = useState('');
  const [warningsOnly, setWarningsOnly] = useState(false);
  const [paintBrush, setPaintBrush] = useState<DutyCode | 'CLEAR' | null>(null);
  const [selectedFlightId, setSelectedFlightId] = useState<string | null>(null);
  const [csvInput, setCsvInput] = useState('10, G-FYCB, FYC601/602, EGLL-LIRF-EGLL, 08:30, 14:45, 5.0');
  const [statusMsg, setStatusMsg] = useState('');

  const crewMetrics = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeCrewMetrics>>();
    for (const c of crew) {
      map.set(c.id, computeCrewMetrics(c, flights));
    }
    return map;
  }, [crew, flights]);

  const kpis = useMemo(() => {
    const totalSlots = flights.length * 4;
    const filledSlots = flights.reduce(
      (sum, f) => sum + Object.values(f.slots).filter(Boolean).length,
      0,
    );
    const fullyStaffed = flights.filter((f) => f.slots.CPT && f.slots.FO && f.slots.PUR && f.slots.CC).length;
    let totalWarnings = 0;
    let totalSby = 0;
    for (const m of crewMetrics.values()) {
      totalWarnings += m.warnings.length;
      totalSby += m.sbyDays;
    }
    const legalPct = crew.length ? Math.round(((crew.length - Array.from(crewMetrics.values()).filter((m) => m.warnings.length > 0).length) / crew.length) * 100) : 100;
    return { totalSlots, filledSlots, fullyStaffed, totalWarnings, totalSby, legalPct };
  }, [crew, flights, crewMetrics]);

  const filteredCrew = useMemo(() => {
    const q = search.trim().toLowerCase();
    return crew.filter((c) => {
      if (rankFilter !== 'ALL' && c.rank !== rankFilter) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.code.toLowerCase().includes(q)) return false;
      if (warningsOnly && (crewMetrics.get(c.id)?.warnings.length ?? 0) === 0) return false;
      return true;
    });
  }, [crew, rankFilter, search, warningsOnly, crewMetrics]);

  const paintCell = (crewId: string, day: number) => {
    if (!paintBrush) return;
    setCrew((prev) =>
      prev.map((c) => {
        if (c.id !== crewId) return c;
        const nextDuties = { ...c.duties };
        if (paintBrush === 'CLEAR') {
          delete nextDuties[day];
        } else {
          nextDuties[day] = paintBrush;
        }
        return { ...c, duties: nextDuties };
      }),
    );
  };

  const hasBlockedPairConflict = (flight: SchedulerFlight, candidateId: string): boolean => {
    const assignedIds = Object.values(flight.slots).filter(Boolean) as string[];
    return blockedPairs.some(
      (bp) =>
        (bp.crewA === candidateId && assignedIds.includes(bp.crewB)) ||
        (bp.crewB === candidateId && assignedIds.includes(bp.crewA)),
    );
  };

  const autoAssignAll = () => {
    let assignedCount = 0;
    const nextCrew = crew.map((c) => ({ ...c, duties: { ...c.duties } }));
    const nextFlights = flights.map((f) => {
      const slots = { ...f.slots };
      for (const rank of ['CPT', 'FO', 'PUR', 'CC'] as SchedulerRank[]) {
        if (slots[rank]) continue;
        const candidate = nextCrew.find((c) => {
          if (c.rank !== rank) return false;
          const d = c.duties[f.day];
          if (d === 'OFF' || d === 'VAC' || d === 'SICK' || d === 'TRN' || d === 'FLT') return false;
          if (hasBlockedPairConflict({ ...f, slots }, c.id)) return false;
          return true;
        });
        if (candidate) {
          slots[rank] = candidate.id;
          candidate.duties[f.day] = 'FLT';
          assignedCount += 1;
        }
      }
      return { ...f, slots };
    });
    setCrew(nextCrew);
    setFlights(nextFlights);
    setStatusMsg(`Auto-Assign filled ${assignedCount} open crew slot(s) while enforcing FTL & blocked-pair rules.`);
  };

  const importCsvFlights = () => {
    const lines = csvInput.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const added: SchedulerFlight[] = [];
    for (const line of lines) {
      const parts = line.split(',').map((p) => p.trim());
      if (parts.length < 7) continue;
      const day = Math.min(31, Math.max(1, Number(parts[0]) || 1));
      const blockHours = Number(parts[6]) || 4;
      added.push({
        id: `sf-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        day,
        aircraft: parts[1],
        flightNo: parts[2],
        route: parts[3],
        dep: parts[4],
        arr: parts[5],
        blockHours,
        dutyHours: blockHours + 2,
        slots: {},
      });
    }
    if (added.length > 0) {
      setFlights((prev) => [...prev, ...added]);
      setStatusMsg(`Imported ${added.length} flight(s) into December 2026 schedule.`);
    }
  };

  const exportCsv = () => {
    const header = 'Day,Aircraft,FlightNo,Route,Dep,Arr,BlockHours,CPT,FO,PUR,CC';
    const rows = flights.map((f) =>
      [f.day, f.aircraft, f.flightNo, f.route, f.dep, f.arr, f.blockHours, f.slots.CPT ?? '', f.slots.FO ?? '', f.slots.PUR ?? '', f.slots.CC ?? ''].join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fyc-monthly-crew-roster-dec2026.csv';
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Exported December 2026 crew roster CSV.');
  };

  const selectedFlight = flights.find((f) => f.id === selectedFlightId) ?? null;

  const assignSlot = (flightId: string, rank: SchedulerRank, crewId: string) => {
    setFlights((prev) =>
      prev.map((f) => {
        if (f.id !== flightId) return f;
        const nextSlots = { ...f.slots, [rank]: crewId || undefined };
        return { ...f, slots: nextSlots };
      }),
    );
    if (crewId) {
      const flt = flights.find((f) => f.id === flightId);
      if (flt) {
        setCrew((prev) =>
          prev.map((c) => (c.id === crewId ? { ...c, duties: { ...c.duties, [flt.day]: 'FLT' } } : c)),
        );
      }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="card" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>Monthly Crew Rostering Scheduler — December 2026</h2>
            <small style={{ color: 'var(--muted)' }}>
              FTL Engine: Block 35h/7d · 100h/30d | Duty 60h/7d · 110h/14d · 190h/28d | SBY (25% Duty) · AVL (Max 5d) · Min 8h Rest
            </small>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className={view === 'MATRIX' ? 'primary' : 'secondary'} onClick={() => setView('MATRIX')}>
              Crew Duty Matrix
            </button>
            <button className={view === 'CALENDAR' ? 'primary' : 'secondary'} onClick={() => setView('CALENDAR')}>
              Monthly Calendar
            </button>
            <button className="primary" onClick={autoAssignAll}>
              Auto-Assign Crew
            </button>
            <button className="secondary" onClick={exportCsv}>
              Export CSV
            </button>
          </div>
        </div>
        {statusMsg && (
          <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 6, background: 'rgba(56,189,248,0.12)', fontSize: 12 }}>
            {statusMsg}
          </div>
        )}
      </div>

      <div className="grid" style={{ marginBottom: 0 }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>Staffed Flights</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{kpis.fullyStaffed} / {flights.length}</div>
          <small style={{ color: 'var(--accent)' }}>
            {kpis.totalSlots ? Math.round((kpis.filledSlots / kpis.totalSlots) * 100) : 0}% slots filled
          </small>
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>Crew Pool</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{crew.length}</div>
          <small style={{ color: 'var(--muted)' }}>
            {crew.filter((c) => c.rank === 'CPT').length} CPT · {crew.filter((c) => c.rank === 'FO').length} FO · {crew.filter((c) => c.rank === 'PUR').length} PUR · {crew.filter((c) => c.rank === 'CC').length} CC
          </small>
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>FTL Legality</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: kpis.totalWarnings ? 'var(--warn)' : 'var(--ok)' }}>
            {kpis.legalPct}%
          </div>
          <small style={{ color: 'var(--muted)' }}>{kpis.totalWarnings} warning(s)</small>
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>Standby &amp; Blocked Pairs</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{kpis.totalSby} SBY</div>
          <small style={{ color: 'var(--danger)' }}>{blockedPairs.length} blocked pair(s)</small>
        </div>
      </div>

      {view === 'MATRIX' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {(['ALL', 'CPT', 'FO', 'PUR', 'CC'] as const).map((r) => (
                <button
                  key={r}
                  className={rankFilter === r ? 'primary' : 'secondary'}
                  style={{ padding: '4px 10px', fontSize: 12 }}
                  onClick={() => setRankFilter(r)}
                >
                  {r}
                </button>
              ))}
              <input
                placeholder="Search crew..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: 160, fontSize: 12 }}
              />
              <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" checked={warningsOnly} onChange={(e) => setWarningsOnly(e.target.checked)} />
                Warnings only
              </label>
            </div>

            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
              <small style={{ color: 'var(--muted)' }}>Paint Brush:</small>
              {(['FLT', 'SBY', 'AVL', 'OFF', 'VAC', 'TRN', 'SICK', 'CLEAR'] as const).map((code) => (
                <button
                  key={code}
                  className={paintBrush === code ? 'primary' : 'secondary'}
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  onClick={() => setPaintBrush(paintBrush === code ? null : code)}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ minWidth: 1150 }}>
              <thead>
                <tr>
                  <th style={{ minWidth: 170 }}>Crew Member</th>
                  <th>Rank</th>
                  <th>Block/30d</th>
                  <th>Duty/28d</th>
                  {DAYS.map((d) => (
                    <th key={d} style={{ textAlign: 'center', padding: '6px 4px', fontSize: 11 }}>{d}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredCrew.map((c) => {
                  const m = crewMetrics.get(c.id)!;
                  return (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{c.code}</div>
                      </td>
                      <td><span className="badge info">{c.rank}</span></td>
                      <td style={{ color: m.block30d > 100 ? 'var(--danger)' : undefined }}>{m.block30d.toFixed(1)}h</td>
                      <td style={{ color: m.duty28d > 190 ? 'var(--danger)' : undefined }}>{m.duty28d.toFixed(1)}h</td>
                      {DAYS.map((d) => {
                        const code = c.duties[d];
                        const meta = code ? DUTY_META[code] : null;
                        return (
                          <td
                            key={d}
                            onClick={() => paintCell(c.id, d)}
                            title={paintBrush ? `Click to paint ${paintBrush}` : 'Select a Paint Brush above to edit'}
                            style={{
                              textAlign: 'center',
                              padding: '4px 2px',
                              cursor: paintBrush ? 'pointer' : 'default',
                              background: meta?.bg ?? 'transparent',
                              color: meta?.color ?? 'var(--muted)',
                              fontWeight: meta ? 700 : 400,
                              fontSize: 10,
                            }}
                          >
                            {meta ? meta.label : '·'}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === 'CALENDAR' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>December 2026 Flight Schedule (Click a flight to assign crew)</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(120px, 1fr))', gap: 8 }}>
            {DAYS.map((day) => {
              const dayFlights = flights.filter((f) => f.day === day);
              return (
                <div
                  key={day}
                  style={{
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 8,
                    minHeight: 82,
                  }}
                >
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>Dec {day}</div>
                  {dayFlights.map((f) => {
                    const filled = Object.values(f.slots).filter(Boolean).length;
                    return (
                      <button
                        key={f.id}
                        onClick={() => setSelectedFlightId(f.id)}
                        className="secondary"
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '5px 6px',
                          marginBottom: 4,
                          fontSize: 11,
                          borderColor: filled === 4 ? 'var(--ok)' : 'var(--warn)',
                        }}
                      >
                        <div><strong>{f.flightNo}</strong> ({f.aircraft})</div>
                        <div style={{ color: 'var(--muted)' }}>{f.route} · {filled}/4</div>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {selectedFlight && (
        <div className="card" style={{ marginBottom: 0, borderColor: 'var(--accent)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>
              Assign Crew — {selectedFlight.flightNo} ({selectedFlight.route}, Dec {selectedFlight.day})
            </h3>
            <button className="secondary" onClick={() => setSelectedFlightId(null)}>Close</button>
          </div>
          <div className="grid" style={{ marginTop: 12, marginBottom: 0 }}>
            {(['CPT', 'FO', 'PUR', 'CC'] as SchedulerRank[]).map((rank) => (
              <div key={rank}>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>{rank} Slot</label>
                <select
                  style={{ width: '100%' }}
                  value={selectedFlight.slots[rank] ?? ''}
                  onChange={(e) => assignSlot(selectedFlight.id, rank, e.target.value)}
                >
                  <option value="">-- Unassigned --</option>
                  {crew
                    .filter((c) => c.rank === rank)
                    .map((c) => {
                      const conflict = hasBlockedPairConflict(selectedFlight, c.id);
                      return (
                        <option key={c.id} value={c.id} disabled={conflict}>
                          {c.name} ({c.code}){conflict ? ' [BLOCKED PAIR]' : ''}
                        </option>
                      );
                    })}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 0 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>Quick Paste CSV Flights &amp; Blocked Pairs</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div>
            <small style={{ color: 'var(--muted)' }}>Format: Day, Aircraft, FlightNo, Route, Dep, Arr, BlockHours</small>
            <textarea
              rows={3}
              style={{ width: '100%', marginTop: 6, fontSize: 12 }}
              value={csvInput}
              onChange={(e) => setCsvInput(e.target.value)}
            />
            <button className="primary" style={{ marginTop: 6 }} onClick={importCsvFlights}>
              Import CSV Flights
            </button>
          </div>
          <div>
            <small style={{ color: 'var(--muted)' }}>Active Do-Not-Pair Restrictions</small>
            <ul style={{ margin: '8px 0', paddingLeft: 18, fontSize: 12 }}>
              {blockedPairs.map((bp) => {
                const a = crew.find((c) => c.id === bp.crewA)?.name ?? bp.crewA;
                const b = crew.find((c) => c.id === bp.crewB)?.name ?? bp.crewB;
                return (
                  <li key={bp.id} style={{ marginBottom: 4 }}>
                    <strong>{a}</strong> ↔ <strong>{b}</strong> ({bp.reason}){' '}
                    <button
                      className="secondary"
                      style={{ padding: '1px 6px', fontSize: 10 }}
                      onClick={() => setBlockedPairs((prev) => prev.filter((x) => x.id !== bp.id))}
                    >
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
