export type UserRole = 'OPS_DISPATCH' | 'CREW_PLANNER' | 'SALES' | 'MAINTENANCE' | 'ADMIN' | 'READONLY_AUDITOR';

export type AircraftTier = 'LIGHT_UNDER_50K' | 'MID_50K_110K' | 'HEAVY_OVER_110K';

export interface Aircraft {
  id: string;
  registration: string;
  icaoType: string;
  model: string;
  mtowLbs: number;
  tier: AircraftTier;
  monthlyLicenseEur: number;
  status: 'ACTIVE' | 'AOG' | 'MAINTENANCE';
  homeBase: string;
  activeMelCount: number;
  nextCheckHours: number;
}

export type ChecklistStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED';

export interface OpsChecklistItem {
  id: string;
  label: string;
  category: 'OPS' | 'SALES' | 'HANDLING' | 'PERMITS' | 'FUEL';
  status: ChecklistStatus;
  updatedBy: string;
  updatedAt: string;
}

export interface FlightLeg {
  id: string;
  flightNumber: string;
  aircraftId: string;
  registration: string;
  departureIcao: string;
  arrivalIcao: string;
  stdUtc: string; // Scheduled Time of Departure ISO
  staUtc: string; // Scheduled Time of Arrival ISO
  etdUtc?: string;
  etaUtc?: string;
  status: 'SCHEDULED' | 'EN_ROUTE' | 'ARRIVED' | 'DELAYED' | 'CANCELLED';
  flightType: 'CHARTER' | 'AIRLINE' | 'ACMI' | 'FERRY';
  paxCount: number;
  captainId?: string;
  firstOfficerId?: string;
  checklists: OpsChecklistItem[];
  movementMessages: string[];
  idempotencyKey?: string;
  version: number;
}

export interface CrewMember {
  id: string;
  code: string;
  name: string;
  rank: 'CPT' | 'FO' | 'FA';
  baseIcao: string;
  aircraftRatings: string[];
  fdpHoursLast24h: number;
  maxFdpHours: number;
  flightHoursLast28d: number;
  maxFlightHours28d: number;
  restRemainingHours: number;
  currencyExpiringSoon: boolean;
  status: 'AVAILABLE' | 'ON_DUTY' | 'REST' | 'OFF';
}

export interface MelItem {
  id: string;
  aircraftId: string;
  registration: string;
  ataChapter: string;
  category: 'A' | 'B' | 'C' | 'D';
  description: string;
  dueDateUtc: string;
  status: 'OPEN' | 'DEFERRED' | 'CLEARED';
}

export interface CharterQuote {
  id: string;
  reference: string;
  clientName: string;
  aircraftId: string;
  route: string;
  departureDateUtc: string;
  priceEur: number;
  taxEur: number;
  avinodeSynced: boolean;
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'EXPIRED';
}

export interface WebhookSubscription {
  id: string;
  name: string;
  targetUrl: string;
  events: string[];
  active: boolean;
  lastDeliveryStatus?: number;
  lastDeliveredAt?: string;
}

export interface McpAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  toolName: string;
  mode: 'SANDBOX' | 'PRODUCTION';
  action: 'READ' | 'WRITE';
  allowed: boolean;
  reason: string;
  idempotencyKey?: string;
}

export interface CrewPerDiemSummary {
  crewId: string;
  code: string;
  name: string;
  rank: CrewMember['rank'];
  baseIcao: string;
  dutyDays: number;
  dailyRateEur: number;
  totalAllowanceEur: number;
  currency: 'EUR';
}

export interface OwnerBoardEntry {
  aircraftId: string;
  registration: string;
  model: string;
  tier: AircraftTier;
  status: Aircraft['status'];
  flightCount: number;
  utilizationHours: number;
  charterRevenueEur: number;
  monthlyLicenseEur: number;
  netOwnerContributionEur: number;
}

export type ReportWizardType = 'ops' | 'crew' | 'fleet' | 'sales';

export function calculateLeonProTier(mtowLbs: number): { tier: AircraftTier; monthlyLicenseEur: number } {
  if (mtowLbs < 50000) {
    return { tier: 'LIGHT_UNDER_50K', monthlyLicenseEur: 350 };
  }
  if (mtowLbs <= 110000) {
    return { tier: 'MID_50K_110K', monthlyLicenseEur: 535 };
  }
  return { tier: 'HEAVY_OVER_110K', monthlyLicenseEur: 929 };
}

export function evaluateFtlCompliance(crew: CrewMember, plannedFlightHours: number): {
  compliant: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (crew.fdpHoursLast24h + plannedFlightHours > crew.maxFdpHours) {
    reasons.push(`Exceeds max FDP (${(crew.fdpHoursLast24h + plannedFlightHours).toFixed(1)}h > ${crew.maxFdpHours}h)`);
  }
  if (crew.flightHoursLast28d + plannedFlightHours > crew.maxFlightHours28d) {
    reasons.push(`Exceeds 28-day flight time limit (${(crew.flightHoursLast28d + plannedFlightHours).toFixed(1)}h > ${crew.maxFlightHours28d}h)`);
  }
  if (crew.status === 'REST' && crew.restRemainingHours > 0) {
    reasons.push(`Crew in mandatory rest (${crew.restRemainingHours}h remaining)`);
  }
  return { compliant: reasons.length === 0, reasons };
}
