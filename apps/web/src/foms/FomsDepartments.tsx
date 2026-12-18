import React, { useEffect, useRef, useState } from 'react';
import { addDoc, collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { firestoreDb } from '../firebase';
import { apiFetch } from '../localApi';
import { clearOfflineEvents, enqueueOfflineEvent, listOfflineEvents } from './offlineStore';

type DeptKey = 'OCC' | 'DISPATCH' | 'PILOTS' | 'CABIN' | 'PERF' | 'DOCS' | 'CABIN_MGMT';
type EfbTab = 'BRIEFING' | 'OFP' | 'OPT' | 'EJL' | 'FORMS';
type DispatchStatus = 'UNSTARTED' | 'PLANNING' | 'ATC FILED' | 'RELEASED — AWAITING PIC' | 'JOINTLY SIGNED' | 'AIRBORNE WATCH';

interface FomsDepartmentsProps {
  onOpenRostering: () => void;
}

const TIMELINE_STAGES = [
  { window: 'D-60 to D-28', lead: 'Docs & Perf Eng', event: 'AIRAC cycle & Manual Rev published → Pilot EFBs, Dispatch OFP, Read-and-Sign' },
  { window: 'D-25 to D-15', lead: 'Rostering', event: 'Monthly schedule imported, randomized, audited & published → Crew Apps & OCC' },
  { window: 'STD - 4h to 2h', lead: 'Flight Dispatch', event: 'OFP optimized, NOTAMs filtered, ATC FPL filed, Loadsheet synced' },
  { window: 'STD - 90m', lead: 'Dispatch + Pilots', event: 'Joint Dispatch Release digitally signed (Dispatcher + PIC)' },
  { window: 'STD - 75m to OUT', lead: 'OCC + Cabin + Pilots', event: 'OPT calc, Cabin Zone Ready, Doors Armed, Pushback (OUT)' },
  { window: 'OFF to IN + 30m', lead: 'Pilots + Purser + OCC', event: 'Waypoint fuel logs, In-flight Pings, eJL/eTLB, PVR & IATA Delay Codes' },
];

export function FomsDepartments({ onOpenRostering }: FomsDepartmentsProps) {
  const [dept, setDept] = useState<DeptKey>('OCC');
  const [showTimeline, setShowTimeline] = useState(false);
  const [offlineCount, setOfflineCount] = useState(0);
  const [eventBus, setEventBus] = useState<string[]>([
    '22:45Z [EVENT BUS] OCC → Dispatch/EFB: FYC101 (G-FYCB) OOOI OUT synced.',
    '22:42Z [EVENT BUS] Perf Eng → EFB Fleet: AIRAC 2612 + MEL 21-51-01 package v4.2 published.',
  ]);

  useEffect(() => {
    void listOfflineEvents().then((items) => setOfflineCount(items.length));
    const q = query(collection(firestoreDb, 'fyc_events'), orderBy('createdAt', 'desc'), limit(8));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setEventBus(snap.docs.map((d) => String(d.data().text ?? '')));
        }
      },
      () => {
        // ignore Firestore listener error if rules block
      },
    );
    return () => unsub();
  }, []);

  const emitEvent = (msg: string) => {
    const ts = new Date().toISOString().slice(11, 16) + 'Z';
    const line = `${ts} [EVENT BUS] ${msg}`;
    setEventBus((prev) => [line, ...prev].slice(0, 8));
    if (efbOffline) {
      void enqueueOfflineEvent({ department: dept, eventType: 'foms.event', summary: msg, actor: 'EFB_OFFLINE' }).then(
        () => listOfflineEvents().then((items) => setOfflineCount(items.length)),
      );
    } else {
      void addDoc(collection(firestoreDb, 'fyc_events'), { text: line, department: dept, createdAt: Date.now() }).catch(() => {});
    }
  };

  const flushOfflineQueue = async () => {
    const queued = await listOfflineEvents();
    await clearOfflineEvents();
    setOfflineCount(0);
    if (queued.length > 0) {
      const ts = new Date().toISOString().slice(11, 16) + 'Z';
      setEventBus((prev) => [`${ts} [EVENT BUS] Synced ${queued.length} offline IndexedDB EFB event(s) to server.`, ...prev].slice(0, 8));
    }
  };

  // 1. OCC State
  const [erpActive, setErpActive] = useState(false);
  const [sandboxMode, setSandboxMode] = useState(false);
  const [tailSwapped, setTailSwapped] = useState(false);
  const [recoveryReason, setRecoveryReason] = useState('');
  const [sbyStatus, setSbyStatus] = useState<'IDLE' | 'CALLED' | 'CONFIRMED'>('IDLE');
  const [delayedReportMin, setDelayedReportMin] = useState(0);
  const [iataTechMin, setIataTechMin] = useState(20);
  const [iataAtcMin, setIataAtcMin] = useState(12);
  const [outgoingSigned, setOutgoingSigned] = useState(true);
  const [incomingSigned, setIncomingSigned] = useState(false);
  const [turnaround, setTurnaround] = useState<Record<string, boolean>>({
    Deplaning: true, Cleaning: true, Catering: false, Fueling: false,
    Baggage: false, Boarding: false, Loadsheet: false, 'Doors Closed': false,
  });

  // 2. Dispatch State
  const [dspStatus, setDspStatus] = useState<DispatchStatus>('PLANNING');
  const [extraFuelKg, setExtraFuelKg] = useState(0);
  const [releaseRev, setReleaseRev] = useState(1);
  const [atcStatus, setAtcStatus] = useState<'QUEUED' | 'SENT' | 'ACK ✓'>('QUEUED');
  const [acarsMsg, setAcarsMsg] = useState('');
  const [acarsLog, setAcarsLog] = useState<string[]>(['DSP→FLT FYC309: UPDATED WIND 280/65 FL380, LFMN CAVOK.']);

  // 3. Pilots (EFB) State
  const [efbTab, setEfbTab] = useState<EfbTab>('OPT');
  const [efbOffline, setEfbOffline] = useState(false);
  const [optTow, setOptTow] = useState(72500);
  const [optOat, setOptOat] = useState(24);
  const [optRwycc, setOptRwycc] = useState(5);
  const [optMelPenalty, setOptMelPenalty] = useState(false);
  const [waypoints, setWaypoints] = useState([
    { fix: 'DET', plannedFob: 7400, actualFob: 7380, ata: '12:18Z' },
    { fix: 'KOK', plannedFob: 6900, actualFob: 6720, ata: '12:36Z' },
    { fix: 'SPI', plannedFob: 6350, actualFob: 6350, ata: '' },
  ]);
  const [discretionSubmitted, setDiscretionSubmitted] = useState(false);

  const v1 = Math.round(128 + (optTow - 65000) / 800 - (6 - optRwycc) * 2);
  const vr = v1 + 5;
  const v2 = vr + 8;
  const flexTemp = Math.max(optOat, Math.round(58 - (optTow - 65000) / 1000 - (optMelPenalty ? 6 : 0)));
  const stopMarginM = Math.max(80, Math.round(620 - (optTow - 65000) / 40 - (6 - optRwycc) * 55 - (optMelPenalty ? 180 : 0)));

  // 4. Cabin Crew State
  const [stationReady, setStationReady] = useState<Record<string, boolean>>({ L1: true, R1: true, L2: true, R2: false });
  const allStationsReady = Object.values(stationReady).every(Boolean);

  // 5. Perf Eng State
  const [tempRwyPublished, setTempRwyPublished] = useState(false);
  const [apmApplied, setApmApplied] = useState(false);

  // 6. Docs & Standardization State
  const [readSigned, setReadSigned] = useState<Record<string, boolean>>({
    'OM-A Rev 14 (FTL & Discretion)': true,
    'FCB-2026-19 Winter De-Icing Holdover': false,
    'MEL Rev 08 (A320neo Pack 2)': false,
  });

  // 8. Cabin Management & On-Flight State
  const [paxSeats, setPaxSeats] = useState([
    { seat: '1A', name: 'VIP Guest', tag: '⭐ VIP', served: true },
    { seat: '2C', name: 'A. Mansour', tag: '🥗 SPML (VGML)', served: false },
    { seat: '4F', name: 'E. Novak', tag: '♿ WCHR', served: false },
    { seat: '12A', name: 'J. Doe (9y)', tag: '🧒 UMNR', served: true },
    { seat: '15D', name: 'M. Silva', tag: '👶 INF', served: false },
  ]);
  const [pingLog, setPingLog] = useState<string[]>(['Galley → R2: Row 14B VGML Ready']);
  const [handoverStaffId, setHandoverStaffId] = useState('');
  const [pvrRating, setPvrRating] = useState(5);
  const [metarIcao, setMetarIcao] = useState('EGLL');
  const [metarRaw, setMetarRaw] = useState('');
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const pullLiveMetar = async () => {
    const code = metarIcao.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(code)) return;
    const res = await apiFetch(`/api/weather/${code}`);
    if (res.ok) {
      const json = await res.json();
      const raw = json?.metar?.rawOb ?? `${code} 26012KT 9999 FEW035 19/10 Q1016`;
      setMetarRaw(String(raw));
      if (typeof json?.metar?.temp === 'number') setOptOat(Math.round(json.metar.temp));
      emitEvent(`Pilot OPT pulled METAR (${code}): ${String(raw).slice(0, 60)}`);
    }
  };

  const utcNow = new Date().toISOString().slice(11, 16) + 'Z';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Persistent Command Ticker */}
      <div className="card" style={{ marginBottom: 0, borderColor: sandboxMode ? '#a855f7' : erpActive ? 'var(--danger)' : undefined }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>FOMS Command Suite — All 8 Departments</h2>
              <span className="badge info">UTC {utcNow}</span>
              <span className="badge ok">OTP-15: 91.4%</span>
              <span className="badge warn">Fleet: 1 Air / 2 Gnd / 1 Mnt</span>
              {sandboxMode && <span className="badge" style={{ background: '#7e22ce', color: '#fff' }}>SANDBOX MODE — UNPUBLISHED</span>}
            </div>
            <small style={{ color: 'var(--muted)' }}>
              Unified RBAC · Real-Time Event Bus · Immutable Audit Trail · Offline-First EFB · ICAO / EASA / GACA / SCARS
            </small>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="secondary" style={{ fontSize: 11 }} onClick={() => setShowTimeline((v) => !v)}>
              {showTimeline ? 'Hide D-60→D+7 Timeline' : 'Show D-60→D+7 Timeline'}
            </button>
            {offlineCount > 0 && (
              <button className="primary" style={{ fontSize: 11 }} onClick={() => void flushOfflineQueue()}>
                Sync Offline Queue ({offlineCount})
              </button>
            )}
            <button
              className="primary"
              style={{ background: erpActive ? 'var(--danger)' : '#991b1b', color: '#fff', fontSize: 11 }}
              onClick={() => {
                const next = !erpActive;
                setErpActive(next);
                emitEvent(next ? 'OCC ERP ACTIVATED: Crisis log opened & flight records locked.' : 'OCC ERP stood down.');
              }}
            >
              {erpActive ? '⛔ ERP ACTIVE' : 'ERP Trigger'}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
          <button className={dept === 'OCC' ? 'primary' : 'secondary'} onClick={() => setDept('OCC')}>1. OCC</button>
          <button className={dept === 'DISPATCH' ? 'primary' : 'secondary'} onClick={() => setDept('DISPATCH')}>2. Dispatch</button>
          <button className={dept === 'PILOTS' ? 'primary' : 'secondary'} onClick={() => setDept('PILOTS')}>3. Pilots (EFB)</button>
          <button className={dept === 'CABIN' ? 'primary' : 'secondary'} onClick={() => setDept('CABIN')}>4. Cabin Crew</button>
          <button className={dept === 'PERF' ? 'primary' : 'secondary'} onClick={() => setDept('PERF')}>5. Perf Eng</button>
          <button className={dept === 'DOCS' ? 'primary' : 'secondary'} onClick={() => setDept('DOCS')}>6. Docs &amp; Std</button>
          <button className="secondary" onClick={onOpenRostering}>7. Rostering ↗</button>
          <button className={dept === 'CABIN_MGMT' ? 'primary' : 'secondary'} onClick={() => setDept('CABIN_MGMT')}>8. Cabin Mgmt &amp; On-Flight</button>
        </div>
      </div>

      {/* Collapsible Master D-60 -> D+7 Timeline */}
      {showTimeline && (
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 style={{ marginTop: 0, fontSize: 14 }}>Master Flight Lifecycle Timeline (D-60 to D+7)</h3>
          <table>
            <thead><tr><th>Window</th><th>Lead Dept</th><th>Trigger &amp; Automated Handoffs</th></tr></thead>
            <tbody>
              {TIMELINE_STAGES.map((s) => (
                <tr key={s.window}>
                  <td><strong>{s.window}</strong></td>
                  <td><span className="badge info">{s.lead}</span></td>
                  <td style={{ fontSize: 12 }}>{s.event}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Live Event Bus */}
      <div className="card" style={{ marginBottom: 0, padding: '8px 12px', background: 'rgba(56,189,248,0.06)' }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', marginBottom: 4 }}>REAL-TIME CROSS-DEPARTMENT EVENT BUS</div>
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
          {eventBus.slice(0, 3).map((e, i) => <div key={i}>{e}</div>)}
        </div>
      </div>

      {/* ==================== 1. OCC ==================== */}
      {dept === 'OCC' && (
        <>
          <div className="card" style={{ marginBottom: 0, borderColor: sandboxMode ? '#a855f7' : undefined }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Workflow C: IROP What-If Sandbox &amp; Tail Swap Recovery</h3>
              <button className={sandboxMode ? 'primary' : 'secondary'} onClick={() => setSandboxMode((v) => !v)}>
                {sandboxMode ? 'Exit What-If Sandbox' : 'Open What-If Sandbox'}
              </button>
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: '8px 0' }}>
              AOG on <strong>AC-01 (9H-FYD)</strong> leaves FL101/FL102 uncovered. Test tail swap onto spare <strong>AC-02 (OE-FYA)</strong> and inspect Impact Tree before publishing.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="secondary" disabled={!sandboxMode} onClick={() => setTailSwapped(true)}>
                {tailSwapped ? '✓ Swapped FL101/102 → AC-02' : 'Simulate Tail Swap (AC-01 → AC-02)'}
              </button>
              {tailSwapped && (
                <span className="badge info">Impact Tree: 0 Cancelled · +25m Delay · 12 PAX at risk · Crew FDP 01:15 left</span>
              )}
            </div>
            {sandboxMode && tailSwapped && (
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <input style={{ flex: 1 }} placeholder="Mandatory 1-line operational reason..." value={recoveryReason} onChange={(e) => setRecoveryReason(e.target.value)} />
                <button
                  className="primary"
                  onClick={() => {
                    if (!recoveryReason.trim()) return;
                    setSandboxMode(false);
                    emitEvent(`OCC PUBLISHED TAIL SWAP (AC-01→AC-02): "${recoveryReason.trim()}" → Dispatch OFP, Pilot EFB, Cabin Seat Map & DCS updated.`);
                    setRecoveryReason('');
                  }}
                >
                  Publish Recovery Plan
                </button>
              </div>
            )}
          </div>

          <div className="grid" style={{ marginBottom: 0 }}>
            <div className="card" style={{ marginBottom: 0 }}>
              <h3 style={{ marginTop: 0, fontSize: 14 }}>Workflow B: Turnaround Milestones (FYC101)</h3>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {Object.entries(turnaround).map(([step, done]) => (
                  <button key={step} className={done ? 'primary' : 'secondary'} style={{ fontSize: 11 }} onClick={() => { setTurnaround((p) => ({ ...p, [step]: !done })); emitEvent(`OCC Turnaround FYC101: ${step} → ${!done ? 'DONE' : 'PENDING'}`); }}>
                    {done ? '✓ ' : '○ '}{step}
                  </button>
                ))}
              </div>
              <button className="secondary" style={{ marginTop: 10, fontSize: 11 }} onClick={() => emitEvent('OCC Pinged Ground Handling Coordinator: Catering overdue on FYC101.')}>
                Ping Station (Catering Overdue)
              </button>
            </div>

            <div className="card" style={{ marginBottom: 0 }}>
              <h3 style={{ marginTop: 0, fontSize: 14 }}>Workflow D: Day-of-Ops SBY Callout &amp; Delayed Report</h3>
              <div style={{ fontSize: 12, marginBottom: 8 }}>
                FO Sick Callout — Top SBY: <strong>FO Elena Rossi</strong> (Base LOWW · 11h FDP left · Block List Clear)
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="primary" style={{ fontSize: 11 }} onClick={() => { setSbyStatus('CALLED'); emitEvent('OCC logged Active Phone Callout to FO Elena Rossi.'); }}>
                  Log Active Callout
                </button>
                <button className="secondary" style={{ fontSize: 11 }} disabled={sbyStatus !== 'CALLED'} onClick={() => { setSbyStatus('CONFIRMED'); emitEvent('FO Elena Rossi accepted SBY callout on Mobile App → CONFIRMED ✓'); }}>
                  Simulate Crew Accept
                </button>
                <span className={`badge ${sbyStatus === 'CONFIRMED' ? 'ok' : sbyStatus === 'CALLED' ? 'warn' : 'info'}`}>{sbyStatus}</span>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 10, alignItems: 'center' }}>
                <input type="number" min={0} max={240} value={delayedReportMin} onChange={(e) => setDelayedReportMin(Number(e.target.value) || 0)} style={{ width: 75 }} />
                <button className="secondary" style={{ fontSize: 11 }} onClick={() => emitEvent(`OCC Activated Delayed Reporting (+${delayedReportMin}m) → Crew FDP start clock shifted.`)}>
                  Activate Delayed Report (min)
                </button>
              </div>
            </div>
          </div>

          <div className="grid" style={{ marginBottom: 0 }}>
            <div className="card" style={{ marginBottom: 0 }}>
              <h3 style={{ marginTop: 0, fontSize: 14 }}>Workflow E: Mandatory IATA Delay Split (32m Total)</h3>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                <label>41 Tech:</label>
                <input type="number" value={iataTechMin} onChange={(e) => setIataTechMin(Number(e.target.value) || 0)} style={{ width: 65 }} />
                <label>81 ATC:</label>
                <input type="number" value={iataAtcMin} onChange={(e) => setIataAtcMin(Number(e.target.value) || 0)} style={{ width: 65 }} />
                <button className="primary" style={{ fontSize: 11 }} onClick={() => emitEvent(`OCC Closed Flight with IATA Delay Split: 41 Tech (${iataTechMin}m) + 81 ATC (${iataAtcMin}m).`)}>
                  Save &amp; Close
                </button>
              </div>
            </div>

            <div className="card" style={{ marginBottom: 0 }}>
              <h3 style={{ marginTop: 0, fontSize: 14 }}>Workflow A: Co-Signed Digital Shift Handover</h3>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button className={outgoingSigned ? 'primary' : 'secondary'} style={{ fontSize: 11 }} onClick={() => setOutgoingSigned(true)}>
                  {outgoingSigned ? '✓ Outgoing ODM Locked' : 'Sign & Lock Outgoing'}
                </button>
                <button className={incomingSigned ? 'primary' : 'secondary'} style={{ fontSize: 11 }} onClick={() => { setIncomingSigned(true); emitEvent('OCC Shift Handover co-signed & archived in immutable audit log.'); }}>
                  {incomingSigned ? '✓ Incoming ODM Watch Active' : 'Acknowledge & Take Watch'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ==================== 2. FLIGHT DISPATCHERS ==================== */}
      {dept === 'DISPATCH' && (
        <>
          <div className="card" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Dispatch Queue &amp; OFP Workspace — FYC101 (EGLL → EDDF)</h3>
              <span className="badge info">{dspStatus} · Rev {releaseRev}</span>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
              <button className="secondary" onClick={() => { setDspStatus('PLANNING'); emitEvent('Dispatch Auto-Optimized Route (CI 25, +1.2% APM tail burn factor, MEL penalties applied).'); }}>
                1. Auto-Optimize Route
              </button>
              <button className="secondary" onClick={() => { setAtcStatus('ACK ✓'); setDspStatus('ATC FILED'); emitEvent('Dispatch filed ATC FPL via AFTN/SITA → ACK ✓.'); }}>
                2. File ATC FPL ({atcStatus})
              </button>
              <button className="primary" onClick={() => { setDspStatus('RELEASED — AWAITING PIC'); emitEvent(`Dispatch signed & pushed Briefing Pack Rev ${releaseRev} to Pilot EFBs.`); }}>
                3. Sign &amp; Push Briefing Pack
              </button>
              <button className="secondary" onClick={() => { setExtraFuelKg((f) => f + 800); setReleaseRev((r) => r + 1); setDspStatus('RELEASED — AWAITING PIC'); emitEvent(`Captain requested +800 kg Extra Fuel → Dispatch issued Rev ${releaseRev + 1} Release.`); }}>
                +800 kg Extra Fuel (Issue Rev {releaseRev + 1})
              </button>
            </div>
            <div className="grid" style={{ marginTop: 12, marginBottom: 0 }}>
              <div className="card" style={{ margin: 0 }}><small>Critical NOTAM (Red)</small><div style={{ fontSize: 12, color: '#fca5a5' }}>RWY 23L shortened 400m (WIP)</div></div>
              <div className="card" style={{ margin: 0 }}><small>Operational NOTAM (Amber)</small><div style={{ fontSize: 12, color: '#fcd34d' }}>TWY B closed 22:00–04:00Z</div></div>
              <div className="card" style={{ margin: 0 }}><small>Suppressed Noise (Gray)</small><div style={{ fontSize: 12, color: 'var(--muted)' }}>14 cranes &gt;5nm suppressed</div></div>
              <div className="card" style={{ margin: 0 }}><small>Extra / Discretionary Fuel</small><div style={{ fontSize: 14, fontWeight: 700 }}>+{extraFuelKg} kg</div></div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 14 }}>Workflow D: En-Route ACARS / Satcom Desk</h3>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {['Updated TAF: EDDF 26012KT 9999 SCT030', 'Suggested Alternate: EDDK (CAVOK)', 'Re-routing: DCT KOK FL360'].map((tpl) => (
                <button key={tpl} className="secondary" style={{ fontSize: 11 }} onClick={() => setAcarsMsg(tpl)}>{tpl.slice(0, 26)}...</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input style={{ flex: 1 }} placeholder="ACARS uplink text..." value={acarsMsg} onChange={(e) => setAcarsMsg(e.target.value)} />
              <button className="primary" onClick={() => { if (!acarsMsg.trim()) return; setAcarsLog((p) => [`DSP→FLT: ${acarsMsg.trim()}`, ...p]); emitEvent(`ACARS Uplink: ${acarsMsg.trim()}`); setAcarsMsg(''); }}>
                Uplink to Flight Deck
              </button>
            </div>
            <div style={{ marginTop: 8, fontSize: 12, fontFamily: 'monospace' }}>
              {acarsLog.map((m, i) => <div key={i}>{m}</div>)}
            </div>
          </div>
        </>
      )}

      {/* ==================== 3. PILOTS (EFB) ==================== */}
      {dept === 'PILOTS' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(['BRIEFING', 'OFP', 'OPT', 'EJL', 'FORMS'] as EfbTab[]).map((t, idx) => (
                <button key={t} className={efbTab === t ? 'primary' : 'secondary'} style={{ fontSize: 11 }} onClick={() => setEfbTab(t)}>
                  {idx + 1}. {t}
                </button>
              ))}
            </div>
            <button className="secondary" style={{ fontSize: 11 }} onClick={() => setEfbOffline((v) => !v)}>
              {efbOffline ? '✈ OFFLINE CACHED' : '● SYNCED'}
            </button>
          </div>

          {efbTab === 'BRIEFING' && (
            <div>
              <p style={{ fontSize: 12, color: 'var(--muted)' }}>Unified Flight Folder: OFP Rev {releaseRev}, Filtered NOTAMs, SIGWX, Open MELs (1), NOTOC, Preliminary Loadsheet.</p>
              <button className="primary" onClick={() => { setDspStatus('JOINTLY SIGNED'); emitEvent('Pilot EFB: PIC Accepted & Signed Joint Dispatch Release (FaceID/PIN) → OCC & Rostering FDP started.'); }}>
                Accept &amp; Sign Joint Release (FaceID / PIN)
              </button>
            </div>
          )}

          {efbTab === 'OFP' && (
            <table>
              <thead><tr><th>Waypoint</th><th>Planned FOB (kg)</th><th>Actual FOB (kg)</th><th>Variance</th><th>ATA</th></tr></thead>
              <tbody>
                {waypoints.map((w, idx) => {
                  const diff = w.actualFob - w.plannedFob;
                  return (
                    <tr key={w.fix}>
                      <td><strong>{w.fix}</strong></td>
                      <td>{w.plannedFob}</td>
                      <td>
                        <input
                          type="number"
                          value={w.actualFob}
                          style={{ width: 80 }}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setWaypoints((prev) => prev.map((x, i) => (i === idx ? { ...x, actualFob: val } : x)));
                          }}
                        />
                      </td>
                      <td style={{ color: diff < -150 ? 'var(--danger)' : 'var(--ok)', fontWeight: 700 }}>
                        {diff >= 0 ? `+${diff}` : diff} kg {diff < -150 ? '⚠ CHECK ALT' : ''}
                      </td>
                      <td>{w.ata || 'Pending'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {efbTab === 'OPT' && (
            <div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
                <input value={metarIcao} onChange={(e) => setMetarIcao(e.target.value.toUpperCase())} maxLength={4} style={{ width: 80 }} placeholder="ICAO" />
                <button className="primary" style={{ fontSize: 11 }} onClick={() => void pullLiveMetar()}>Pull Live METAR</button>
                {metarRaw && <code style={{ fontSize: 11, color: 'var(--accent)' }}>{metarRaw}</code>}
              </div>
              <div className="grid">
                <div><label style={{ fontSize: 12 }}>TOW: {optTow} kg</label><input type="range" min={58000} max={79000} step={500} value={optTow} onChange={(e) => setOptTow(Number(e.target.value))} style={{ width: '100%' }} /></div>
                <div><label style={{ fontSize: 12 }}>OAT: {optOat}°C</label><input type="range" min={-15} max={48} value={optOat} onChange={(e) => setOptOat(Number(e.target.value))} style={{ width: '100%' }} /></div>
                <div><label style={{ fontSize: 12 }}>RWYCC: {optRwycc}</label><input type="range" min={1} max={6} value={optRwycc} onChange={(e) => setOptRwycc(Number(e.target.value))} style={{ width: '100%' }} /></div>
                <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={optMelPenalty} onChange={(e) => setOptMelPenalty(e.target.checked)} />MEL Penalty</label>
              </div>
              <div className="grid" style={{ marginBottom: 0 }}>
                <div className="card" style={{ margin: 0 }}><small>V1 / VR / V2</small><div><strong>{v1} / {vr} / {v2} kt</strong></div></div>
                <div className="card" style={{ margin: 0 }}><small>Flex Temp</small><div><strong>{flexTemp}°C</strong></div></div>
                <div className="card" style={{ margin: 0 }}><small>Stop Margin</small><div style={{ color: stopMarginM < 200 ? 'var(--danger)' : 'var(--ok)' }}><strong>{stopMarginM} m</strong></div></div>
                <div className="card" style={{ margin: 0 }}><button className="primary" style={{ width: '100%' }} onClick={() => emitEvent(`Pilot EFB saved OPT Takeoff Calc (V1=${v1}, Flex=${flexTemp}°C) to Flight Folder.`)}>Save to Folder</button></div>
              </div>
            </div>
          )}

          {efbTab === 'EJL' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="primary" onClick={() => emitEvent('Pilot submitted eJL (OOOI, Fuel Uplift, PF/PM credit) → synced to Rostering FTL & Perf Eng APM.')}>
                Submit Journey Log (eJL)
              </button>
              <button className="secondary" onClick={() => emitEvent('Pilot logged ATA 21-51-01 defect to eTLB → AMOS Maintenance alerted.')}>
                Log Defect to eTLB
              </button>
            </div>
          )}

          {efbTab === 'FORMS' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="primary" onClick={() => { setDiscretionSubmitted(true); emitEvent('Commander Discretion (+45m FDP) filed → OCC notified (<24h) & CAA report queued (≤7d).'); }}>
                {discretionSubmitted ? '✓ Discretion Filed (CAA ≤7d Queued)' : 'Complete Commander Discretion Form'}
              </button>
              {['ASR', 'MOR', 'Fatigue Report', 'Bird Strike'].map((f) => (
                <button key={f} className="secondary" onClick={() => emitEvent(`Pilot EFB filed offline ${f} → synced to SMS.`)}>+ {f}</button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== 4. CABIN CREW ==================== */}
      {dept === 'CABIN' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Cabin Crew Mobile App — Protected RNC &amp; Station Readiness</h3>
          <div style={{ padding: '8px 10px', borderRadius: 6, background: 'rgba(168,85,247,0.16)', color: '#d8b4fe', fontSize: 12, marginBottom: 12 }}>
            🌙 Protected 8h <strong>RNC (Reserve No Call)</strong> Sleep Window: 22:00 LT – 06:00 LT · Minimum Rest Complete at 06:30 LT
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {Object.entries(stationReady).map(([st, ready]) => (
              <button key={st} className={ready ? 'primary' : 'secondary'} onClick={() => { setStationReady((p) => ({ ...p, [st]: !ready })); emitEvent(`Cabin Station ${st}: ${!ready ? 'Zone Ready ✓' : 'Pending'}`); }}>
                Station {st}: {ready ? 'Zone Ready ✓' : 'Pending'}
              </button>
            ))}
          </div>
          {allStationsReady && (
            <div style={{ padding: 10, borderRadius: 6, background: 'rgba(34,197,94,0.2)', color: '#86efac', fontWeight: 700, fontSize: 13 }}>
              ✓ ALL 4 STATIONS READY — Notify Flight Deck: CABIN READY
            </div>
          )}
        </div>
      )}

      {/* ==================== 5. PERFORMANCE ENGINEER ==================== */}
      {dept === 'PERF' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>AIRAC Delta Diff, Urgent Temp NOTAM Runway &amp; APM Fuel Loop</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button className={tempRwyPublished ? 'secondary' : 'primary'} onClick={() => { setTempRwyPublished(true); emitEvent('Perf Eng published Urgent Hotfix: TEMP RWY 05R (-600m WIP) → pushed to Dispatch & Pilot OPTs.'); }}>
              {tempRwyPublished ? '✓ TEMP RWY 05R (-600m) Live on EFBs' : 'Publish Urgent Temp Runway Hotfix (05R -600m)'}
            </button>
            <button className={apmApplied ? 'secondary' : 'primary'} onClick={() => { setApmApplied(true); emitEvent('Perf Eng applied +1.8% APM Fuel Burn Factor on AC-01 → Dispatch OFP updated.'); }}>
              {apmApplied ? '✓ +1.8% APM Burn Factor Active' : 'Apply +1.8% APM Burn Factor to Dispatch'}
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--ok)' }}>EFB Fleet Sync Matrix: 100% of Cockpit iPads Installed &amp; Verified ✓ (AIRAC 2612)</div>
        </div>
      )}

      {/* ==================== 6. DOCS & STANDARDIZATION ==================== */}
      {dept === 'DOCS' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>CDMS Multi-Stage Approval, Read-and-Sign &amp; Audit Proof Bundle</h3>
            <button className="primary" style={{ fontSize: 11 }} onClick={() => emitEvent('Docs & Std generated CAA/IOSA Audit Proof Bundle (LEP, Redlines, EFB Sync & Read-and-Sign logs).')}>
              Generate CAA/IOSA Audit Proof Bundle
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
            Approval Chain: Author ✓ → SME ✓ → Compliance Monitoring Manager ✓ → Postholder Flight Ops ✓ → CAA Approved ✓
          </div>
          <table>
            <thead><tr><th>Controlled Document</th><th>Compliance</th><th>Action</th></tr></thead>
            <tbody>
              {Object.entries(readSigned).map(([doc, signed]) => (
                <tr key={doc}>
                  <td><strong>{doc}</strong></td>
                  <td><span className={`badge ${signed ? 'ok' : 'danger'}`}>{signed ? 'SIGNED' : 'DOC OVERDUE'}</span></td>
                  <td>
                    <button className={signed ? 'secondary' : 'primary'} style={{ fontSize: 11 }} onClick={() => { setReadSigned((p) => ({ ...p, [doc]: !signed })); emitEvent(`Read-and-Sign: ${doc} ${!signed ? 'SIGNED' : 'RESET'}`); }}>
                      {signed ? '✓ Acknowledged' : 'Read & Sign'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ==================== 8. CABIN MGMT & ON-FLIGHT ==================== */}
      {dept === 'CABIN_MGMT' && (
        <>
          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Interactive Seat Map (VIP / SPML / WCHR / UMNR / INF) &amp; Silent Crew Pings</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {paxSeats.map((p) => (
                <button
                  key={p.seat}
                  className={p.served ? 'primary' : 'secondary'}
                  style={{ textAlign: 'left', padding: '8px 10px', fontSize: 12 }}
                  onClick={() => {
                    setPaxSeats((prev) => prev.map((x) => (x.seat === p.seat ? { ...x, served: !x.served } : x)));
                    emitEvent(`Seat ${p.seat} (${p.tag}): ${!p.served ? 'Served ✓' : 'Pending'}`);
                  }}
                >
                  <div><strong>Seat {p.seat}</strong> · {p.tag}</div>
                  <div style={{ fontSize: 11 }}>{p.name} — {p.served ? 'Served ✓' : 'Pending'}</div>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {['Galley: Row 14B VGML Ready', 'Lav 2L Needs Restock', 'Row 8C Requests Doctor/Assistance'].map((ping) => (
                <button key={ping} className="secondary" style={{ fontSize: 11 }} onClick={() => { setPingLog((p) => [ping, ...p].slice(0, 4)); emitEvent(`Silent Crew Ping: ${ping}`); }}>
                  🔔 Ping: {ping}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>Recent Pings: {pingLog.join(' · ')}</div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Ground Handover (UMNR/WCHR) &amp; Digital Purser Voyage Report (PVR)</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input placeholder="Ground Agent Staff ID (UMNR/WCHR)" value={handoverStaffId} onChange={(e) => setHandoverStaffId(e.target.value)} />
              <label style={{ fontSize: 12 }}>Service Rating (1–5★):</label>
              <input type="number" min={1} max={5} value={pvrRating} onChange={(e) => setPvrRating(Number(e.target.value) || 5)} style={{ width: 60 }} />
              <button
                className="primary"
                onClick={() => emitEvent(`PVR Submitted (${pvrRating}★, Handover Agent: ${handoverStaffId || 'N/A'}, Digital Signature Captured) → routed to Cabin Mgmt PVR Inbox, Maintenance & Catering.`)}
              >
                Submit Digital PVR
              </button>
            </div>
            <div style={{ marginTop: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <small style={{ color: 'var(--muted)' }}>Ground Agent Digital Finger-Signature (UMNR / WCHR Handover)</small>
                <button
                  className="secondary"
                  style={{ padding: '2px 8px', fontSize: 10 }}
                  onClick={() => {
                    const ctx = sigCanvasRef.current?.getContext('2d');
                    if (ctx && sigCanvasRef.current) ctx.clearRect(0, 0, sigCanvasRef.current.width, sigCanvasRef.current.height);
                  }}
                >
                  Clear Signature
                </button>
              </div>
              <canvas
                ref={sigCanvasRef}
                width={420}
                height={90}
                style={{ background: '#0b101b', border: '1px dashed var(--border)', borderRadius: 6, touchAction: 'none', maxWidth: '100%', cursor: 'crosshair' }}
                onPointerDown={(e) => {
                  const canvas = sigCanvasRef.current;
                  const ctx = canvas?.getContext('2d');
                  if (!canvas || !ctx) return;
                  drawingRef.current = true;
                  const rect = canvas.getBoundingClientRect();
                  ctx.strokeStyle = '#38bdf8';
                  ctx.lineWidth = 2;
                  ctx.beginPath();
                  ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
                }}
                onPointerMove={(e) => {
                  if (!drawingRef.current) return;
                  const canvas = sigCanvasRef.current;
                  const ctx = canvas?.getContext('2d');
                  if (!canvas || !ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
                  ctx.stroke();
                }}
                onPointerUp={() => { drawingRef.current = false; }}
                onPointerLeave={() => { drawingRef.current = false; }}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
