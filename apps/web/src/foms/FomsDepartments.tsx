import React, { useState } from 'react';

type DeptKey = 'OCC' | 'DISPATCH' | 'PILOTS' | 'CABIN' | 'PERF' | 'DOCS' | 'CABIN_MGMT';

interface FomsDepartmentsProps {
  onOpenRostering: () => void;
}

export function FomsDepartments({ onOpenRostering }: FomsDepartmentsProps) {
  const [dept, setDept] = useState<DeptKey>('OCC');
  const [eventBus, setEventBus] = useState<string[]>([
    '22:25Z [EVENT BUS] OCC → Dispatch/EFB: FYC101 (G-FYCB) OOOI OUT 22:18Z synced.',
    '22:22Z [EVENT BUS] Perf Eng → EFB Fleet: AIRAC 2612 + MEL 21-51-01 penalty package v4.2 published.',
  ]);

  const emitEvent = (msg: string) => {
    const ts = new Date().toISOString().slice(11, 16) + 'Z';
    setEventBus((prev) => [`${ts} [EVENT BUS] ${msg}`, ...prev].slice(0, 8));
  };

  // 1. OCC State
  const [erpActive, setErpActive] = useState(false);
  const [turnaround, setTurnaround] = useState<Record<string, boolean>>({
    Deplaning: true,
    Cleaning: true,
    Catering: true,
    Fueling: false,
    Baggage: false,
    Boarding: false,
    Loadsheet: false,
    'Doors Closed': false,
  });
  const [handoverNote, setHandoverNote] = useState('');
  const [handoverLog, setHandoverLog] = useState<string[]>([
    'AOG Watch: 9H-FYD in LMML C-Check; release est. 06:00Z.',
    'Curfew Alert: FYC204 (KTEB→LSGG) approaching LSGG 23:00L night curfew.',
  ]);

  // 2. Dispatch State
  const [dispatcherSigned, setDispatcherSigned] = useState(true);
  const [picSigned, setPicSigned] = useState(false);
  const [acarsMsg, setAcarsMsg] = useState('');
  const [acarsLog, setAcarsLog] = useState<string[]>([
    'DSP→FLT FYC309: UPDATED WIND 280/65 FL380, LFMN METAR CAVOK.',
  ]);

  // 3. Pilots (EFB) OPT Calculator State
  const [optTow, setOptTow] = useState(72500);
  const [optOat, setOptOat] = useState(24);
  const [optRwycc, setOptRwycc] = useState(5);
  const [optMelPenalty, setOptMelPenalty] = useState(false);
  const v1 = Math.round(128 + (optTow - 65000) / 800 - (6 - optRwycc) * 2);
  const vr = v1 + 5;
  const v2 = vr + 8;
  const flexTemp = Math.max(optOat, Math.round(58 - (optTow - 65000) / 1000 - (optMelPenalty ? 6 : 0)));
  const stopMarginM = Math.max(80, Math.round(620 - (optTow - 65000) / 40 - (6 - optRwycc) * 55 - (optMelPenalty ? 180 : 0)));

  // 4. Cabin Crew Checklists
  const [cabinChecks, setCabinChecks] = useState<Record<string, boolean>>({
    'L1/R1 Fire Extinguishers & PBE Sealed': true,
    'L2/R2 Oxygen Bottles & Life Vests Verified': true,
    'AED / EMK Medical Kit Seals Intact': true,
    'Galley & Lavatory Security Search Signed': false,
  });

  // 6. Docs & Standardization Read-and-Sign
  const [readSigned, setReadSigned] = useState<Record<string, boolean>>({
    'OM-A Rev 14 (FTL & Discretion)': true,
    'FCB-2026-19 Winter De-Icing Holdover': false,
    'MEL Rev 08 (A320neo Pack 2)': false,
  });

  // 8. Cabin Management & On-Flight Tasks + Seat Map
  const [phaseTasks, setPhaseTasks] = useState<Record<string, boolean>>({
    '1. Pre-Flight: Equipment seals & catering count verified': true,
    '2. Boarding: Exit-row briefing & UMNR/VIP seating verified': true,
    '3. Before Takeoff: Doors armed & cross-checked (L1/R1/L2/R2)': false,
    '4. In-Flight: SPML & VIP meal service completed': false,
    '5. Pre-Landing: Duty-free bar sealed & cabin secure to Flight Deck': false,
    '6. Post-Flight: Doors disarmed & Purser Voyage Report (PVR) filed': false,
  });
  const [paxSeats, setPaxSeats] = useState([
    { seat: '1A', name: 'VIP Guest', tag: 'VIP', served: true },
    { seat: '2C', name: 'A. Mansour', tag: 'SPML (VGML)', served: false },
    { seat: '4F', name: 'E. Novak', tag: 'WCHR', served: false },
    { seat: '12A', name: 'J. Doe (9y)', tag: 'UMNR', served: true },
    { seat: '15D', name: 'M. Silva', tag: 'MEDA', served: false },
  ]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Department Sub-Navigation */}
      <div className="card" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>Flight Operations Management System (FOMS) — All 8 Departments</h2>
            <small style={{ color: 'var(--muted)' }}>
              Unified RBAC · Real-Time Event Bus · Immutable Audit Trail · Offline EFB Sync · ICAO / EASA / GACA / SCARS
            </small>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
      </div>

      {/* Live Event Bus Bar */}
      <div className="card" style={{ marginBottom: 0, padding: '8px 12px', background: 'rgba(56,189,248,0.06)' }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', marginBottom: 4 }}>REAL-TIME EVENT BUS (SINGLE SOURCE OF TRUTH)</div>
        <div style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {eventBus.slice(0, 3).map((e, i) => <div key={i}>{e}</div>)}
        </div>
      </div>

      {/* 1. OCC */}
      {dept === 'OCC' && (
        <>
          <div className="grid" style={{ marginBottom: 0 }}>
            <div className="card" style={{ marginBottom: 0 }}>
              <small style={{ color: 'var(--muted)' }}>OTP-15 (Network)</small>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--ok)' }}>91.4%</div>
              <small style={{ color: 'var(--muted)' }}>IATA Delay Codes Active</small>
            </div>
            <div className="card" style={{ marginBottom: 0 }}>
              <small style={{ color: 'var(--muted)' }}>Active IROPs / Curfew Alerts</small>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--warn)' }}>1</div>
              <small style={{ color: 'var(--muted)' }}>FYC204 LSGG Curfew Watch</small>
            </div>
            <div className="card" style={{ marginBottom: 0 }}>
              <small style={{ color: 'var(--muted)' }}>OOOI Live Watch</small>
              <div style={{ fontSize: 22, fontWeight: 700 }}>3 ACARS</div>
              <small style={{ color: 'var(--accent)' }}>OUT / OFF / ON / IN Synced</small>
            </div>
            <div className="card" style={{ marginBottom: 0, borderColor: erpActive ? 'var(--danger)' : undefined }}>
              <small style={{ color: 'var(--muted)' }}>Emergency Response Plan (ERP)</small>
              <div style={{ marginTop: 6 }}>
                <button
                  className="primary"
                  style={{ background: erpActive ? 'var(--danger)' : '#991b1b', color: '#fff', width: '100%' }}
                  onClick={() => {
                    const next = !erpActive;
                    setErpActive(next);
                    emitEvent(next ? 'OCC TRIGGERED ERP: Crisis log opened & flight records locked.' : 'OCC stood down ERP drill.');
                  }}
                >
                  {erpActive ? '⛔ ERP ACTIVE (Stand Down)' : 'Trigger ERP Drill'}
                </button>
              </div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Turnaround Milestone Monitor — FYC101 (G-FYCB · EGLL)</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {Object.entries(turnaround).map(([step, done]) => (
                <button
                  key={step}
                  className={done ? 'primary' : 'secondary'}
                  style={{ fontSize: 12 }}
                  onClick={() => {
                    setTurnaround((p) => ({ ...p, [step]: !done }));
                    emitEvent(`OCC Turnaround FYC101: ${step} marked ${!done ? 'DONE' : 'PENDING'}.`);
                  }}
                >
                  {done ? '✓ ' : '○ '}{step}
                </button>
              ))}
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Digital OCC Shift Handover Log</h3>
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              <input
                style={{ flex: 1 }}
                placeholder="Add shift handover watch item (AOG, MEL, CTOT, SBY callout)..."
                value={handoverNote}
                onChange={(e) => setHandoverNote(e.target.value)}
              />
              <button
                className="primary"
                onClick={() => {
                  if (!handoverNote.trim()) return;
                  setHandoverLog((p) => [handoverNote.trim(), ...p]);
                  emitEvent(`OCC Shift Handover updated: ${handoverNote.trim()}`);
                  setHandoverNote('');
                }}
              >
                Log Item
              </button>
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {handoverLog.map((item, i) => <li key={i} style={{ marginBottom: 4 }}>{item}</li>)}
            </ul>
          </div>
        </>
      )}

      {/* 2. FLIGHT DISPATCHERS */}
      {dept === 'DISPATCH' && (
        <>
          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>OFP / Fuel Policy &amp; Digital Joint Dispatch Release — FYC101 (EGLL → EDDF)</h3>
            <div className="grid">
              <div className="card" style={{ margin: 0 }}><small>Cost Index / ETOPS</small><div><strong>CI 25 · Non-ETOPS</strong></div></div>
              <div className="card" style={{ margin: 0 }}><small>Trip + Cont (5%) + Alt</small><div><strong>4,820 kg</strong></div></div>
              <div className="card" style={{ margin: 0 }}><small>ATC FPL Status (AFTN)</small><div><span className="badge ok">ACK · SLOT OK</span></div></div>
              <div className="card" style={{ margin: 0 }}><small>Overflight Permits</small><div><span className="badge ok">UK / BE / DE VALID</span></div></div>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10 }}>
              <button className={dispatcherSigned ? 'primary' : 'secondary'} onClick={() => { setDispatcherSigned(!dispatcherSigned); emitEvent('Dispatch: Joint Release Dispatcher signature toggled.'); }}>
                {dispatcherSigned ? '✓ Dispatcher Signed' : 'Sign as Dispatcher'}
              </button>
              <button className={picSigned ? 'primary' : 'secondary'} onClick={() => { setPicSigned(!picSigned); emitEvent('Pilots EFB: PIC Joint Release acceptance toggled.'); }}>
                {picSigned ? '✓ PIC Signed (Released)' : 'Awaiting PIC EFB Sign-Off'}
              </button>
              {dispatcherSigned && picSigned && <span className="badge ok">JOINT RELEASE LOCKED</span>}
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>En-Route ACARS / Satcom Desk</h3>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <input style={{ flex: 1 }} placeholder="Send ACARS uplink to cockpit..." value={acarsMsg} onChange={(e) => setAcarsMsg(e.target.value)} />
              <button
                className="primary"
                onClick={() => {
                  if (!acarsMsg.trim()) return;
                  setAcarsLog((p) => [`DSP→FLT: ${acarsMsg.trim()}`, ...p]);
                  emitEvent(`ACARS Uplink sent: ${acarsMsg.trim()}`);
                  setAcarsMsg('');
                }}
              >
                Uplink ACARS
              </button>
            </div>
            {acarsLog.map((m, i) => <div key={i} style={{ fontSize: 12, fontFamily: 'monospace', padding: '3px 0' }}>{m}</div>)}
          </div>
        </>
      )}

      {/* 3. PILOTS (EFB) */}
      {dept === 'PILOTS' && (
        <>
          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Onboard Performance Tool (OPT) — Takeoff Calculator (A320neo)</h3>
            <div className="grid">
              <div>
                <label style={{ fontSize: 12, color: 'var(--muted)' }}>TOW (kg): {optTow}</label>
                <input type="range" min={58000} max={79000} step={500} value={optTow} onChange={(e) => setOptTow(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: 'var(--muted)' }}>OAT (°C): {optOat}°C</label>
                <input type="range" min={-15} max={48} value={optOat} onChange={(e) => setOptOat(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: 'var(--muted)' }}>GRF RWYCC (1–6): {optRwycc}</label>
                <input type="range" min={1} max={6} value={optRwycc} onChange={(e) => setOptRwycc(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <input type="checkbox" checked={optMelPenalty} onChange={(e) => setOptMelPenalty(e.target.checked)} />
                Apply MEL Anti-Skid / Pack Penalty
              </label>
            </div>
            <div className="grid" style={{ marginBottom: 0 }}>
              <div className="card" style={{ margin: 0 }}><small>V1 / VR / V2</small><div><strong>{v1} / {vr} / {v2} kt</strong></div></div>
              <div className="card" style={{ margin: 0 }}><small>Flex / Assumed Temp</small><div><strong>{flexTemp}°C</strong></div></div>
              <div className="card" style={{ margin: 0 }}><small>Stop Margin</small><div style={{ color: stopMarginM < 200 ? 'var(--danger)' : 'var(--ok)' }}><strong>{stopMarginM} m</strong></div></div>
              <div className="card" style={{ margin: 0 }}><small>eJL / eTLB Sync</small><div><span className="badge ok">OFFLINE READY</span></div></div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Commander&apos;s Discretion &amp; One-Tap Safety Reports</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {['Commander Discretion (FDP Ext)', 'Air Safety Report (ASR)', 'Mandatory Occurrence (MOR)', 'Fatigue Report', 'Bird Strike / Laser'].map((r) => (
                <button key={r} className="secondary" onClick={() => emitEvent(`Pilots EFB filed: ${r} → synced to OCC & SMS.`)}>
                  + File {r}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* 4. CABIN CREW */}
      {dept === 'CABIN' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Pre-Flight Cabin Safety &amp; Security Checklists (L1/R1/L2/R2/Galley)</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {Object.entries(cabinChecks).map(([label, done]) => (
              <label key={label} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={done}
                  onChange={() => {
                    setCabinChecks((p) => ({ ...p, [label]: !done }));
                    emitEvent(`Cabin Crew Checklist: "${label}" ${!done ? 'SIGNED' : 'UNCHECKED'}.`);
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
            <button className="primary" onClick={() => emitEvent('Cabin Defect logged → synced to Pilot eTLB & AMOS Maintenance.')}>
              + Log Cabin Defect (Sync to eTLB)
            </button>
            <button className="secondary" onClick={() => emitEvent('In-Flight Medical / MedLink report filed to SMS.')}>
              + Medical / Incident Report
            </button>
          </div>
        </div>
      )}

      {/* 5. AIRCRAFT PERFORMANCE ENGINEER */}
      {dept === 'PERF' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>AIRAC Runway Database, MEL Penalty Builder &amp; APM Fuel Degradation</h3>
          <table>
            <thead>
              <tr><th>Tail</th><th>DOW / DOI</th><th>Fuel Burn Bias (APM)</th><th>Active MEL Penalty</th><th>EFB Package</th></tr>
            </thead>
            <tbody>
              <tr><td>G-FYCB (A320neo)</td><td>44,320 kg / 52.4</td><td>+1.2% vs OEM</td><td>WXR Advisory (0 kg)</td><td><span className="badge ok">AIRAC 2612 v4.2</span></td></tr>
              <tr><td>N550FY (G550)</td><td>21,850 kg / 41.1</td><td>+0.6% vs OEM</td><td>Pack 2 Inop (-350 kg)</td><td><span className="badge ok">AIRAC 2612 v4.2</span></td></tr>
              <tr><td>OE-FYA (C56X)</td><td>5,720 kg / 28.0</td><td>-0.2% vs OEM</td><td>None</td><td><span className="badge warn">Pending EFB Sync</span></td></tr>
            </tbody>
          </table>
          <div style={{ marginTop: 10 }}>
            <button className="primary" onClick={() => emitEvent('Perf Eng pushed AIRAC 2612 + APM Fuel Bias factors to Dispatch OFP & all Pilot EFBs.')}>
              Publish EFB Data Package &amp; Dispatch Burn Factors
            </button>
          </div>
        </div>
      )}

      {/* 6. DOCUMENTATION & STANDARDIZATION */}
      {dept === 'DOCS' && (
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Controlled Document Management (CDMS) &amp; Read-and-Sign Compliance</h3>
          <table>
            <thead>
              <tr><th>Manual / Bulletin</th><th>Regulatory Mapping</th><th>EFB Sync</th><th>Read-and-Sign</th></tr>
            </thead>
            <tbody>
              {Object.entries(readSigned).map(([doc, signed]) => (
                <tr key={doc}>
                  <td><strong>{doc}</strong></td>
                  <td>ICAO Annex 6 · EASA Air Ops · IOSA</td>
                  <td><span className="badge ok">100% Fleet Synced</span></td>
                  <td>
                    <button
                      className={signed ? 'secondary' : 'primary'}
                      style={{ fontSize: 11 }}
                      onClick={() => {
                        setReadSigned((p) => ({ ...p, [doc]: !signed }));
                        emitEvent(`Docs & Std Read-and-Sign: ${doc} ${!signed ? 'ACKNOWLEDGED' : 'RESET'}.`);
                      }}
                    >
                      {signed ? '✓ Acknowledged' : 'Sign & Acknowledge'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 8. CABIN CREW MANAGEMENT & ON-FLIGHT TASK MANAGEMENT */}
      {dept === 'CABIN_MGMT' && (
        <>
          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Part B: 6-Phase On-Flight Digital Task Board (Purser / SCCM)</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {Object.entries(phaseTasks).map(([task, done]) => (
                <label key={task} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={() => {
                      setPhaseTasks((p) => ({ ...p, [task]: !done }));
                      emitEvent(`On-Flight Task Board: "${task}" ${!done ? 'COMPLETED' : 'REOPENED'}.`);
                    }}
                  />
                  {task}
                </label>
              ))}
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Interactive Passenger Seat Map &amp; SSR / VIP Service Tracker</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {paxSeats.map((p) => (
                <button
                  key={p.seat}
                  className={p.served ? 'primary' : 'secondary'}
                  style={{ textAlign: 'left', padding: '8px 10px', fontSize: 12 }}
                  onClick={() => {
                    setPaxSeats((prev) => prev.map((x) => (x.seat === p.seat ? { ...x, served: !x.served } : x)));
                    emitEvent(`Cabin Seat ${p.seat} (${p.tag}): marked ${!p.served ? 'SERVED / ASSISTED' : 'PENDING'}.`);
                  }}
                >
                  <div><strong>Seat {p.seat}</strong> · {p.tag}</div>
                  <div style={{ fontSize: 11 }}>{p.name} — {p.served ? '✓ Served' : '○ Pending'}</div>
                </button>
              ))}
            </div>
            <div style={{ marginTop: 12 }}>
              <button className="primary" onClick={() => emitEvent('Purser Voyage Report (PVR) submitted → synced to Cabin Mgmt, Catering & Ground Ops.')}>
                Submit Digital Purser Voyage Report (PVR)
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
