export type SchedulerRole = 'MANAGER' | 'FLIGHT_OFFICER' | 'CABIN_OFFICER';
export type SchedulerRank = 'CPT' | 'FO' | 'PUR' | 'CC';
export type FlightSlotKey = 'CPT' | 'FO' | 'PUR' | 'CC1' | 'CC2' | 'CC3';

export interface PaintBrush {
  id: string;
  label: string;
  tag: string;
  bg: string;
  text: 'white' | 'dark';
  blocksFlight: boolean;
  dutyMinutes: number;
}

export interface SchedulerCrew {
  id: string;
  code: string;
  name: string;
  rank: SchedulerRank;
  blockedWith: string[];
}

export interface SchedulerFlight {
  id: string;
  day: number; // 1..31
  aircraft: string;
  flightNo: string;
  route: string;
  dep: string; // HH:MM
  arr: string; // HH:MM
  blockMinutes: number;
  slots: Partial<Record<FlightSlotKey, string>>;
}

export interface FtlAuditResult {
  block30dMin: number;
  peak7dBlockMin: number;
  totalDutyMin: number;
  peak7dDutyMin: number;
  peak14dDutyMin: number;
  peak28dDutyMin: number;
  sbyDays: number;
  avlDays: number;
  offDays: number;
  warnings: string[];
  legal: boolean;
}

export interface SchedulerState {
  role: SchedulerRole;
  crew: SchedulerCrew[];
  flights: SchedulerFlight[];
  cellStatus: Record<string, Record<number, string>>; // crewId -> day -> brushId
  brushes: PaintBrush[];
}

export const DAYS_IN_MONTH = 31;
export const DAYS = Array.from({ length: DAYS_IN_MONTH }, (_, i) => i + 1);

export const FLIGHT_SLOTS: Array<{ key: FlightSlotKey; rank: SchedulerRank; label: string }> = [
  { key: 'CPT', rank: 'CPT', label: 'Captain (CPT)' },
  { key: 'FO', rank: 'FO', label: 'First Officer (FO)' },
  { key: 'PUR', rank: 'PUR', label: 'Purser (PUR)' },
  { key: 'CC1', rank: 'CC', label: 'Cabin Crew 1 (CC1)' },
  { key: 'CC2', rank: 'CC', label: 'Cabin Crew 2 (CC2)' },
  { key: 'CC3', rank: 'CC', label: 'Cabin Crew 3 (CC3)' },
];

export const DEFAULT_BRUSHES: PaintBrush[] = [
  { id: 'SBY', label: 'Standby (12h)', tag: 'SBY', bg: '#0284c7', text: 'white', blocksFlight: true, dutyMinutes: 180 },
  { id: 'AVL', label: 'Available Reserve (24h)', tag: 'AVL', bg: '#16a34a', text: 'white', blocksFlight: true, dutyMinutes: 0 },
  { id: 'LEGAL_OFF', label: 'Legal Day Off', tag: 'OFF', bg: '#475569', text: 'white', blocksFlight: true, dutyMinutes: 0 },
  { id: 'VAC', label: 'Vacation / N/A', tag: 'VAC', bg: '#9333ea', text: 'white', blocksFlight: true, dutyMinutes: 0 },
  { id: 'MERGED', label: 'Merged Flight', tag: 'MRG', bg: '#0ea5e9', text: 'white', blocksFlight: false, dutyMinutes: 0 },
  { id: 'CANCELLED', label: 'Cancelled Flight', tag: 'CNX', bg: '#dc2626', text: 'white', blocksFlight: false, dutyMinutes: 0 },
  { id: 'SIM', label: 'Simulator Check', tag: 'SIM', bg: '#d97706', text: 'white', blocksFlight: true, dutyMinutes: 240 },
  { id: 'LAYOVER', label: 'Layover / Nightstop', tag: 'LAY', bg: '#14b8a6', text: 'dark', blocksFlight: false, dutyMinutes: 0 },
];

export function canEditRank(role: SchedulerRole, rank: SchedulerRank): boolean {
  if (role === 'MANAGER') return true;
  if (role === 'FLIGHT_OFFICER') return rank === 'CPT' || rank === 'FO';
  return rank === 'PUR' || rank === 'CC';
}

export function canEditFlights(role: SchedulerRole): boolean {
  return role === 'MANAGER' || role === 'FLIGHT_OFFICER';
}

export function canManageBrushes(role: SchedulerRole): boolean {
  return role === 'MANAGER' || role === 'CABIN_OFFICER';
}

export function createCleanTemplateCrew(): SchedulerCrew[] {
  const list: SchedulerCrew[] = [];
  const addGroup = (rank: SchedulerRank, prefix: string, title: string, count: number) => {
    for (let i = 1; i <= count; i += 1) {
      const num = String(i).padStart(2, '0');
      list.push({
        id: `${rank.toLowerCase()}-${num}`,
        code: `${prefix}${num}`,
        name: `${title} ${num}`,
        rank,
        blockedWith: [],
      });
    }
  };
  addGroup('CPT', 'C', 'Captain', 8);
  addGroup('FO', 'F', 'First Officer', 8);
  addGroup('PUR', 'P', 'Purser', 10);
  addGroup('CC', 'K', 'Cabin Crew', 24);
  return list;
}

export function generateDemoFlights(): SchedulerFlight[] {
  const routes = [
    { aircraft: 'A320-01', flightNo: 'FYC101/102', route: 'HUB-DXB-HUB', dep: '07:30', arr: '14:15', blockMinutes: 315 },
    { aircraft: 'A320-02', flightNo: 'FYC203/204', route: 'HUB-CAI-HUB', dep: '09:00', arr: '14:30', blockMinutes: 250 },
    { aircraft: 'A320-03', flightNo: 'FYC305/306', route: 'HUB-IST-HUB', dep: '11:15', arr: '17:00', blockMinutes: 270 },
    { aircraft: 'A320-01', flightNo: 'FYC407/408', route: 'HUB-RUH-HUB', dep: '16:00', arr: '21:30', blockMinutes: 255 },
  ];
  const out: SchedulerFlight[] = [];
  for (let day = 1; day <= 31; day += 1) {
    const count = day % 3 === 0 ? 2 : 1;
    for (let j = 0; j < count; j += 1) {
      const tpl = routes[(day + j) % routes.length];
      out.push({
        id: `demo-${day}-${j + 1}`,
        day,
        aircraft: tpl.aircraft,
        flightNo: tpl.flightNo,
        route: tpl.route,
        dep: tpl.dep,
        arr: tpl.arr,
        blockMinutes: tpl.blockMinutes,
        slots: {},
      });
    }
  }
  return out;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number(n) || 0);
  return h * 60 + m;
}

export function estimateBlockMinutes(dep: string, arr: string): number {
  const d = parseTimeToMinutes(dep);
  let a = parseTimeToMinutes(arr);
  if (a <= d) a += 24 * 60;
  return Math.max(30, a - d - 60);
}

export function formatHM(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}
