import {
  Aircraft,
  CharterQuote,
  ChecklistStatus,
  CrewMember,
  FlightLeg,
  McpAuditEntry,
  MelItem,
  UserRole,
  WebhookSubscription,
  calculateLeonProTier,
  evaluateFtlCompliance,
} from '@fyc/shared';

export interface WingmanPoolState {
  monthlyLimitTokens: number;
  usedTokens: number;
  nonTrainingPolicy: true;
}

export class AviationLedger {
  public fleet: Aircraft[] = [];
  public flights: FlightLeg[] = [];
  public crew: CrewMember[] = [];
  public melItems: MelItem[] = [];
  public quotes: CharterQuote[] = [];
  public webhooks: WebhookSubscription[] = [];
  public mcpAuditLog: McpAuditEntry[] = [];
  public wingmanPool: WingmanPoolState = {
    monthlyLimitTokens: 3_000_000,
    usedTokens: 142_500,
    nonTrainingPolicy: true,
  };

  constructor() {
    this.seed();
  }

  private seed() {
    const rawFleet = [
      { id: 'ac-1', registration: 'N550FY', icaoType: 'GLF5', model: 'Gulfstream G550', mtowLbs: 91000, status: 'ACTIVE' as const, homeBase: 'KTEB', activeMelCount: 1, nextCheckHours: 42 },
      { id: 'ac-2', registration: 'OE-FYA', icaoType: 'C56X', model: 'Cessna Citation XLS+', mtowLbs: 20200, status: 'ACTIVE' as const, homeBase: 'LOWW', activeMelCount: 0, nextCheckHours: 118 },
      { id: 'ac-3', registration: 'G-FYCB', icaoType: 'A320', model: 'Airbus A320neo (ACMI)', mtowLbs: 174165, status: 'ACTIVE' as const, homeBase: 'EGLL', activeMelCount: 2, nextCheckHours: 19 },
      { id: 'ac-4', registration: '9H-FYD', icaoType: 'GLEX', model: 'Bombardier Global 6500', mtowLbs: 99500, status: 'MAINTENANCE' as const, homeBase: 'LMML', activeMelCount: 1, nextCheckHours: 0 },
    ];

    this.fleet = rawFleet.map((ac) => {
      const pricing = calculateLeonProTier(ac.mtowLbs);
      return { ...ac, ...pricing };
    });

    this.crew = [
      { id: 'cr-1', code: 'CPT-MK', name: 'Capt. Marcus Vance', rank: 'CPT', baseIcao: 'EGLL', aircraftRatings: ['A320', 'GLF5'], fdpHoursLast24h: 4.5, maxFdpHours: 13, flightHoursLast28d: 62, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: false, status: 'AVAILABLE' },
      { id: 'cr-2', code: 'FO-SL', name: 'FO Sara Lindqvist', rank: 'FO', baseIcao: 'EGLL', aircraftRatings: ['A320'], fdpHoursLast24h: 3.0, maxFdpHours: 13, flightHoursLast28d: 54, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: false, status: 'AVAILABLE' },
      { id: 'cr-3', code: 'CPT-AH', name: 'Capt. Ahmed Hassan', rank: 'CPT', baseIcao: 'KTEB', aircraftRatings: ['GLF5', 'GLEX'], fdpHoursLast24h: 11.2, maxFdpHours: 13, flightHoursLast28d: 88, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: true, status: 'ON_DUTY' },
      { id: 'cr-4', code: 'FO-ER', name: 'FO Elena Rossi', rank: 'FO', baseIcao: 'LOWW', aircraftRatings: ['C56X', 'GLF5'], fdpHoursLast24h: 0, maxFdpHours: 13, flightHoursLast28d: 41, maxFlightHours28d: 100, restRemainingHours: 9.5, currencyExpiringSoon: false, status: 'REST' },
    ];

    const now = new Date();
    const isoOffset = (hours: number) => new Date(now.getTime() + hours * 3600_000).toISOString();

    this.flights = [
      {
        id: 'flt-101',
        flightNumber: 'FYC101',
        aircraftId: 'ac-3',
        registration: 'G-FYCB',
        departureIcao: 'EGLL',
        arrivalIcao: 'EDDF',
        stdUtc: isoOffset(1),
        staUtc: isoOffset(2.5),
        status: 'SCHEDULED',
        flightType: 'ACMI',
        paxCount: 162,
        captainId: 'cr-1',
        firstOfficerId: 'cr-2',
        checklists: [
          { id: 'chk-1', label: 'Eurocontrol Slot Confirmed', category: 'PERMITS', status: 'COMPLETED', updatedBy: 'OPS_DISPATCH', updatedAt: isoOffset(-1) },
          { id: 'chk-2', label: 'ForeFlight OFP & Fuel Release', category: 'FUEL', status: 'IN_PROGRESS', updatedBy: 'OPS_DISPATCH', updatedAt: isoOffset(-0.5) },
          { id: 'chk-3', label: 'EDDF Ground Handling Confirmed', category: 'HANDLING', status: 'PENDING', updatedBy: 'SYSTEM', updatedAt: isoOffset(-2) },
        ],
        movementMessages: ['MVT FYC101/15.GFYCB.LHR ETD1400'],
        idempotencyKey: 'seed-fyc101',
        version: 1,
      },
      {
        id: 'flt-204',
        flightNumber: 'FYC204',
        aircraftId: 'ac-1',
        registration: 'N550FY',
        departureIcao: 'KTEB',
        arrivalIcao: 'LSGG',
        stdUtc: isoOffset(3),
        staUtc: isoOffset(10.5),
        status: 'DELAYED',
        flightType: 'CHARTER',
        paxCount: 9,
        captainId: 'cr-3',
        checklists: [
          { id: 'chk-4', label: 'NAT Track & Overflight Permits', category: 'PERMITS', status: 'COMPLETED', updatedBy: 'OPS_DISPATCH', updatedAt: isoOffset(-2) },
          { id: 'chk-5', label: 'VIP Catering & Passenger Manifest', category: 'SALES', status: 'COMPLETED', updatedBy: 'SALES', updatedAt: isoOffset(-1) },
          { id: 'chk-6', label: 'MEL 21-51-01 Operational Procedure Brief', category: 'OPS', status: 'BLOCKED', updatedBy: 'MAINTENANCE', updatedAt: isoOffset(-0.3) },
        ],
        movementMessages: ['DLA FYC204/15.N550FY.TEB SI MEL CHECK'],
        idempotencyKey: 'seed-fyc204',
        version: 1,
      },
      {
        id: 'flt-309',
        flightNumber: 'FYC309',
        aircraftId: 'ac-2',
        registration: 'OE-FYA',
        departureIcao: 'LOWW',
        arrivalIcao: 'LFMN',
        stdUtc: isoOffset(-1),
        staUtc: isoOffset(0.8),
        status: 'EN_ROUTE',
        flightType: 'CHARTER',
        paxCount: 6,
        checklists: [
          { id: 'chk-7', label: 'Flight Watch Active', category: 'OPS', status: 'COMPLETED', updatedBy: 'OPS_DISPATCH', updatedAt: isoOffset(-1) },
        ],
        movementMessages: ['MVT FYC309/15.OEFYA.VIE AD1140/1152 EA1325 NCE'],
        idempotencyKey: 'seed-fyc309',
        version: 1,
      },
    ];

    this.melItems = [
      { id: 'mel-1', aircraftId: 'ac-1', registration: 'N550FY', ataChapter: '21-51-01', category: 'C', description: 'Pack 2 Secondary Temp Sensor Inop', dueDateUtc: isoOffset(120), status: 'OPEN' },
      { id: 'mel-2', aircraftId: 'ac-3', registration: 'G-FYCB', ataChapter: '34-43-02', category: 'B', description: 'Weather Radar Predictive Windshear Advisory', dueDateUtc: isoOffset(48), status: 'DEFERRED' },
      { id: 'mel-3', aircraftId: 'ac-3', registration: 'G-FYCB', ataChapter: '25-20-04', category: 'D', description: 'Row 14B Reading Light Inop', dueDateUtc: isoOffset(1400), status: 'OPEN' },
    ];

    this.quotes = [
      { id: 'qt-1', reference: 'AVN-88412', clientName: 'Helvetia Capital', aircraftId: 'ac-1', route: 'KTEB -> LSGG', departureDateUtc: isoOffset(3), priceEur: 84500, taxEur: 4225, avinodeSynced: true, status: 'ACCEPTED' },
      { id: 'qt-2', reference: 'AVN-88499', clientName: 'Vanguard Media', aircraftId: 'ac-2', route: 'LOWW -> LFMN -> EGGW', departureDateUtc: isoOffset(26), priceEur: 28900, taxEur: 1445, avinodeSynced: true, status: 'SENT' },
    ];

    this.webhooks = [
      { id: 'wh-1', name: 'AMOS MRO Airworthiness Sync', targetUrl: 'https://mro.internal/webhooks/fyc', events: ['mel.updated', 'flight.arrived'], active: true, lastDeliveryStatus: 200, lastDeliveredAt: isoOffset(-0.2) },
      { id: 'wh-2', name: 'BI Data Warehouse Mirror', targetUrl: 'https://warehouse.internal/ingest/ops', events: ['flight.upserted', 'checklist.updated', 'crew.rostered'], active: true, lastDeliveryStatus: 200, lastDeliveredAt: isoOffset(-0.1) },
    ];
  }

  public upsertFlightLeg(input: {
    id?: string;
    flightNumber: string;
    aircraftId: string;
    departureIcao: string;
    arrivalIcao: string;
    stdUtc: string;
    staUtc: string;
    flightType?: FlightLeg['flightType'];
    paxCount?: number;
    status?: FlightLeg['status'];
    idempotencyKey?: string;
    expectedVersion?: number;
  }): { flight: FlightLeg; action: 'CREATED' | 'UPDATED' | 'IDEMPOTENT_REPLAY' } {
    if (input.idempotencyKey) {
      const existingByKey = this.flights.find((f) => f.idempotencyKey === input.idempotencyKey);
      if (existingByKey) {
        return { flight: existingByKey, action: 'IDEMPOTENT_REPLAY' };
      }
    }

    const aircraft = this.fleet.find((a) => a.id === input.aircraftId);
    if (!aircraft) {
      throw new Error(`Aircraft ${input.aircraftId} not found`);
    }

    if (input.id) {
      const idx = this.flights.findIndex((f) => f.id === input.id);
      if (idx === -1) {
        throw new Error(`Flight ${input.id} not found for update`);
      }
      const current = this.flights[idx];
      if (input.expectedVersion !== undefined && current.version !== input.expectedVersion) {
        throw new Error(`Version conflict on flight ${input.id}: expected ${input.expectedVersion}, actual ${current.version}`);
      }
      const updated: FlightLeg = {
        ...current,
        flightNumber: input.flightNumber,
        aircraftId: aircraft.id,
        registration: aircraft.registration,
        departureIcao: input.departureIcao.toUpperCase(),
        arrivalIcao: input.arrivalIcao.toUpperCase(),
        stdUtc: input.stdUtc,
        staUtc: input.staUtc,
        flightType: input.flightType ?? current.flightType,
        paxCount: input.paxCount ?? current.paxCount,
        status: input.status ?? current.status,
        idempotencyKey: input.idempotencyKey ?? current.idempotencyKey,
        version: current.version + 1,
      };
      this.flights[idx] = updated;
      return { flight: updated, action: 'UPDATED' };
    }

    const created: FlightLeg = {
      id: `flt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      flightNumber: input.flightNumber,
      aircraftId: aircraft.id,
      registration: aircraft.registration,
      departureIcao: input.departureIcao.toUpperCase(),
      arrivalIcao: input.arrivalIcao.toUpperCase(),
      stdUtc: input.stdUtc,
      staUtc: input.staUtc,
      status: input.status ?? 'SCHEDULED',
      flightType: input.flightType ?? 'CHARTER',
      paxCount: input.paxCount ?? 0,
      checklists: [
        { id: `chk-${Date.now()}`, label: 'OPS Dispatch Release', category: 'OPS', status: 'PENDING', updatedBy: 'SYSTEM', updatedAt: new Date().toISOString() },
      ],
      movementMessages: [],
      idempotencyKey: input.idempotencyKey,
      version: 1,
    };
    this.flights.push(created);
    return { flight: created, action: 'CREATED' };
  }

  public updateChecklistItem(flightId: string, itemId: string, status: ChecklistStatus, actor: string): FlightLeg {
    const flight = this.flights.find((f) => f.id === flightId);
    if (!flight) throw new Error(`Flight ${flightId} not found`);
    const item = flight.checklists.find((c) => c.id === itemId);
    if (!item) throw new Error(`Checklist item ${itemId} not found`);
    item.status = status;
    item.updatedBy = actor;
    item.updatedAt = new Date().toISOString();
    flight.version += 1;
    return flight;
  }

  public autoRosterFlight(flightId: string): { flight: FlightLeg; assignedCaptain?: string; assignedFo?: string; warnings: string[] } {
    const flight = this.flights.find((f) => f.id === flightId);
    if (!flight) throw new Error(`Flight ${flightId} not found`);
    const aircraft = this.fleet.find((a) => a.id === flight.aircraftId);
    if (!aircraft) throw new Error(`Aircraft ${flight.aircraftId} not found`);

    const durationHours = Math.max(
      1,
      (new Date(flight.staUtc).getTime() - new Date(flight.stdUtc).getTime()) / 3600_000,
    );
    const warnings: string[] = [];

    const findBest = (rank: 'CPT' | 'FO') =>
      this.crew.find((c) => {
        if (c.rank !== rank) return false;
        if (!c.aircraftRatings.includes(aircraft.icaoType)) return false;
        const ftl = evaluateFtlCompliance(c, durationHours);
        return ftl.compliant;
      });

    const cpt = findBest('CPT');
    const fo = findBest('FO');

    if (cpt) {
      flight.captainId = cpt.id;
    } else {
      warnings.push(`No FTL-compliant CPT rated on ${aircraft.icaoType} for ${durationHours.toFixed(1)}h leg`);
    }

    if (fo) {
      flight.firstOfficerId = fo.id;
    } else {
      warnings.push(`No FTL-compliant FO rated on ${aircraft.icaoType} for ${durationHours.toFixed(1)}h leg`);
    }

    flight.version += 1;
    return { flight, assignedCaptain: cpt?.name, assignedFo: fo?.name, warnings };
  }

  public ingestSsimMessage(rawMessage: string): { parsedCount: number; flights: FlightLeg[] } {
    // Supports simplified ASM/SSM/SSIM lines: "ASM FYC410 ac-2 LOWW EGLL 2026-12-16T08:00:00Z 2026-12-16T10:30:00Z"
    const lines = rawMessage
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));

    const createdOrUpdated: FlightLeg[] = [];
    for (const line of lines) {
      const parts = line.split(/\s+/);
      if (parts.length < 7) continue;
      const [msgType, flightNumber, aircraftId, dep, arr, stdUtc, staUtc] = parts;
      if (!['ASM', 'SSM', 'SSIM'].includes(msgType.toUpperCase())) continue;
      const res = this.upsertFlightLeg({
        flightNumber,
        aircraftId,
        departureIcao: dep,
        arrivalIcao: arr,
        stdUtc,
        staUtc,
        flightType: 'AIRLINE',
        idempotencyKey: `${msgType.toUpperCase()}-${flightNumber}-${stdUtc}`,
      });
      createdOrUpdated.push(res.flight);
    }
    return { parsedCount: createdOrUpdated.length, flights: createdOrUpdated };
  }

  public runExternalSolverRecovery(): {
    solver: string;
    evaluatedDelayedFlights: number;
    recommendations: Array<{ flightId: string; flightNumber: string; action: string }>;
  } {
    const delayed = this.flights.filter((f) => f.status === 'DELAYED');
    const recommendations = delayed.map((f) => ({
      flightId: f.id,
      flightNumber: f.flightNumber,
      action: `Swap standby crew & clear blocking MEL/checklist items for ${f.registration} (${f.departureIcao}->${f.arrivalIcao})`,
    }));
    return {
      solver: 'FYC-IROPS-MILP-v1 (Deterministic External Hook)',
      evaluatedDelayedFlights: delayed.length,
      recommendations,
    };
  }

  public exportWarehouseSnapshot() {
    return {
      exportedAtUtc: new Date().toISOString(),
      schemaVersion: '1.0',
      counts: {
        fleet: this.fleet.length,
        flights: this.flights.length,
        crew: this.crew.length,
        melItems: this.melItems.length,
        quotes: this.quotes.length,
        mcpAuditEntries: this.mcpAuditLog.length,
      },
      monthlyFleetLicenseEur: this.fleet.reduce((sum, a) => sum + a.monthlyLicenseEur, 0),
    };
  }

  public recordMcpAudit(entry: Omit<McpAuditEntry, 'id' | 'timestamp'>): McpAuditEntry {
    const full: McpAuditEntry = {
      id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.mcpAuditLog.unshift(full);
    return full;
  }

  public consumeWingmanTokens(tokens: number) {
    this.wingmanPool.usedTokens = Math.min(this.wingmanPool.monthlyLimitTokens, this.wingmanPool.usedTokens + tokens);
  }
}

export const ledger = new AviationLedger();
