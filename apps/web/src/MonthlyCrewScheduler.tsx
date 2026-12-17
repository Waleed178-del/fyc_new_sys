import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  DAYS,
  DEFAULT_BRUSHES,
  FLIGHT_SLOTS,
  FlightSlotKey,
  PaintBrush,
  SchedulerCrew,
  SchedulerFlight,
  SchedulerRank,
  SchedulerRole,
  SchedulerState,
  canEditFlights,
  canEditRank,
  canManageBrushes,
  estimateBlockMinutes,
  formatHM,
  generateDemoFlights,
} from './scheduler/types';
import {
  auditCrewFtl,
  exportReport,
  getFlightBlockedPairs,
  loadSchedulerState,
  randomizeMonthForRole,
  saveSchedulerState,
} from './scheduler/engine';

type ActiveModal =
  | null
  | { type: 'FLIGHT_CREW'; flightId: string }
  | { type: 'CELL'; crewId: string; day: number }
  | { type: 'MANAGE_FLIGHTS'; prefillDay?: number; editFlightId?: string }
  | { type: 'IMPORT' }
  | { type: 'MANAGE_CREW' }
  | { type: 'CREW_PROFILE'; crewId: string }
  | { type: 'BRUSHES' }
  | { type: 'REPORTS' }
  | { type: 'CLEAR_SCOPE' };

interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

const ROLE_DESCRIPTIONS: Record<SchedulerRole, string> = {
  MANAGER: 'Rostering Manager — Full access: all ranks, flights, brushes, block lists, and exclusive crew deletion.',
  FLIGHT_OFFICER: 'Flight Crew Officer — Edit Captains/FOs & flights; Cabin Crew is read-only.',
  CABIN_OFFICER: 'Cabin Crew Officer — Edit Pursers/Cabin Crew & brushes; Pilots and Flights are read-only.',
};

const WEEKDAYS_MON_SUN = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
// Dec 1, 2026 is Tuesday -> index 1 in MON..SUN
const DEC_2026_START_OFFSET = 1;
const dayOfWeekIndex = (day: number) => (DEC_2026_START_OFFSET + day - 1) % 7;

export function MonthlyCrewScheduler() {
  const [state, setState] = useState<SchedulerState>(() => loadSchedulerState());
  const [view, setView] = useState<'CALENDAR' | 'MATRIX'>('CALENDAR');
  const [rankFilter, setRankFilter] = useState<'ALL' | SchedulerRank>('ALL');
  const [search, setSearch] = useState('');
  const [warningsOnly, setWarningsOnly] = useState(false);
  const [paintBrushId, setPaintBrushId] = useState<string | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  // Modal form states
  const [flightForm, setFlightForm] = useState({ day: 1, aircraft: 'A320-01', flightNo: 'FYC101/102', route: 'HUB-DXB-HUB', dep: '08:00', arr: '14:00', blockMinutes: 300 });
  const [flightSearch, setFlightSearch] = useState('');
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [importTarget, setImportTarget] = useState<'FLIGHTS' | 'CABIN' | 'CPT' | 'FO'>('FLIGHTS');
  const [importMode, setImportMode] = useState<'REPLACE' | 'APPEND'>('APPEND');
  const [purserCutoff, setPurserCutoff] = useState(10);
  const [importText, setImportText] = useState('1, A320-01, FYC101/102, HUB-DXB-HUB, 08:30, 14:15, 285');
  const [newCrewName, setNewCrewName] = useState('');
  const [newCrewCode, setNewCrewCode] = useState('');
  const [newCrewRank, setNewCrewRank] = useState<SchedulerRank>('CPT');
  const [confirmDeleteCrewId, setConfirmDeleteCrewId] = useState<string | null>(null);
  const [swapPeerId, setSwapPeerId] = useState('');
  const [blockTargetId, setBlockTargetId] = useState('');
  const [brushForm, setBrushForm] = useState<Omit<PaintBrush, 'id'>>({
    label: '', tag: '', bg: '#0ea5e9', text: 'white', blocksFlight: true, dutyMinutes: 0,
  });

  const notify = (kind: Toast['kind'], text: string) => {
    const id = Date.now();
    setToast({ id, kind, text });
    window.setTimeout(() => setToast((cur) => (cur?.id === id ? null : cur)), 3600);
  };

  useEffect(() => {
    saveSchedulerState(state);
  }, [state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modal) setModal(null);
        else if (paintBrushId) setPaintBrushId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, paintBrushId]);

  const crewMap = useMemo(() => new Map(state.crew.map((c) => [c.id, c])), [state.crew]);
  const brushMap = useMemo(() => new Map(state.brushes.map((b) => [b.id, b])), [state.brushes]);

  const audits = useMemo(() => {
    const map = new Map<string, ReturnType<typeof auditCrewFtl>>();
    for (const c of state.crew) {
      map.set(c.id, auditCrewFtl(c, state.flights, state.cellStatus[c.id], brushMap, crewMap));
    }
    return map;
  }, [state.crew, state.flights, state.cellStatus, brushMap, crewMap]);

  const kpis = useMemo(() => {
    const totalSlots = state.flights.length * 6;
    const filledSlots = state.flights.reduce((s, f) => s + Object.values(f.slots).filter(Boolean).length, 0);
    const fullyStaffed = state.flights.filter((f) => FLIGHT_SLOTS.every((s) => Boolean(f.slots[s.key]))).length;
    let warnings = 0;
    let legalCrew = 0;
    let totalSby = 0;
    for (const a of audits.values()) {
      warnings += a.warnings.length;
      if (a.legal) legalCrew += 1;
      totalSby += a.sbyDays;
    }
    const pairSet = new Set<string>();
    for (const c of state.crew) {
      for (const oid of c.blockedWith) pairSet.add([c.id, oid].sort().join('::'));
    }
    return {
      fullyStaffed,
      totalFlights: state.flights.length,
      slotPct: totalSlots ? Math.round((filledSlots / totalSlots) * 100) : 0,
      legalPct: state.crew.length ? Math.round((legalCrew / state.crew.length) * 100) : 100,
      warnings,
      totalSby,
      blockedPairs: pairSet.size,
    };
  }, [state.flights, state.crew, audits]);

  const filteredCrew = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.crew.filter((c) => {
      if (rankFilter !== 'ALL' && c.rank !== rankFilter) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.code.toLowerCase().includes(q)) return false;
      if (warningsOnly && (audits.get(c.id)?.warnings.length ?? 0) === 0) return false;
      return true;
    });
  }, [state.crew, rankFilter, search, warningsOnly, audits]);

  const applyCellBrush = (crewId: string, day: number, brushId: string | null) => {
    const member = crewMap.get(crewId);
    if (!member || !canEditRank(state.role, member.rank)) {
      notify('error', `Your role cannot edit ${member?.rank ?? 'this'} cells.`);
      return;
    }
    const brush = brushId ? brushMap.get(brushId) : undefined;
    setState((prev) => {
      const nextStatus = { ...prev.cellStatus, [crewId]: { ...(prev.cellStatus[crewId] ?? {}) } };
      if (!brushId || nextStatus[crewId][day] === brushId) {
        delete nextStatus[crewId][day];
      } else {
        nextStatus[crewId][day] = brushId;
      }
      const nextFlights = brush?.blocksFlight
        ? prev.flights.map((f) => {
            if (f.day !== day) return f;
            const slots = { ...f.slots };
            for (const s of FLIGHT_SLOTS) if (slots[s.key] === crewId) delete slots[s.key];
            return { ...f, slots };
          })
        : prev.flights;
      return { ...prev, cellStatus: nextStatus, flights: nextFlights };
    });
  };

  const assignFlightSlot = (flightId: string, slotKey: FlightSlotKey, crewId: string) => {
    const slotMeta = FLIGHT_SLOTS.find((s) => s.key === slotKey)!;
    if (!canEditRank(state.role, slotMeta.rank)) {
      notify('error', `Role cannot edit ${slotMeta.rank} slots.`);
      return;
    }
    setState((prev) => {
      const flt = prev.flights.find((f) => f.id === flightId);
      const nextFlights = prev.flights.map((f) =>
        f.id === flightId ? { ...f, slots: { ...f.slots, [slotKey]: crewId || undefined } } : f,
      );
      const nextCellStatus = { ...prev.cellStatus };
      if (flt && crewId) {
        const curBrushId = nextCellStatus[crewId]?.[flt.day];
        if (curBrushId && brushMap.get(curBrushId)?.blocksFlight) {
          nextCellStatus[crewId] = { ...(nextCellStatus[crewId] ?? {}) };
          delete nextCellStatus[crewId][flt.day];
        }
      }
      return { ...prev, flights: nextFlights, cellStatus: nextCellStatus };
    });
  };

  const toggleBidirectionalBlock = (idA: string, idB: string) => {
    if (!idA || !idB || idA === idB) return;
    setState((prev) => ({
      ...prev,
      crew: prev.crew.map((c) => {
        if (c.id === idA) {
          const exists = c.blockedWith.includes(idB);
          return { ...c, blockedWith: exists ? c.blockedWith.filter((x) => x !== idB) : [...c.blockedWith, idB] };
        }
        if (c.id === idB) {
          const exists = c.blockedWith.includes(idA);
          return { ...c, blockedWith: exists ? c.blockedWith.filter((x) => x !== idA) : [...c.blockedWith, idA] };
        }
        return c;
      }),
    }));
  };

  const runRandomize = () => {
    const res = randomizeMonthForRole(state);
    setState((prev) => ({ ...prev, flights: res.flights, cellStatus: res.cellStatus }));
    notify('success', `Randomized scope: assigned ${res.assignedSlots} flight slots & ${res.sbyAssigned} SBY duties.`);
  };

  const runClearScope = () => {
    setState((prev) => {
      const nextCellStatus: Record<string, Record<number, string>> = {};
      for (const c of prev.crew) {
        nextCellStatus[c.id] = canEditRank(prev.role, c.rank) ? {} : { ...(prev.cellStatus[c.id] ?? {}) };
      }
      const nextFlights = prev.flights.map((f) => {
        const slots = { ...f.slots };
        for (const s of FLIGHT_SLOTS) if (canEditRank(prev.role, s.rank)) delete slots[s.key];
        return { ...f, slots };
      });
      return { ...prev, flights: nextFlights, cellStatus: nextCellStatus };
    });
    setModal(null);
    notify('info', 'Cleared flight assignments & cell brushes within active role scope.');
  };

  const runImport = () => {
    const lines = importText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    if (importTarget === 'FLIGHTS') {
      const parsed: SchedulerFlight[] = [];
      for (const line of lines) {
        const p = line.split(/[,\t]/).map((s) => s.trim());
        if (p.length < 6) continue;
        const day = Math.min(31, Math.max(1, Number(p[0]) || 1));
        const dep = p[4] || '08:00';
        const arr = p[5] || '14:00';
        const blockMinutes = Number(p[6]) || estimateBlockMinutes(dep, arr);
        parsed.push({
          id: `imp-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          day,
          aircraft: p[1] || 'A320-01',
          flightNo: p[2] || 'FYC900',
          route: p[3] || 'HUB-DST-HUB',
          dep,
          arr,
          blockMinutes,
          slots: {},
        });
      }
      setState((prev) => ({ ...prev, flights: importMode === 'REPLACE' ? parsed : [...prev.flights, ...parsed] }));
      notify('success', `Imported ${parsed.length} flight(s) (${importMode}).`);
      setModal(null);
      return;
    }

    const genCode = (name: string, idx: number) =>
      (name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'CR') + String(idx + 1).padStart(2, '0');

    const newMembers: SchedulerCrew[] = lines.map((line, idx) => {
      const p = line.split(/[,\t]/).map((s) => s.trim());
      const name = p[0];
      const code = p[1] || genCode(name, idx);
      const rank: SchedulerRank =
        importTarget === 'CABIN' ? (idx < purserCutoff ? 'PUR' : 'CC') : importTarget;
      return { id: `${rank.toLowerCase()}-${Date.now()}-${idx}`, code, name, rank, blockedWith: [] };
    });

    setState((prev) => {
      const keep = prev.crew.filter((c) => {
        if (importTarget === 'CABIN') return c.rank !== 'PUR' && c.rank !== 'CC';
        return c.rank !== importTarget;
      });
      return { ...prev, crew: [...keep, ...newMembers] };
    });
    notify('success', `Imported ${newMembers.length} crew member(s) for ${importTarget}.`);
    setModal(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {toast && (
        <div
          style={{
            position: 'fixed', bottom: 20, right: 20, zIndex: 999, padding: '10px 14px', borderRadius: 8,
            background: toast.kind === 'error' ? '#7f1d1d' : toast.kind === 'success' ? '#14532d' : '#1e3a5f',
            border: '1px solid var(--border)', color: '#fff', fontSize: 13, fontWeight: 600,
          }}
        >
          {toast.text}
        </div>
      )}

      {/* Top Toolbar + RBAC */}
      <div className="card" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>Airline Crew Rostering System — December 2026</h2>
            <small style={{ color: 'var(--accent)' }}>{ROLE_DESCRIPTIONS[state.role]}</small>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              value={state.role}
              onChange={(e) => {
                setState((p) => ({ ...p, role: e.target.value as SchedulerRole }));
                notify('info', `Switched role to ${e.target.value}`);
              }}
            >
              <option value="MANAGER">Rostering Manager</option>
              <option value="FLIGHT_OFFICER">Flight Crew Officer</option>
              <option value="CABIN_OFFICER">Cabin Crew Officer</option>
            </select>
            <button className={view === 'CALENDAR' ? 'primary' : 'secondary'} onClick={() => setView('CALENDAR')}>Calendar</button>
            <button className={view === 'MATRIX' ? 'primary' : 'secondary'} onClick={() => setView('MATRIX')}>Roster Matrix</button>
            <button className="primary" onClick={runRandomize}>Randomize Month</button>
            <button className="secondary" onClick={() => setModal({ type: 'MANAGE_FLIGHTS' })}>Flights</button>
            <button className="secondary" onClick={() => setModal({ type: 'MANAGE_CREW' })}>Crew</button>
            <button className="secondary" onClick={() => setModal({ type: 'IMPORT' })}>Import</button>
            <button className="secondary" onClick={() => setModal({ type: 'BRUSHES' })}>Brushes</button>
            <button className="secondary" onClick={() => setModal({ type: 'REPORTS' })}>Reports</button>
            <button className="secondary" onClick={() => setModal({ type: 'CLEAR_SCOPE' })}>Clear Scope</button>
          </div>
        </div>
      </div>

      {/* 4 Live KPI Cards */}
      <div className="grid" style={{ marginBottom: 0 }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>Flights Covered</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{kpis.fullyStaffed} / {kpis.totalFlights}</div>
          <small style={{ color: 'var(--accent)' }}>{kpis.slotPct}% of 6-slot crew filled</small>
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>Active Crew Pool</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{state.crew.length}</div>
          <small style={{ color: 'var(--muted)' }}>
            {state.crew.filter((c) => c.rank === 'CPT').length} CPT · {state.crew.filter((c) => c.rank === 'FO').length} FO · {state.crew.filter((c) => c.rank === 'PUR').length} PUR · {state.crew.filter((c) => c.rank === 'CC').length} CC
          </small>
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>FTL Legality (10 Checks)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: kpis.warnings ? 'var(--warn)' : 'var(--ok)' }}>{kpis.legalPct}%</div>
          <small style={{ color: 'var(--muted)' }}>{kpis.warnings} active warning(s)</small>
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>Standby (SBY) &amp; Block List</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{kpis.totalSby} SBY</div>
          <small style={{ color: 'var(--danger)' }}>{kpis.blockedPairs} blocked pair(s)</small>
        </div>
      </div>

      {/* Empty Flights Callout */}
      {state.flights.length === 0 && (
        <div className="card" style={{ marginBottom: 0, borderStyle: 'dashed', borderColor: 'var(--accent)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <strong>Clean Template Mode (0 Flights Loaded)</strong>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Add flights manually, import CSV/Excel rows, or load fictional December 2026 demo flights.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="secondary" disabled={!canEditFlights(state.role)} onClick={() => setModal({ type: 'MANAGE_FLIGHTS', prefillDay: 1 })}>+ Add Flight</button>
            <button className="secondary" disabled={!canEditFlights(state.role)} onClick={() => setModal({ type: 'IMPORT' })}>Import CSV</button>
            <button
              className="primary"
              disabled={!canEditFlights(state.role)}
              onClick={() => {
                const demo = generateDemoFlights();
                setState((p) => ({ ...p, flights: demo }));
                notify('success', `Loaded ${demo.length} fictional demo flights across Dec 1–31.`);
              }}
            >
              Load Fictional Demo Flights
            </button>
          </div>
        </div>
      )}

      {/* A. MONTHLY CALENDAR VIEW */}
      {view === 'CALENDAR' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(125px, 1fr))', gap: 6, overflowX: 'auto' }}>
            {WEEKDAYS_MON_SUN.map((wd) => (
              <div key={wd} style={{ fontSize: 11, fontWeight: 700, color: wd === 'FRI' || wd === 'SAT' ? 'var(--accent)' : 'var(--muted)', padding: '4px 6px' }}>
                {wd}
              </div>
            ))}
            {Array.from({ length: DEC_2026_START_OFFSET }).map((_, i) => (
              <div key={`pad-${i}`} style={{ background: 'rgba(255,255,255,0.02)', borderRadius: 6 }} />
            ))}
            {DAYS.map((day) => {
              const dayFlights = state.flights.filter((f) => f.day === day);
              const wd = dayOfWeekIndex(day);
              const isWeekend = wd === 4 || wd === 5; // FRI/SAT
              return (
                <div
                  key={day}
                  style={{
                    background: isWeekend ? 'rgba(56,189,248,0.05)' : 'var(--bg)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 6,
                    minHeight: 92,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>Dec {day}</span>
                    {canEditFlights(state.role) && (
                      <button
                        className="secondary"
                        style={{ padding: '0 5px', fontSize: 11 }}
                        title={`Add flight on Dec ${day}`}
                        onClick={() => {
                          setFlightForm((f) => ({ ...f, day }));
                          setModal({ type: 'MANAGE_FLIGHTS', prefillDay: day });
                        }}
                      >
                        +
                      </button>
                    )}
                  </div>
                  {dayFlights.map((f) => {
                    const blocked = getFlightBlockedPairs(f, crewMap);
                    const ccCount = [f.slots.CC1, f.slots.CC2, f.slots.CC3].filter(Boolean).length;
                    return (
                      <button
                        key={f.id}
                        className="secondary"
                        onClick={() => setModal({ type: 'FLIGHT_CREW', flightId: f.id })}
                        style={{
                          width: '100%', textAlign: 'left', padding: '5px 6px', marginBottom: 4, fontSize: 10,
                          borderColor: blocked.length ? 'var(--danger)' : 'var(--border)',
                          background: blocked.length ? 'rgba(239,68,68,0.14)' : 'var(--panel-alt)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <strong>{f.flightNo}</strong>
                          <span style={{ color: 'var(--accent)' }}>{f.aircraft}</span>
                        </div>
                        <div style={{ color: 'var(--muted)' }}>{f.route} · {f.dep}-{f.arr}</div>
                        <div style={{ marginTop: 2 }}>
                          {f.slots.CPT ? crewMap.get(f.slots.CPT)?.code : '—'}/{f.slots.FO ? crewMap.get(f.slots.FO)?.code : '—'} · {f.slots.PUR ? crewMap.get(f.slots.PUR)?.code : '—'} +{ccCount}CC
                        </div>
                        {blocked.length > 0 && <div style={{ color: 'var(--danger)', fontWeight: 700 }}>⛔ BLOCKED PAIR</div>}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* B. EXCEL-STYLE ROSTER MATRIX VIEW */}
      {view === 'MATRIX' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
              {(['ALL', 'CPT', 'FO', 'PUR', 'CC'] as const).map((r) => {
                const count = r === 'ALL' ? state.crew.length : state.crew.filter((c) => c.rank === r).length;
                return (
                  <button key={r} className={rankFilter === r ? 'primary' : 'secondary'} style={{ padding: '4px 9px', fontSize: 11 }} onClick={() => setRankFilter(r)}>
                    {r} ({count})
                  </button>
                );
              })}
              <input placeholder="Search name/code..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 150, fontSize: 12 }} />
              <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" checked={warningsOnly} onChange={(e) => setWarningsOnly(e.target.checked)} />
                Warnings Only
              </label>
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
              <small style={{ color: 'var(--muted)' }}>Paint Mode:</small>
              {state.brushes.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setPaintBrushId(paintBrushId === b.id ? null : b.id)}
                  style={{
                    padding: '3px 7px', fontSize: 10, borderRadius: 5, cursor: 'pointer', fontWeight: 700,
                    background: b.bg, color: b.text === 'white' ? '#fff' : '#0f172a',
                    border: paintBrushId === b.id ? '2px solid #fff' : '1px solid transparent',
                  }}
                >
                  {b.tag}
                </button>
              ))}
              {paintBrushId && (
                <button className="secondary" style={{ padding: '3px 7px', fontSize: 10 }} onClick={() => setPaintBrushId(null)}>
                  Exit Brush (Esc)
                </button>
              )}
            </div>
          </div>

          <div style={{ overflowX: 'auto', maxHeight: '64vh' }}>
            <table style={{ minWidth: 1350 }}>
              <thead>
                <tr>
                  <th style={{ position: 'sticky', left: 0, background: 'var(--panel)', zIndex: 3, minWidth: 150 }}>Crew</th>
                  <th style={{ minWidth: 55 }}>Code</th>
                  <th style={{ minWidth: 65 }}>Block</th>
                  <th style={{ minWidth: 65 }}>Duty</th>
                  <th style={{ minWidth: 65 }}>FTL</th>
                  {DAYS.map((d) => {
                    const wd = dayOfWeekIndex(d);
                    const wknd = wd === 4 || wd === 5;
                    return (
                      <th key={d} style={{ textAlign: 'center', padding: '4px 2px', fontSize: 10, background: wknd ? 'rgba(56,189,248,0.12)' : undefined }}>
                        <div>{d}</div>
                        <div style={{ fontSize: 9, color: 'var(--muted)' }}>{WEEKDAYS_MON_SUN[wd][0]}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filteredCrew.map((c) => {
                  const a = audits.get(c.id)!;
                  return (
                    <tr key={c.id}>
                      <td style={{ position: 'sticky', left: 0, background: 'var(--panel)', zIndex: 2 }}>
                        <button
                          className="secondary"
                          style={{ padding: '2px 6px', fontSize: 11, textAlign: 'left', width: '100%' }}
                          onClick={() => setModal({ type: 'CREW_PROFILE', crewId: c.id })}
                        >
                          <span className="badge info" style={{ marginRight: 4, fontSize: 9 }}>{c.rank}</span>
                          {c.name} {c.blockedWith.length > 0 ? '⛔' : ''}
                        </button>
                      </td>
                      <td style={{ fontSize: 11 }}>{c.code}</td>
                      <td style={{ fontSize: 11 }}>{formatHM(a.block30dMin)}</td>
                      <td style={{ fontSize: 11 }}>{formatHM(a.totalDutyMin)}</td>
                      <td>
                        <span className={`badge ${a.legal ? 'ok' : 'danger'}`} title={a.warnings.join('\n') || 'FTL Compliant'}>
                          {a.legal ? 'OK' : `⚠ ${a.warnings.length}`}
                        </span>
                      </td>
                      {DAYS.map((d) => {
                        const flt = state.flights.find((f) => f.day === d && Object.values(f.slots).includes(c.id));
                        const bId = state.cellStatus[c.id]?.[d];
                        const brush = bId ? brushMap.get(bId) : undefined;
                        return (
                          <td
                            key={d}
                            onClick={() => {
                              if (paintBrushId) applyCellBrush(c.id, d, paintBrushId);
                              else setModal({ type: 'CELL', crewId: c.id, day: d });
                            }}
                            style={{
                              textAlign: 'center', padding: '4px 2px', fontSize: 9, cursor: 'pointer', fontWeight: 700,
                              background: brush ? brush.bg : flt ? 'rgba(56,189,248,0.22)' : 'transparent',
                              color: brush ? (brush.text === 'white' ? '#fff' : '#0f172a') : flt ? '#38bdf8' : 'var(--muted)',
                            }}
                          >
                            {flt ? flt.flightNo.slice(0, 6) : brush ? brush.tag : '·'}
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

      {/* ==================== MODALS ==================== */}
      {modal && (
        <div
          onClick={() => setModal(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(2,6,23,0.72)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}
        >
          <div
            className="card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 680, maxHeight: '85vh', overflowY: 'auto', margin: 0, borderColor: 'var(--accent)' }}
          >
            {/* 1. Flight Crew Editor */}
            {modal.type === 'FLIGHT_CREW' && (() => {
              const flt = state.flights.find((f) => f.id === modal.flightId);
              if (!flt) return null;
              const blocked = getFlightBlockedPairs(flt, crewMap);
              return (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0 }}>Flight Crew Editor — {flt.flightNo} ({flt.route}, Dec {flt.day})</h3>
                    <button className="secondary" onClick={() => setModal(null)}>Close</button>
                  </div>
                  {blocked.length > 0 && (
                    <div style={{ marginTop: 10, padding: 8, borderRadius: 6, background: 'rgba(239,68,68,0.18)', color: '#fca5a5', fontSize: 12 }}>
                      ⛔ Blocked Pair Conflict: {blocked.map(([a, b]) => `${a} ↔ ${b}`).join(', ')}
                    </div>
                  )}
                  <div className="grid" style={{ marginTop: 12 }}>
                    {FLIGHT_SLOTS.map((s) => {
                      const locked = !canEditRank(state.role, s.rank);
                      const assignedOthers = Object.values(flt.slots).filter((id): id is string => Boolean(id) && id !== flt.slots[s.key]);
                      return (
                        <div key={s.key}>
                          <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>{s.label}</label>
                          <select
                            style={{ width: '100%' }}
                            disabled={locked}
                            value={flt.slots[s.key] ?? ''}
                            onChange={(e) => assignFlightSlot(flt.id, s.key, e.target.value)}
                          >
                            <option value="">-- Unassigned --</option>
                            {state.crew.filter((c) => c.rank === s.rank).map((c) => {
                              const isBlocked = assignedOthers.some((oid) => c.blockedWith.includes(oid));
                              const bId = state.cellStatus[c.id]?.[flt.day];
                              return (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.code}){isBlocked ? ' ⛔ BLOCKED' : ''}{bId ? ` [${bId}]` : ''}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* 2. Cell Editor & Dependent Swap */}
            {modal.type === 'CELL' && (() => {
              const member = crewMap.get(modal.crewId);
              if (!member) return null;
              const dayFlights = state.flights.filter((f) => f.day === modal.day);
              const peers = state.crew.filter((c) => c.rank === member.rank && c.id !== member.id);
              const runSwap = () => {
                if (!swapPeerId) return;
                setState((prev) => {
                  const sA = prev.cellStatus[member.id]?.[modal.day];
                  const sB = prev.cellStatus[swapPeerId]?.[modal.day];
                  const nextStatus = {
                    ...prev.cellStatus,
                    [member.id]: { ...(prev.cellStatus[member.id] ?? {}) },
                    [swapPeerId]: { ...(prev.cellStatus[swapPeerId] ?? {}) },
                  };
                  if (sB) nextStatus[member.id][modal.day] = sB; else delete nextStatus[member.id][modal.day];
                  if (sA) nextStatus[swapPeerId][modal.day] = sA; else delete nextStatus[swapPeerId][modal.day];
                  const nextFlights = prev.flights.map((f) => {
                    if (f.day !== modal.day) return f;
                    const slots = { ...f.slots };
                    for (const s of FLIGHT_SLOTS) {
                      if (slots[s.key] === member.id) slots[s.key] = swapPeerId;
                      else if (slots[s.key] === swapPeerId) slots[s.key] = member.id;
                    }
                    return { ...f, slots };
                  });
                  return { ...prev, cellStatus: nextStatus, flights: nextFlights };
                });
                notify('success', `Swapped Dec ${modal.day} flight & brush status with peer.`);
                setModal(null);
              };
              return (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0 }}>{member.name} ({member.rank}) — Dec {modal.day}</h3>
                    <button className="secondary" onClick={() => setModal(null)}>Close</button>
                  </div>
                  <div style={{ marginTop: 12 }}>
                    <strong style={{ fontSize: 12 }}>Brush Status</strong>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                      {state.brushes.map((b) => (
                        <button key={b.id} className="secondary" style={{ background: b.bg, color: b.text === 'white' ? '#fff' : '#0f172a', fontSize: 11 }} onClick={() => applyCellBrush(member.id, modal.day, b.id)}>
                          {b.tag}
                        </button>
                      ))}
                      <button className="secondary" style={{ fontSize: 11 }} onClick={() => applyCellBrush(member.id, modal.day, null)}>Clear</button>
                    </div>
                  </div>
                  <div style={{ marginTop: 14 }}>
                    <strong style={{ fontSize: 12 }}>Flights on Dec {modal.day}</strong>
                    {dayFlights.length === 0 ? <div style={{ fontSize: 12, color: 'var(--muted)' }}>No flights scheduled.</div> : dayFlights.map((f) => {
                      const assignedKey = FLIGHT_SLOTS.find((s) => f.slots[s.key] === member.id)?.key;
                      const openKey = FLIGHT_SLOTS.find((s) => s.rank === member.rank && !f.slots[s.key])?.key;
                      return (
                        <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, fontSize: 12 }}>
                          <span><strong>{f.flightNo}</strong> {f.route} ({f.dep}-{f.arr})</span>
                          {assignedKey ? (
                            <button className="secondary" onClick={() => assignFlightSlot(f.id, assignedKey, '')}>Remove</button>
                          ) : openKey ? (
                            <button className="primary" onClick={() => assignFlightSlot(f.id, openKey, member.id)}>Assign ({openKey})</button>
                          ) : <span style={{ color: 'var(--muted)' }}>Full</span>}
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ marginTop: 14, display: 'flex', gap: 8, alignItems: 'center' }}>
                    <select value={swapPeerId} onChange={(e) => setSwapPeerId(e.target.value)} style={{ flex: 1 }}>
                      <option value="">Dependent Duty Swap with same-rank peer...</option>
                      {peers.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                    </select>
                    <button className="primary" disabled={!swapPeerId} onClick={runSwap}>Swap</button>
                  </div>
                  <div style={{ marginTop: 12 }}>
                    <button className="secondary" onClick={() => setModal({ type: 'CREW_PROFILE', crewId: member.id })}>Open Crew Profile &amp; Block List →</button>
                  </div>
                </div>
              );
            })()}

            {/* 3. Manage Flights */}
            {modal.type === 'MANAGE_FLIGHTS' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0 }}>Manage Flights ({state.flights.length})</h3>
                  <button className="secondary" onClick={() => setModal(null)}>Close</button>
                </div>
                <div className="grid" style={{ marginTop: 10 }}>
                  <input type="number" min={1} max={31} value={flightForm.day} onChange={(e) => setFlightForm((f) => ({ ...f, day: Number(e.target.value) || 1 }))} placeholder="Day" />
                  <input value={flightForm.aircraft} onChange={(e) => setFlightForm((f) => ({ ...f, aircraft: e.target.value }))} placeholder="Aircraft" />
                  <input value={flightForm.flightNo} onChange={(e) => setFlightForm((f) => ({ ...f, flightNo: e.target.value }))} placeholder="Flight No" />
                  <input value={flightForm.route} onChange={(e) => setFlightForm((f) => ({ ...f, route: e.target.value }))} placeholder="Route" />
                  <input value={flightForm.dep} onChange={(e) => setFlightForm((f) => ({ ...f, dep: e.target.value, blockMinutes: estimateBlockMinutes(e.target.value, f.arr) }))} placeholder="Dep HH:MM" />
                  <input value={flightForm.arr} onChange={(e) => setFlightForm((f) => ({ ...f, arr: e.target.value, blockMinutes: estimateBlockMinutes(f.dep, e.target.value) }))} placeholder="Arr HH:MM" />
                </div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  <button
                    className="primary"
                    disabled={!canEditFlights(state.role)}
                    onClick={() => {
                      setState((p) => ({ ...p, flights: [...p.flights, { ...flightForm, id: `flt-${Date.now()}`, slots: {} }] }));
                      notify('success', `Added ${flightForm.flightNo} on Dec ${flightForm.day}.`);
                    }}
                  >
                    + Add Flight ({formatHM(flightForm.blockMinutes)} block)
                  </button>
                  <button className="secondary" disabled={!canEditFlights(state.role)} onClick={() => { setState((p) => ({ ...p, flights: generateDemoFlights() })); notify('success', 'Loaded fictional demo flights.'); }}>
                    Load Demo Flights
                  </button>
                  <button
                    className="secondary"
                    disabled={!canEditFlights(state.role)}
                    onClick={() => {
                      if (!confirmDeleteAll) { setConfirmDeleteAll(true); return; }
                      setState((p) => ({ ...p, flights: [] }));
                      setConfirmDeleteAll(false);
                      notify('info', 'Deleted all flights.');
                    }}
                  >
                    {confirmDeleteAll ? 'Confirm Delete All?' : 'Delete All'}
                  </button>
                </div>
                <input placeholder="Filter flights..." value={flightSearch} onChange={(e) => setFlightSearch(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
                <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                  {state.flights.filter((f) => !flightSearch || `${f.flightNo} ${f.route} ${f.aircraft} Dec ${f.day}`.toLowerCase().includes(flightSearch.toLowerCase())).map((f) => (
                    <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                      <span>Dec {f.day} · <strong>{f.flightNo}</strong> ({f.aircraft}) {f.route} {f.dep}-{f.arr}</span>
                      {canEditFlights(state.role) && (
                        <button className="secondary" style={{ padding: '2px 6px', fontSize: 10 }} onClick={() => setState((p) => ({ ...p, flights: p.flights.filter((x) => x.id !== f.id) }))}>
                          Delete
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 4. Importer */}
            {modal.type === 'IMPORT' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0 }}>CSV / Copy-Paste Importer</h3>
                  <button className="secondary" onClick={() => setModal(null)}>Close</button>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <select value={importTarget} onChange={(e) => setImportTarget(e.target.value as typeof importTarget)}>
                    <option value="FLIGHTS">Flight Schedule</option>
                    <option value="CABIN">Cabin Crew &amp; Pursers</option>
                    <option value="CPT">Captains List</option>
                    <option value="FO">First Officers List</option>
                  </select>
                  {importTarget === 'FLIGHTS' && (
                    <select value={importMode} onChange={(e) => setImportMode(e.target.value as typeof importMode)}>
                      <option value="APPEND">Append</option>
                      <option value="REPLACE">Replace All</option>
                    </select>
                  )}
                  {importTarget === 'CABIN' && (
                    <input type="number" min={0} value={purserCutoff} onChange={(e) => setPurserCutoff(Number(e.target.value) || 0)} style={{ width: 110 }} placeholder="Purser cutoff" />
                  )}
                </div>
                <div style={{ marginTop: 10 }}>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const buf = await file.arrayBuffer();
                      const wb = XLSX.read(buf, { type: 'array' });
                      const firstSheet = wb.Sheets[wb.SheetNames[0]];
                      const csv = XLSX.utils.sheet_to_csv(firstSheet);
                      setImportText(csv);
                      notify('info', `Loaded ${file.name} (${csv.split(/\r?\n/).filter(Boolean).length} rows). Click Run Import.`);
                    }}
                  />
                </div>
                <textarea rows={6} style={{ width: '100%', marginTop: 10, fontSize: 12 }} value={importText} onChange={(e) => setImportText(e.target.value)} />
                <button className="primary" style={{ marginTop: 10 }} onClick={runImport}>Run Import</button>
              </div>
            )}

            {/* 5. Manage Crew */}
            {modal.type === 'MANAGE_CREW' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0 }}>Manage Crew Directory ({state.crew.length})</h3>
                  <button className="secondary" onClick={() => setModal(null)}>Close</button>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 10, marginBottom: 12 }}>
                  <input placeholder="Crew name" value={newCrewName} onChange={(e) => setNewCrewName(e.target.value)} style={{ flex: 1 }} />
                  <input placeholder="Code (opt)" value={newCrewCode} onChange={(e) => setNewCrewCode(e.target.value)} style={{ width: 90 }} />
                  <select value={newCrewRank} onChange={(e) => setNewCrewRank(e.target.value as SchedulerRank)}>
                    {(['CPT', 'FO', 'PUR', 'CC'] as SchedulerRank[]).filter((r) => canEditRank(state.role, r)).map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <button
                    className="primary"
                    onClick={() => {
                      if (!newCrewName.trim()) return;
                      const code = newCrewCode.trim().toUpperCase() || `${newCrewRank[0]}${String(state.crew.length + 1).padStart(2, '0')}`;
                      setState((p) => ({ ...p, crew: [...p.crew, { id: `cr-${Date.now()}`, name: newCrewName.trim(), code, rank: newCrewRank, blockedWith: [] }] }));
                      setNewCrewName(''); setNewCrewCode('');
                      notify('success', `Added ${code}.`);
                    }}
                  >
                    + Add
                  </button>
                </div>
                <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                  {state.crew.map((c) => (
                    <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                      <span><span className="badge info" style={{ marginRight: 6 }}>{c.rank}</span>{c.name} ({c.code})</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="secondary" style={{ padding: '2px 6px', fontSize: 10 }} onClick={() => setModal({ type: 'CREW_PROFILE', crewId: c.id })}>Profile</button>
                        {state.role === 'MANAGER' && (
                          confirmDeleteCrewId === c.id ? (
                            <button
                              className="primary"
                              style={{ padding: '2px 6px', fontSize: 10, background: 'var(--danger)', color: '#fff' }}
                              onClick={() => {
                                setState((p) => ({
                                  ...p,
                                  crew: p.crew.filter((x) => x.id !== c.id).map((x) => ({ ...x, blockedWith: x.blockedWith.filter((b) => b !== c.id) })),
                                  flights: p.flights.map((f) => {
                                    const slots = { ...f.slots };
                                    for (const s of FLIGHT_SLOTS) if (slots[s.key] === c.id) delete slots[s.key];
                                    return { ...f, slots };
                                  }),
                                }));
                                setConfirmDeleteCrewId(null);
                                notify('info', `Deleted ${c.name}.`);
                              }}
                            >
                              Confirm
                            </button>
                          ) : (
                            <button className="secondary" style={{ padding: '2px 6px', fontSize: 10 }} onClick={() => setConfirmDeleteCrewId(c.id)}>Delete</button>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 6. Crew Profile & Bidirectional Block List */}
            {modal.type === 'CREW_PROFILE' && (() => {
              const member = crewMap.get(modal.crewId);
              if (!member) return null;
              const a = audits.get(member.id)!;
              return (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0 }}>{member.name} ({member.code} · {member.rank})</h3>
                    <button className="secondary" onClick={() => setModal(null)}>Close</button>
                  </div>
                  <div className="grid" style={{ marginTop: 10 }}>
                    <div className="card" style={{ margin: 0 }}><small>30d Block</small><div><strong>{formatHM(a.block30dMin)}</strong></div></div>
                    <div className="card" style={{ margin: 0 }}><small>Peak 7d Block</small><div><strong>{formatHM(a.peak7dBlockMin)}</strong></div></div>
                    <div className="card" style={{ margin: 0 }}><small>Total Duty</small><div><strong>{formatHM(a.totalDutyMin)}</strong></div></div>
                    <div className="card" style={{ margin: 0 }}><small>SBY / OFF</small><div><strong>{a.sbyDays} / {a.offDays}</strong></div></div>
                  </div>
                  <div style={{ marginTop: 12 }}>
                    <strong>Bidirectional Block List (Do-Not-Pair)</strong>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <select value={blockTargetId} onChange={(e) => setBlockTargetId(e.target.value)} style={{ flex: 1 }}>
                        <option value="">Select crew member to block...</option>
                        {state.crew.filter((c) => c.id !== member.id && !member.blockedWith.includes(c.id)).map((c) => (
                          <option key={c.id} value={c.id}>{c.name} ({c.rank} · {c.code})</option>
                        ))}
                      </select>
                      <button className="primary" disabled={!blockTargetId} onClick={() => { toggleBidirectionalBlock(member.id, blockTargetId); setBlockTargetId(''); }}>Add Block</button>
                    </div>
                    <ul style={{ marginTop: 8, paddingLeft: 18, fontSize: 12 }}>
                      {member.blockedWith.map((oid) => (
                        <li key={oid} style={{ marginBottom: 4 }}>
                          {crewMap.get(oid)?.name ?? oid}{' '}
                          <button className="secondary" style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => toggleBidirectionalBlock(member.id, oid)}>Remove</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })()}

            {/* 7. Paint Brush Manager */}
            {modal.type === 'BRUSHES' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0 }}>Paint Brush Manager ({state.brushes.length})</h3>
                  <button className="secondary" onClick={() => setModal(null)}>Close</button>
                </div>
                {canManageBrushes(state.role) && (
                  <div className="grid" style={{ marginTop: 10 }}>
                    <input placeholder="Label" value={brushForm.label} onChange={(e) => setBrushForm((b) => ({ ...b, label: e.target.value }))} />
                    <input placeholder="Tag (e.g. TRN)" value={brushForm.tag} onChange={(e) => setBrushForm((b) => ({ ...b, tag: e.target.value.toUpperCase() }))} />
                    <input type="color" value={brushForm.bg} onChange={(e) => setBrushForm((b) => ({ ...b, bg: e.target.value }))} />
                    <input type="number" placeholder="Duty mins" value={brushForm.dutyMinutes} onChange={(e) => setBrushForm((b) => ({ ...b, dutyMinutes: Number(e.target.value) || 0 }))} />
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  {canManageBrushes(state.role) && (
                    <button
                      className="primary"
                      onClick={() => {
                        if (!brushForm.label || !brushForm.tag) return;
                        setState((p) => ({ ...p, brushes: [...p.brushes, { ...brushForm, id: `CUSTOM_${Date.now()}` }] }));
                        setBrushForm({ label: '', tag: '', bg: '#0ea5e9', text: 'white', blocksFlight: true, dutyMinutes: 0 });
                        notify('success', 'Added custom paint brush.');
                      }}
                    >
                      + Add Brush
                    </button>
                  )}
                  <button className="secondary" onClick={() => { setState((p) => ({ ...p, brushes: DEFAULT_BRUSHES })); notify('info', 'Restored 8 default brushes.'); }}>
                    Reset 8 Defaults
                  </button>
                </div>
                {state.brushes.map((b) => (
                  <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                    <span>
                      <span style={{ background: b.bg, color: b.text === 'white' ? '#fff' : '#0f172a', padding: '1px 6px', borderRadius: 4, marginRight: 8, fontWeight: 700 }}>{b.tag}</span>
                      {b.label} ({b.blocksFlight ? 'Blocks Flight' : 'Overlay'}, +{b.dutyMinutes}m)
                    </span>
                    {canManageBrushes(state.role) && (
                      <button className="secondary" style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => setState((p) => ({ ...p, brushes: p.brushes.filter((x) => x.id !== b.id) }))}>
                        Delete
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* 8. Reports & Export Center */}
            {modal.type === 'REPORTS' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0 }}>Reports &amp; Export Center</h3>
                  <button className="secondary" onClick={() => setModal(null)}>Close</button>
                </div>
                <p style={{ fontSize: 12, color: 'var(--muted)' }}>
                  Flights: {kpis.totalFlights} · Crew: {state.crew.length} · SBY Duties: {kpis.totalSby} · Blocked Pairs: {kpis.blockedPairs}
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button className="primary" onClick={() => exportReport('matrix', state, audits)}>1. Full Monthly Roster Matrix (monthly_roster_matrix.csv)</button>
                  <button className="primary" onClick={() => exportReport('ftl', state, audits)}>2. FTL &amp; Duty Audit (ftl_duty_audit.csv)</button>
                  <button className="primary" onClick={() => exportReport('standby', state, audits)}>3. Daily Standby &amp; Reserve Sheet (standby_reserve_schedule.csv)</button>
                  <button className="primary" onClick={() => exportReport('blocks', state, audits)}>4. Block List Audit (block_list_audit.csv)</button>
                  <button className="secondary" onClick={() => exportReport('json', state, audits)}>5. API Sync Payload (roster_api_payload.json)</button>
                </div>
              </div>
            )}

            {/* 9. Clear Scope Confirmation */}
            {modal.type === 'CLEAR_SCOPE' && (
              <div>
                <h3 style={{ marginTop: 0 }}>Clear Scope ({state.role})?</h3>
                <p style={{ fontSize: 13, color: 'var(--muted)' }}>
                  This clears flight assignments and cell brush statuses only for ranks editable by <strong>{state.role}</strong>. Your flight schedule, crew directory, and block lists remain intact.
                </p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="primary" style={{ background: 'var(--danger)', color: '#fff' }} onClick={runClearScope}>Confirm Clear Scope</button>
                  <button className="secondary" onClick={() => setModal(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
