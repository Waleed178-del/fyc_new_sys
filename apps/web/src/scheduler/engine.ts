import {
  DAYS,
  DEFAULT_BRUSHES,
  FLIGHT_SLOTS,
  FtlAuditResult,
  PaintBrush,
  SchedulerCrew,
  SchedulerFlight,
  SchedulerRank,
  SchedulerRole,
  SchedulerState,
  canEditRank,
  createCleanTemplateCrew,
  formatHM,
  parseTimeToMinutes,
} from './types';

export const STORAGE_KEY = 'fyc_monthly_scheduler_v1';

export function loadSchedulerState(): SchedulerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SchedulerState>;
      if (Array.isArray(parsed.crew) && Array.isArray(parsed.flights) && Array.isArray(parsed.brushes)) {
        return {
          role: parsed.role ?? 'MANAGER',
          crew: parsed.crew,
          flights: parsed.flights,
          cellStatus: parsed.cellStatus ?? {},
          brushes: parsed.brushes.length ? parsed.brushes : DEFAULT_BRUSHES,
        };
      }
    }
  } catch {
    // ignore corrupt storage
  }
  return {
    role: 'MANAGER',
    crew: createCleanTemplateCrew(),
    flights: [],
    cellStatus: {},
    brushes: DEFAULT_BRUSHES,
  };
}

export function saveSchedulerState(state: SchedulerState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function getFlightBlockedPairs(flight: SchedulerFlight, crewMap: Map<string, SchedulerCrew>): Array<[string, string]> {
  const ids = Object.values(flight.slots).filter(Boolean) as string[];
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < ids.length; i += 1) {
    const a = crewMap.get(ids[i]);
    if (!a) continue;
    for (let j = i + 1; j < ids.length; j += 1) {
      if (a.blockedWith.includes(ids[j])) {
        const b = crewMap.get(ids[j]);
        pairs.push([a.name, b?.name ?? ids[j]]);
      }
    }
  }
  return pairs;
}

export function auditCrewFtl(
  member: SchedulerCrew,
  flights: SchedulerFlight[],
  cellStatus: Record<number, string> | undefined,
  brushMap: Map<string, PaintBrush>,
  crewMap: Map<string, SchedulerCrew>,
): FtlAuditResult {
  const dailyBlock = new Array<number>(32).fill(0);
  const dailyDuty = new Array<number>(32).fill(0);
  const dailyHasDuty = new Array<boolean>(32).fill(false);
  const intervals: Array<{ start: number; end: number; flightNo: string }> = [];
  const warnings: string[] = [];

  let sbyDays = 0;
  let avlDays = 0;
  let offDays = 0;
  let blockConflicts = 0;

  for (const d of DAYS) {
    const bId = cellStatus?.[d];
    const brush = bId ? brushMap.get(bId) : undefined;
    if (bId === 'SBY') sbyDays += 1;
    if (bId === 'AVL') avlDays += 1;
    if (bId === 'LEGAL_OFF' || bId === 'VAC') offDays += 1;
    if (brush && brush.dutyMinutes > 0) {
      dailyDuty[d] += brush.dutyMinutes;
      dailyHasDuty[d] = true;
    }
  }

  const memberFlights = flights.filter((f) => Object.values(f.slots).includes(member.id));
  for (const f of memberFlights) {
    dailyBlock[f.day] += f.blockMinutes;
    const dutyMin = f.blockMinutes + 75 + 30; // 75m check-in + 30m post-flight
    dailyDuty[f.day] += dutyMin;
    dailyHasDuty[f.day] = true;

    const depMin = (f.day - 1) * 1440 + parseTimeToMinutes(f.dep);
    let arrMin = (f.day - 1) * 1440 + parseTimeToMinutes(f.arr);
    if (arrMin <= depMin) arrMin += 1440;
    intervals.push({ start: depMin - 75, end: arrMin + 30, flightNo: f.flightNo });

    const assignedOthers = Object.values(f.slots).filter((id): id is string => Boolean(id) && id !== member.id);
    for (const otherId of assignedOthers) {
      if (member.blockedWith.includes(otherId)) {
        blockConflicts += 1;
        const otherName = crewMap.get(otherId)?.name ?? otherId;
        warnings.push(`Blocked pair on ${f.flightNo} (Dec ${f.day}) with ${otherName}`);
      }
    }
  }

  intervals.sort((a, b) => a.start - b.start);
  for (let i = 1; i < intervals.length; i += 1) {
    const prev = intervals[i - 1];
    const curr = intervals[i];
    if (curr.start < prev.end) {
      warnings.push(`Overlapping flight duties: ${prev.flightNo} & ${curr.flightNo}`);
    } else if (curr.start - prev.end < 480) {
      warnings.push(`Min 8h rest violation (${formatHM(curr.start - prev.end)}) before ${curr.flightNo}`);
    }
  }

  const block30dMin = dailyBlock.reduce((s, v) => s + v, 0);
  const totalDutyMin = dailyDuty.reduce((s, v) => s + v, 0);

  let peak7dBlockMin = 0;
  let peak7dDutyMin = 0;
  let peak14dDutyMin = 0;
  let peak28dDutyMin = 0;
  let maxConsecDuty = 0;
  let curDuty = 0;
  let maxConsecAvl = 0;
  let curAvl = 0;

  for (let d = 1; d <= 31; d += 1) {
    let b7 = 0;
    let d7 = 0;
    let d14 = 0;
    let d28 = 0;
    for (let k = Math.max(1, d - 6); k <= d; k += 1) {
      b7 += dailyBlock[k];
      d7 += dailyDuty[k];
    }
    for (let k = Math.max(1, d - 13); k <= d; k += 1) d14 += dailyDuty[k];
    for (let k = Math.max(1, d - 27); k <= d; k += 1) d28 += dailyDuty[k];
    peak7dBlockMin = Math.max(peak7dBlockMin, b7);
    peak7dDutyMin = Math.max(peak7dDutyMin, d7);
    peak14dDutyMin = Math.max(peak14dDutyMin, d14);
    peak28dDutyMin = Math.max(peak28dDutyMin, d28);

    if (dailyHasDuty[d]) {
      curDuty += 1;
      maxConsecDuty = Math.max(maxConsecDuty, curDuty);
    } else {
      curDuty = 0;
    }

    if (cellStatus?.[d] === 'AVL') {
      curAvl += 1;
      maxConsecAvl = Math.max(maxConsecAvl, curAvl);
    } else {
      curAvl = 0;
    }
  }

  if (block30dMin > 6000) warnings.push(`30d Block ${formatHM(block30dMin)} > 100:00`);
  if (peak7dBlockMin > 2100) warnings.push(`7d Block ${formatHM(peak7dBlockMin)} > 35:00`);
  if (peak7dDutyMin > 3600) warnings.push(`7d Duty ${formatHM(peak7dDutyMin)} > 60:00`);
  if (peak14dDutyMin > 6600) warnings.push(`14d Duty ${formatHM(peak14dDutyMin)} > 110:00`);
  if (peak28dDutyMin > 11400) warnings.push(`28d Duty ${formatHM(peak28dDutyMin)} > 190:00`);
  if (maxConsecDuty >= 7) warnings.push(`Consecutive duty days (${maxConsecDuty}d ≥ 7d)`);
  if (maxConsecAvl > 5) warnings.push(`Consecutive AVL days (${maxConsecAvl}d > 5d)`);
  if (blockConflicts > 0 && warnings.length === 0) warnings.push(`${blockConflicts} blocked pair conflict(s)`);

  return {
    block30dMin,
    peak7dBlockMin,
    totalDutyMin,
    peak7dDutyMin,
    peak14dDutyMin,
    peak28dDutyMin,
    sbyDays,
    avlDays,
    offDays,
    warnings,
    legal: warnings.length === 0,
  };
}

export function randomizeMonthForRole(state: SchedulerState): {
  flights: SchedulerFlight[];
  cellStatus: Record<string, Record<number, string>>;
  assignedSlots: number;
  sbyAssigned: number;
} {
  const brushMap = new Map(state.brushes.map((b) => [b.id, b]));
  const nextCellStatus: Record<string, Record<number, string>> = {};
  for (const c of state.crew) {
    nextCellStatus[c.id] = { ...(state.cellStatus[c.id] ?? {}) };
    if (canEditRank(state.role, c.rank)) {
      // Clear previous SBY and LEGAL_OFF, keep VAC/SIM
      for (const d of DAYS) {
        if (nextCellStatus[c.id][d] === 'SBY' || nextCellStatus[c.id][d] === 'LEGAL_OFF') {
          delete nextCellStatus[c.id][d];
        }
      }
      // Staggered LEGAL_OFF (1 per 7 days)
      const offset = (c.id.charCodeAt(c.id.length - 1) % 7) + 1;
      for (let d = offset; d <= 31; d += 7) {
        if (!nextCellStatus[c.id][d]) {
          nextCellStatus[c.id][d] = 'LEGAL_OFF';
        }
      }
    }
  }

  const blockTotals = new Map<string, number>();
  const dayBusy = new Map<string, Set<number>>();
  for (const c of state.crew) {
    blockTotals.set(c.id, 0);
    dayBusy.set(c.id, new Set());
  }

  let assignedSlots = 0;
  const nextFlights = state.flights.map((f) => {
    const slots = { ...f.slots };
    for (const s of FLIGHT_SLOTS) {
      if (canEditRank(state.role, s.rank)) {
        delete slots[s.key];
      } else if (slots[s.key]) {
        dayBusy.get(slots[s.key]!)?.add(f.day);
      }
    }

    for (const s of FLIGHT_SLOTS) {
      if (!canEditRank(state.role, s.rank)) continue;
      const assignedIds = Object.values(slots).filter(Boolean) as string[];
      const candidates = state.crew
        .filter((c) => c.rank === s.rank)
        .sort((a, b) => (blockTotals.get(a.id) ?? 0) - (blockTotals.get(b.id) ?? 0));

      const pick = (strict: boolean) =>
        candidates.find((c) => {
          if (assignedIds.includes(c.id)) return false;
          if (dayBusy.get(c.id)?.has(f.day)) return false;
          const bId = nextCellStatus[c.id]?.[f.day];
          if (bId && brushMap.get(bId)?.blocksFlight) return false;
          if (assignedIds.some((oid) => c.blockedWith.includes(oid))) return false;
          if (strict && (blockTotals.get(c.id) ?? 0) + f.blockMinutes > 6000) return false;
          return true;
        });

      const chosen = pick(true) ?? pick(false);
      if (chosen) {
        slots[s.key] = chosen.id;
        assignedIds.push(chosen.id);
        dayBusy.get(chosen.id)?.add(f.day);
        blockTotals.set(chosen.id, (blockTotals.get(chosen.id) ?? 0) + f.blockMinutes);
        assignedSlots += 1;
      }
    }
    return { ...f, slots };
  });

  // Daily SBY quotas: 1 CPT, 1 FO, 1 PUR, 2 CC
  const quotas: Array<{ rank: SchedulerRank; count: number }> = [
    { rank: 'CPT', count: 1 },
    { rank: 'FO', count: 1 },
    { rank: 'PUR', count: 1 },
    { rank: 'CC', count: 2 },
  ];
  const sbyCounts = new Map<string, number>();
  let sbyAssigned = 0;

  for (const d of DAYS) {
    for (const q of quotas) {
      if (!canEditRank(state.role, q.rank)) continue;
      const avail = state.crew
        .filter((c) => c.rank === q.rank && !dayBusy.get(c.id)?.has(d) && !nextCellStatus[c.id]?.[d])
        .sort((a, b) => (sbyCounts.get(a.id) ?? 0) - (sbyCounts.get(b.id) ?? 0));
      for (let k = 0; k < Math.min(q.count, avail.length); k += 1) {
        const chosen = avail[k];
        nextCellStatus[chosen.id][d] = 'SBY';
        sbyCounts.set(chosen.id, (sbyCounts.get(chosen.id) ?? 0) + 1);
        sbyAssigned += 1;
      }
    }
  }

  return { flights: nextFlights, cellStatus: nextCellStatus, assignedSlots, sbyAssigned };
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportReport(
  kind: 'matrix' | 'ftl' | 'standby' | 'blocks' | 'json',
  state: SchedulerState,
  audits: Map<string, FtlAuditResult>,
): void {
  if (kind === 'json') {
    downloadTextFile('roster_api_payload.json', JSON.stringify(state, null, 2), 'application/json');
    return;
  }
  if (kind === 'matrix') {
    const header = ['Code', 'Name', 'Rank', ...DAYS.map((d) => `Dec ${d}`), 'Block30d', 'DutyTotal', 'SBY', 'OFF', 'FTL'].join(',');
    const rows = state.crew.map((c) => {
      const a = audits.get(c.id)!;
      const cells = DAYS.map((d) => {
        const flt = state.flights.find((f) => f.day === d && Object.values(f.slots).includes(c.id));
        const bId = state.cellStatus[c.id]?.[d];
        return flt ? flt.flightNo : bId ?? '';
      });
      return [c.code, `"${c.name}"`, c.rank, ...cells, formatHM(a.block30dMin), formatHM(a.totalDutyMin), a.sbyDays, a.offDays, a.legal ? 'OK' : `WARN(${a.warnings.length})`].join(',');
    });
    downloadTextFile('monthly_roster_matrix.csv', [header, ...rows].join('\n'));
    return;
  }
  if (kind === 'ftl') {
    const header = 'Code,Name,Rank,Block30d,Peak7dBlock,TotalDuty,Peak7dDuty,Peak14dDuty,Peak28dDuty,SBY,AVL,OFF,Legal,Warnings';
    const rows = state.crew.map((c) => {
      const a = audits.get(c.id)!;
      return [
        c.code, `"${c.name}"`, c.rank, formatHM(a.block30dMin), formatHM(a.peak7dBlockMin),
        formatHM(a.totalDutyMin), formatHM(a.peak7dDutyMin), formatHM(a.peak14dDutyMin), formatHM(a.peak28dDutyMin),
        a.sbyDays, a.avlDays, a.offDays, a.legal ? 'YES' : 'NO', `"${a.warnings.join('; ')}"`,
      ].join(',');
    });
    downloadTextFile('ftl_duty_audit.csv', [header, ...rows].join('\n'));
    return;
  }
  if (kind === 'standby') {
    const header = 'Day,CPT_SBY,FO_SBY,PUR_SBY,CC_SBY,AVL_Reserve';
    const rows = DAYS.map((d) => {
      const by = (rank: SchedulerRank) =>
        state.crew.filter((c) => c.rank === rank && state.cellStatus[c.id]?.[d] === 'SBY').map((c) => c.code).join(' ');
      const avl = state.crew.filter((c) => state.cellStatus[c.id]?.[d] === 'AVL').map((c) => c.code).join(' ');
      return [`Dec ${d}`, `"${by('CPT')}"`, `"${by('FO')}"`, `"${by('PUR')}"`, `"${by('CC')}"`, `"${avl}"`].join(',');
    });
    downloadTextFile('standby_reserve_schedule.csv', [header, ...rows].join('\n'));
    return;
  }
  if (kind === 'blocks') {
    const seen = new Set<string>();
    const rows: string[] = ['CrewA_Code,CrewA_Name,CrewB_Code,CrewB_Name'];
    const map = new Map(state.crew.map((c) => [c.id, c]));
    for (const c of state.crew) {
      for (const otherId of c.blockedWith) {
        const key = [c.id, otherId].sort().join('::');
        if (seen.has(key)) continue;
        seen.add(key);
        const o = map.get(otherId);
        if (o) rows.push(`${c.code},"${c.name}",${o.code},"${o.name}"`);
      }
    }
    downloadTextFile('block_list_audit.csv', rows.join('\n'));
  }
}
