// functions/entry.ts
import { onRequest } from "firebase-functions/v2/https";

// apps/api/src/index.ts
import express from "express";
import cors from "cors";

// packages/shared/dist/index.js
function calculateLeonProTier(mtowLbs) {
  if (mtowLbs < 5e4) {
    return { tier: "LIGHT_UNDER_50K", monthlyLicenseEur: 350 };
  }
  if (mtowLbs <= 11e4) {
    return { tier: "MID_50K_110K", monthlyLicenseEur: 535 };
  }
  return { tier: "HEAVY_OVER_110K", monthlyLicenseEur: 929 };
}
function evaluateFtlCompliance(crew, plannedFlightHours) {
  const reasons = [];
  if (crew.fdpHoursLast24h + plannedFlightHours > crew.maxFdpHours) {
    reasons.push(`Exceeds max FDP (${(crew.fdpHoursLast24h + plannedFlightHours).toFixed(1)}h > ${crew.maxFdpHours}h)`);
  }
  if (crew.flightHoursLast28d + plannedFlightHours > crew.maxFlightHours28d) {
    reasons.push(`Exceeds 28-day flight time limit (${(crew.flightHoursLast28d + plannedFlightHours).toFixed(1)}h > ${crew.maxFlightHours28d}h)`);
  }
  if (crew.status === "REST" && crew.restRemainingHours > 0) {
    reasons.push(`Crew in mandatory rest (${crew.restRemainingHours}h remaining)`);
  }
  return { compliant: reasons.length === 0, reasons };
}

// apps/api/src/store/ledger.ts
var AviationLedger = class {
  fleet = [];
  flights = [];
  crew = [];
  melItems = [];
  quotes = [];
  webhooks = [];
  mcpAuditLog = [];
  wingmanPool = {
    monthlyLimitTokens: 3e6,
    usedTokens: 142500,
    nonTrainingPolicy: true
  };
  constructor() {
    this.seed();
  }
  seed() {
    const rawFleet = [
      { id: "ac-1", registration: "N550FY", icaoType: "GLF5", model: "Gulfstream G550", mtowLbs: 91e3, status: "ACTIVE", homeBase: "KTEB", activeMelCount: 1, nextCheckHours: 42 },
      { id: "ac-2", registration: "OE-FYA", icaoType: "C56X", model: "Cessna Citation XLS+", mtowLbs: 20200, status: "ACTIVE", homeBase: "LOWW", activeMelCount: 0, nextCheckHours: 118 },
      { id: "ac-3", registration: "G-FYCB", icaoType: "A320", model: "Airbus A320neo (ACMI)", mtowLbs: 174165, status: "ACTIVE", homeBase: "EGLL", activeMelCount: 2, nextCheckHours: 19 },
      { id: "ac-4", registration: "9H-FYD", icaoType: "GLEX", model: "Bombardier Global 6500", mtowLbs: 99500, status: "MAINTENANCE", homeBase: "LMML", activeMelCount: 1, nextCheckHours: 0 }
    ];
    this.fleet = rawFleet.map((ac) => {
      const pricing = calculateLeonProTier(ac.mtowLbs);
      return { ...ac, ...pricing };
    });
    this.crew = [
      { id: "cr-1", code: "CPT-MK", name: "Capt. Marcus Vance", rank: "CPT", baseIcao: "EGLL", aircraftRatings: ["A320", "GLF5"], fdpHoursLast24h: 4.5, maxFdpHours: 13, flightHoursLast28d: 62, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: false, status: "AVAILABLE" },
      { id: "cr-2", code: "FO-SL", name: "FO Sara Lindqvist", rank: "FO", baseIcao: "EGLL", aircraftRatings: ["A320"], fdpHoursLast24h: 3, maxFdpHours: 13, flightHoursLast28d: 54, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: false, status: "AVAILABLE" },
      { id: "cr-3", code: "CPT-AH", name: "Capt. Ahmed Hassan", rank: "CPT", baseIcao: "KTEB", aircraftRatings: ["GLF5", "GLEX"], fdpHoursLast24h: 11.2, maxFdpHours: 13, flightHoursLast28d: 88, maxFlightHours28d: 100, restRemainingHours: 0, currencyExpiringSoon: true, status: "ON_DUTY" },
      { id: "cr-4", code: "FO-ER", name: "FO Elena Rossi", rank: "FO", baseIcao: "LOWW", aircraftRatings: ["C56X", "GLF5"], fdpHoursLast24h: 0, maxFdpHours: 13, flightHoursLast28d: 41, maxFlightHours28d: 100, restRemainingHours: 9.5, currencyExpiringSoon: false, status: "REST" }
    ];
    const now = /* @__PURE__ */ new Date();
    const isoOffset = (hours) => new Date(now.getTime() + hours * 36e5).toISOString();
    this.flights = [
      {
        id: "flt-101",
        flightNumber: "FYC101",
        aircraftId: "ac-3",
        registration: "G-FYCB",
        departureIcao: "EGLL",
        arrivalIcao: "EDDF",
        stdUtc: isoOffset(1),
        staUtc: isoOffset(2.5),
        status: "SCHEDULED",
        flightType: "ACMI",
        paxCount: 162,
        captainId: "cr-1",
        firstOfficerId: "cr-2",
        checklists: [
          { id: "chk-1", label: "Eurocontrol Slot Confirmed", category: "PERMITS", status: "COMPLETED", updatedBy: "OPS_DISPATCH", updatedAt: isoOffset(-1) },
          { id: "chk-2", label: "ForeFlight OFP & Fuel Release", category: "FUEL", status: "IN_PROGRESS", updatedBy: "OPS_DISPATCH", updatedAt: isoOffset(-0.5) },
          { id: "chk-3", label: "EDDF Ground Handling Confirmed", category: "HANDLING", status: "PENDING", updatedBy: "SYSTEM", updatedAt: isoOffset(-2) }
        ],
        movementMessages: ["MVT FYC101/15.GFYCB.LHR ETD1400"],
        idempotencyKey: "seed-fyc101",
        version: 1
      },
      {
        id: "flt-204",
        flightNumber: "FYC204",
        aircraftId: "ac-1",
        registration: "N550FY",
        departureIcao: "KTEB",
        arrivalIcao: "LSGG",
        stdUtc: isoOffset(3),
        staUtc: isoOffset(10.5),
        status: "DELAYED",
        flightType: "CHARTER",
        paxCount: 9,
        captainId: "cr-3",
        checklists: [
          { id: "chk-4", label: "NAT Track & Overflight Permits", category: "PERMITS", status: "COMPLETED", updatedBy: "OPS_DISPATCH", updatedAt: isoOffset(-2) },
          { id: "chk-5", label: "VIP Catering & Passenger Manifest", category: "SALES", status: "COMPLETED", updatedBy: "SALES", updatedAt: isoOffset(-1) },
          { id: "chk-6", label: "MEL 21-51-01 Operational Procedure Brief", category: "OPS", status: "BLOCKED", updatedBy: "MAINTENANCE", updatedAt: isoOffset(-0.3) }
        ],
        movementMessages: ["DLA FYC204/15.N550FY.TEB SI MEL CHECK"],
        idempotencyKey: "seed-fyc204",
        version: 1
      },
      {
        id: "flt-309",
        flightNumber: "FYC309",
        aircraftId: "ac-2",
        registration: "OE-FYA",
        departureIcao: "LOWW",
        arrivalIcao: "LFMN",
        stdUtc: isoOffset(-1),
        staUtc: isoOffset(0.8),
        status: "EN_ROUTE",
        flightType: "CHARTER",
        paxCount: 6,
        checklists: [
          { id: "chk-7", label: "Flight Watch Active", category: "OPS", status: "COMPLETED", updatedBy: "OPS_DISPATCH", updatedAt: isoOffset(-1) }
        ],
        movementMessages: ["MVT FYC309/15.OEFYA.VIE AD1140/1152 EA1325 NCE"],
        idempotencyKey: "seed-fyc309",
        version: 1
      }
    ];
    this.melItems = [
      { id: "mel-1", aircraftId: "ac-1", registration: "N550FY", ataChapter: "21-51-01", category: "C", description: "Pack 2 Secondary Temp Sensor Inop", dueDateUtc: isoOffset(120), status: "OPEN" },
      { id: "mel-2", aircraftId: "ac-3", registration: "G-FYCB", ataChapter: "34-43-02", category: "B", description: "Weather Radar Predictive Windshear Advisory", dueDateUtc: isoOffset(48), status: "DEFERRED" },
      { id: "mel-3", aircraftId: "ac-3", registration: "G-FYCB", ataChapter: "25-20-04", category: "D", description: "Row 14B Reading Light Inop", dueDateUtc: isoOffset(1400), status: "OPEN" }
    ];
    this.quotes = [
      { id: "qt-1", reference: "AVN-88412", clientName: "Helvetia Capital", aircraftId: "ac-1", route: "KTEB -> LSGG", departureDateUtc: isoOffset(3), priceEur: 84500, taxEur: 4225, avinodeSynced: true, status: "ACCEPTED" },
      { id: "qt-2", reference: "AVN-88499", clientName: "Vanguard Media", aircraftId: "ac-2", route: "LOWW -> LFMN -> EGGW", departureDateUtc: isoOffset(26), priceEur: 28900, taxEur: 1445, avinodeSynced: true, status: "SENT" }
    ];
    this.webhooks = [
      { id: "wh-1", name: "AMOS MRO Airworthiness Sync", targetUrl: "https://mro.internal/webhooks/fyc", events: ["mel.updated", "flight.arrived"], active: true, lastDeliveryStatus: 200, lastDeliveredAt: isoOffset(-0.2) },
      { id: "wh-2", name: "BI Data Warehouse Mirror", targetUrl: "https://warehouse.internal/ingest/ops", events: ["flight.upserted", "checklist.updated", "crew.rostered"], active: true, lastDeliveryStatus: 200, lastDeliveredAt: isoOffset(-0.1) }
    ];
  }
  upsertFlightLeg(input) {
    if (input.idempotencyKey) {
      const existingByKey = this.flights.find((f) => f.idempotencyKey === input.idempotencyKey);
      if (existingByKey) {
        return { flight: existingByKey, action: "IDEMPOTENT_REPLAY" };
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
      if (input.expectedVersion !== void 0 && current.version !== input.expectedVersion) {
        throw new Error(`Version conflict on flight ${input.id}: expected ${input.expectedVersion}, actual ${current.version}`);
      }
      const updated = {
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
        version: current.version + 1
      };
      this.flights[idx] = updated;
      return { flight: updated, action: "UPDATED" };
    }
    const created = {
      id: `flt-${Date.now()}-${Math.floor(Math.random() * 1e3)}`,
      flightNumber: input.flightNumber,
      aircraftId: aircraft.id,
      registration: aircraft.registration,
      departureIcao: input.departureIcao.toUpperCase(),
      arrivalIcao: input.arrivalIcao.toUpperCase(),
      stdUtc: input.stdUtc,
      staUtc: input.staUtc,
      status: input.status ?? "SCHEDULED",
      flightType: input.flightType ?? "CHARTER",
      paxCount: input.paxCount ?? 0,
      checklists: [
        { id: `chk-${Date.now()}`, label: "OPS Dispatch Release", category: "OPS", status: "PENDING", updatedBy: "SYSTEM", updatedAt: (/* @__PURE__ */ new Date()).toISOString() }
      ],
      movementMessages: [],
      idempotencyKey: input.idempotencyKey,
      version: 1
    };
    this.flights.push(created);
    return { flight: created, action: "CREATED" };
  }
  updateChecklistItem(flightId, itemId, status, actor) {
    const flight = this.flights.find((f) => f.id === flightId);
    if (!flight) throw new Error(`Flight ${flightId} not found`);
    const item = flight.checklists.find((c) => c.id === itemId);
    if (!item) throw new Error(`Checklist item ${itemId} not found`);
    item.status = status;
    item.updatedBy = actor;
    item.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    flight.version += 1;
    return flight;
  }
  autoRosterFlight(flightId) {
    const flight = this.flights.find((f) => f.id === flightId);
    if (!flight) throw new Error(`Flight ${flightId} not found`);
    const aircraft = this.fleet.find((a) => a.id === flight.aircraftId);
    if (!aircraft) throw new Error(`Aircraft ${flight.aircraftId} not found`);
    const durationHours = Math.max(
      1,
      (new Date(flight.staUtc).getTime() - new Date(flight.stdUtc).getTime()) / 36e5
    );
    const warnings = [];
    const findBest = (rank) => this.crew.find((c) => {
      if (c.rank !== rank) return false;
      if (!c.aircraftRatings.includes(aircraft.icaoType)) return false;
      const ftl = evaluateFtlCompliance(c, durationHours);
      return ftl.compliant;
    });
    const cpt = findBest("CPT");
    const fo = findBest("FO");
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
  ingestSsimMessage(rawMessage) {
    const lines = rawMessage.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
    const createdOrUpdated = [];
    for (const line of lines) {
      const parts = line.split(/\s+/);
      if (parts.length < 7) continue;
      const [msgType, flightNumber, aircraftId, dep, arr, stdUtc, staUtc] = parts;
      if (!["ASM", "SSM", "SSIM"].includes(msgType.toUpperCase())) continue;
      const res = this.upsertFlightLeg({
        flightNumber,
        aircraftId,
        departureIcao: dep,
        arrivalIcao: arr,
        stdUtc,
        staUtc,
        flightType: "AIRLINE",
        idempotencyKey: `${msgType.toUpperCase()}-${flightNumber}-${stdUtc}`
      });
      createdOrUpdated.push(res.flight);
    }
    return { parsedCount: createdOrUpdated.length, flights: createdOrUpdated };
  }
  runExternalSolverRecovery() {
    const delayed = this.flights.filter((f) => f.status === "DELAYED");
    const recommendations = delayed.map((f) => ({
      flightId: f.id,
      flightNumber: f.flightNumber,
      action: `Swap standby crew & clear blocking MEL/checklist items for ${f.registration} (${f.departureIcao}->${f.arrivalIcao})`
    }));
    return {
      solver: "FYC-IROPS-MILP-v1 (Deterministic External Hook)",
      evaluatedDelayedFlights: delayed.length,
      recommendations
    };
  }
  exportWarehouseSnapshot() {
    return {
      exportedAtUtc: (/* @__PURE__ */ new Date()).toISOString(),
      schemaVersion: "1.0",
      counts: {
        fleet: this.fleet.length,
        flights: this.flights.length,
        crew: this.crew.length,
        melItems: this.melItems.length,
        quotes: this.quotes.length,
        mcpAuditEntries: this.mcpAuditLog.length
      },
      monthlyFleetLicenseEur: this.fleet.reduce((sum, a) => sum + a.monthlyLicenseEur, 0)
    };
  }
  recordMcpAudit(entry) {
    const full = {
      id: `aud-${Date.now()}-${Math.floor(Math.random() * 1e3)}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      ...entry
    };
    this.mcpAuditLog.unshift(full);
    return full;
  }
  consumeWingmanTokens(tokens) {
    this.wingmanPool.usedTokens = Math.min(this.wingmanPool.monthlyLimitTokens, this.wingmanPool.usedTokens + tokens);
  }
  addMovementMessage(flightId, message) {
    const flight = this.flights.find((f) => f.id === flightId);
    if (!flight) throw new Error(`Flight ${flightId} not found`);
    const trimmed = message.trim();
    if (!trimmed) throw new Error("Movement message cannot be empty");
    flight.movementMessages.push(trimmed);
    const upper = trimmed.toUpperCase();
    if (/\bDLA\b/.test(upper)) {
      flight.status = "DELAYED";
    } else if (/\bAD\d{4}\b/.test(upper) || /\bAD\b/.test(upper)) {
      flight.status = "EN_ROUTE";
    }
    flight.version += 1;
    return flight;
  }
  getCrewPerDiems() {
    const rateByRank = {
      CPT: 110,
      FO: 90,
      FA: 75
    };
    const perDiems = this.crew.map((member) => {
      const assignedLegs = this.flights.filter(
        (f) => f.captainId === member.id || f.firstOfficerId === member.id
      ).length;
      const dutyDays = Math.max(1, Math.ceil(member.flightHoursLast28d / 8) + assignedLegs);
      const dailyRateEur = rateByRank[member.rank];
      return {
        crewId: member.id,
        code: member.code,
        name: member.name,
        rank: member.rank,
        baseIcao: member.baseIcao,
        dutyDays,
        dailyRateEur,
        totalAllowanceEur: dutyDays * dailyRateEur,
        currency: "EUR"
      };
    });
    const totalEur = perDiems.reduce((sum, item) => sum + item.totalAllowanceEur, 0);
    return { perDiems, totalEur };
  }
  tradeCrewDuty(flightId, role, newCrewId) {
    const flight = this.flights.find((f) => f.id === flightId);
    if (!flight) throw new Error(`Flight ${flightId} not found`);
    const aircraft = this.fleet.find((a) => a.id === flight.aircraftId);
    if (!aircraft) throw new Error(`Aircraft ${flight.aircraftId} not found`);
    const newCrew = this.crew.find((c) => c.id === newCrewId);
    if (!newCrew) throw new Error(`Crew member ${newCrewId} not found`);
    if (newCrew.rank !== role) {
      throw new Error(`Crew member ${newCrew.name} has rank ${newCrew.rank}, expected ${role}`);
    }
    const durationHours = Math.max(
      1,
      (new Date(flight.staUtc).getTime() - new Date(flight.stdUtc).getTime()) / 36e5
    );
    const ftl = evaluateFtlCompliance(newCrew, durationHours);
    if (!ftl.compliant) {
      return {
        ok: false,
        compliant: false,
        reasons: ftl.reasons
      };
    }
    if (role === "CPT") {
      flight.captainId = newCrew.id;
    } else {
      flight.firstOfficerId = newCrew.id;
    }
    flight.version += 1;
    return {
      ok: true,
      compliant: true,
      flight,
      assignedCrew: newCrew
    };
  }
  createMelItem(input) {
    const aircraft = this.fleet.find((a) => a.id === input.aircraftId);
    if (!aircraft) throw new Error(`Aircraft ${input.aircraftId} not found`);
    const status = input.status ?? "OPEN";
    const melItem = {
      id: `mel-${Date.now()}-${Math.floor(Math.random() * 1e3)}`,
      aircraftId: aircraft.id,
      registration: aircraft.registration,
      ataChapter: input.ataChapter,
      category: input.category,
      description: input.description,
      dueDateUtc: input.dueDateUtc,
      status
    };
    this.melItems.push(melItem);
    if (status !== "CLEARED") {
      aircraft.activeMelCount += 1;
    }
    return { melItem, aircraft };
  }
  updateMelItemStatus(id, status) {
    const melItem = this.melItems.find((m) => m.id === id);
    if (!melItem) throw new Error(`MEL item ${id} not found`);
    const aircraft = this.fleet.find((a) => a.id === melItem.aircraftId);
    const wasActive = melItem.status !== "CLEARED";
    const isNowActive = status !== "CLEARED";
    if (aircraft) {
      if (wasActive && !isNowActive) {
        aircraft.activeMelCount = Math.max(0, aircraft.activeMelCount - 1);
      } else if (!wasActive && isNowActive) {
        aircraft.activeMelCount += 1;
      }
    }
    melItem.status = status;
    return { melItem, aircraft };
  }
  createCharterQuote(input) {
    const aircraft = this.fleet.find((a) => a.id === input.aircraftId);
    if (!aircraft) throw new Error(`Aircraft ${input.aircraftId} not found`);
    const taxEur = Math.round(input.priceEur * 0.05 * 100) / 100;
    const quote = {
      id: `qt-${Date.now()}-${Math.floor(Math.random() * 1e3)}`,
      reference: `AVN-${Math.floor(1e4 + Math.random() * 9e4)}`,
      clientName: input.clientName,
      aircraftId: aircraft.id,
      route: input.route,
      departureDateUtc: input.departureDateUtc,
      priceEur: input.priceEur,
      taxEur,
      avinodeSynced: Boolean(input.avinodeSynced),
      status: input.status ?? "DRAFT"
    };
    this.quotes.push(quote);
    return quote;
  }
  generateWizardReport(type) {
    const generatedAtUtc = (/* @__PURE__ */ new Date()).toISOString();
    if (type === "ops") {
      const totalChecklists = this.flights.reduce((s, f) => s + f.checklists.length, 0);
      const completedChecklists = this.flights.reduce(
        (s, f) => s + f.checklists.filter((c) => c.status === "COMPLETED").length,
        0
      );
      return {
        type,
        generatedAtUtc,
        summary: {
          totalFlights: this.flights.length,
          scheduled: this.flights.filter((f) => f.status === "SCHEDULED").length,
          enRoute: this.flights.filter((f) => f.status === "EN_ROUTE").length,
          delayed: this.flights.filter((f) => f.status === "DELAYED").length,
          checklistCompletionPct: totalChecklists > 0 ? Math.round(completedChecklists / totalChecklists * 100) : 100
        },
        rows: this.flights
      };
    }
    if (type === "crew") {
      const { totalEur } = this.getCrewPerDiems();
      return {
        type,
        generatedAtUtc,
        summary: {
          totalCrew: this.crew.length,
          available: this.crew.filter((c) => c.status === "AVAILABLE").length,
          onDuty: this.crew.filter((c) => c.status === "ON_DUTY").length,
          inRest: this.crew.filter((c) => c.status === "REST").length,
          currencyExpiringSoon: this.crew.filter((c) => c.currencyExpiringSoon).length,
          totalPerDiemEur: totalEur
        },
        rows: this.crew
      };
    }
    if (type === "fleet") {
      return {
        type,
        generatedAtUtc,
        summary: {
          totalAircraft: this.fleet.length,
          active: this.fleet.filter((a) => a.status === "ACTIVE").length,
          maintenance: this.fleet.filter((a) => a.status === "MAINTENANCE").length,
          aog: this.fleet.filter((a) => a.status === "AOG").length,
          totalActiveMelCount: this.fleet.reduce((s, a) => s + a.activeMelCount, 0),
          monthlyFleetLicenseEur: this.fleet.reduce((s, a) => s + a.monthlyLicenseEur, 0)
        },
        rows: this.fleet
      };
    }
    return {
      type,
      generatedAtUtc,
      summary: {
        totalQuotes: this.quotes.length,
        accepted: this.quotes.filter((q) => q.status === "ACCEPTED").length,
        sent: this.quotes.filter((q) => q.status === "SENT").length,
        draft: this.quotes.filter((q) => q.status === "DRAFT").length,
        totalRevenueEur: this.quotes.reduce((s, q) => s + q.priceEur, 0),
        totalTaxEur: this.quotes.reduce((s, q) => s + q.taxEur, 0),
        avinodeSyncedCount: this.quotes.filter((q) => q.avinodeSynced).length
      },
      rows: this.quotes
    };
  }
  getOwnerBoard() {
    const aircraft = this.fleet.map((ac) => {
      const acFlights = this.flights.filter((f) => f.aircraftId === ac.id);
      const utilizationHours = Math.round(
        acFlights.reduce((sum, f) => {
          const hrs = Math.max(0, (new Date(f.staUtc).getTime() - new Date(f.stdUtc).getTime()) / 36e5);
          return sum + hrs;
        }, 0) * 10
      ) / 10;
      const charterRevenueEur = this.quotes.filter((q) => q.aircraftId === ac.id).reduce((sum, q) => sum + q.priceEur, 0);
      return {
        aircraftId: ac.id,
        registration: ac.registration,
        model: ac.model,
        tier: ac.tier,
        status: ac.status,
        flightCount: acFlights.length,
        utilizationHours,
        charterRevenueEur,
        monthlyLicenseEur: ac.monthlyLicenseEur,
        netOwnerContributionEur: charterRevenueEur - ac.monthlyLicenseEur
      };
    });
    return {
      generatedAtUtc: (/* @__PURE__ */ new Date()).toISOString(),
      totalMonthlyLicenseEur: aircraft.reduce((s, a) => s + a.monthlyLicenseEur, 0),
      totalCharterRevenueEur: aircraft.reduce((s, a) => s + a.charterRevenueEur, 0),
      aircraft
    };
  }
  createWebhook(input) {
    const webhook = {
      id: `wh-${Date.now()}-${Math.floor(Math.random() * 1e3)}`,
      name: input.name,
      targetUrl: input.targetUrl,
      events: input.events,
      active: input.active ?? true
    };
    this.webhooks.push(webhook);
    return webhook;
  }
  testWebhook(id) {
    const webhook = this.webhooks.find((w) => w.id === id);
    if (!webhook) throw new Error(`Webhook ${id} not found`);
    const deliveredAt = (/* @__PURE__ */ new Date()).toISOString();
    webhook.lastDeliveryStatus = 200;
    webhook.lastDeliveredAt = deliveredAt;
    return {
      ok: true,
      webhook,
      delivery: { status: 200, deliveredAt }
    };
  }
};
var ledger = new AviationLedger();

// apps/api/src/graphql/schema.ts
import { buildSchema, graphql } from "graphql";
var schema = buildSchema(`
  type Aircraft {
    id: ID!
    registration: String!
    icaoType: String!
    model: String!
    mtowLbs: Int!
    tier: String!
    monthlyLicenseEur: Int!
    status: String!
    homeBase: String!
    activeMelCount: Int!
    nextCheckHours: Int!
  }

  type OpsChecklistItem {
    id: ID!
    label: String!
    category: String!
    status: String!
    updatedBy: String!
    updatedAt: String!
  }

  type FlightLeg {
    id: ID!
    flightNumber: String!
    aircraftId: String!
    registration: String!
    departureIcao: String!
    arrivalIcao: String!
    stdUtc: String!
    staUtc: String!
    status: String!
    flightType: String!
    paxCount: Int!
    captainId: String
    firstOfficerId: String
    checklists: [OpsChecklistItem!]!
    movementMessages: [String!]!
    version: Int!
  }

  type CrewMember {
    id: ID!
    code: String!
    name: String!
    rank: String!
    baseIcao: String!
    aircraftRatings: [String!]!
    fdpHoursLast24h: Float!
    maxFdpHours: Float!
    flightHoursLast28d: Float!
    maxFlightHours28d: Float!
    restRemainingHours: Float!
    currencyExpiringSoon: Boolean!
    status: String!
  }

  type MelItem {
    id: ID!
    aircraftId: String!
    registration: String!
    ataChapter: String!
    category: String!
    description: String!
    dueDateUtc: String!
    status: String!
  }

  type CharterQuote {
    id: ID!
    reference: String!
    clientName: String!
    aircraftId: String!
    route: String!
    departureDateUtc: String!
    priceEur: Int!
    taxEur: Int!
    avinodeSynced: Boolean!
    status: String!
  }

  type UpsertFlightResult {
    action: String!
    flight: FlightLeg!
  }

  type Query {
    fleet: [Aircraft!]!
    flights: [FlightLeg!]!
    crew: [CrewMember!]!
    melItems: [MelItem!]!
    quotes: [CharterQuote!]!
  }

  type Mutation {
    upsertFlightLeg(
      id: ID
      flightNumber: String!
      aircraftId: String!
      departureIcao: String!
      arrivalIcao: String!
      stdUtc: String!
      staUtc: String!
      paxCount: Int
      idempotencyKey: String
      expectedVersion: Int
    ): UpsertFlightResult!

    updateChecklistItem(
      flightId: ID!
      itemId: ID!
      status: String!
      actor: String!
    ): FlightLeg!
  }
`);
async function executeGraphql(ledger2, query, variables) {
  const rootValue = {
    fleet: () => ledger2.fleet,
    flights: () => ledger2.flights,
    crew: () => ledger2.crew,
    melItems: () => ledger2.melItems,
    quotes: () => ledger2.quotes,
    upsertFlightLeg: (args) => ledger2.upsertFlightLeg(args),
    updateChecklistItem: (args) => ledger2.updateChecklistItem(args.flightId, args.itemId, args.status, args.actor)
  };
  return graphql({ schema, source: query, rootValue, variableValues: variables });
}

// apps/api/src/mcp/server.ts
var MCP_TOOLS = [
  {
    name: "leon_list_flights",
    action: "READ",
    allowedRoles: ["OPS_DISPATCH", "CREW_PLANNER", "SALES", "MAINTENANCE", "ADMIN", "READONLY_AUDITOR"],
    description: "List active flight legs, flight watch status, and checklists."
  },
  {
    name: "leon_get_crew_ftl",
    action: "READ",
    allowedRoles: ["OPS_DISPATCH", "CREW_PLANNER", "ADMIN", "READONLY_AUDITOR"],
    description: "Inspect crew FDP/FTL compliance and rest windows."
  },
  {
    name: "leon_list_mel_items",
    action: "READ",
    allowedRoles: ["OPS_DISPATCH", "MAINTENANCE", "ADMIN", "READONLY_AUDITOR"],
    description: "List open and deferred Hold Item List (MEL/HIL) defects."
  },
  {
    name: "leon_update_checklist",
    action: "WRITE",
    allowedRoles: ["OPS_DISPATCH", "ADMIN"],
    description: "Update an OPS/Handling/Fuel checklist item on a flight leg."
  },
  {
    name: "leon_upsert_flight_leg",
    action: "WRITE",
    allowedRoles: ["OPS_DISPATCH", "ADMIN"],
    description: "Create or update a flight leg with mandatory idempotencyKey in production.",
    requiresIdempotencyKey: true
  },
  {
    name: "leon_list_quotes",
    action: "READ",
    allowedRoles: ["OPS_DISPATCH", "SALES", "ADMIN", "READONLY_AUDITOR"],
    description: "List charter sales quotes, pricing, and Avinode sync status."
  },
  {
    name: "leon_create_mel",
    action: "WRITE",
    allowedRoles: ["MAINTENANCE", "ADMIN"],
    description: "Create a new MEL/HIL defect item and increment aircraft activeMelCount."
  },
  {
    name: "leon_auto_roster_flight",
    action: "WRITE",
    allowedRoles: ["CREW_PLANNER", "ADMIN"],
    description: "Auto-roster FTL-compliant CPT and FO crew to a flight leg."
  }
];
function invokeMcpTool(ledger2, req) {
  const tool = MCP_TOOLS.find((t) => t.name === req.toolName);
  if (!tool) {
    ledger2.recordMcpAudit({
      actor: req.actor,
      role: req.role,
      toolName: req.toolName,
      mode: req.mode,
      action: "READ",
      allowed: false,
      reason: "Unknown MCP tool"
    });
    return { ok: false, error: `Unknown MCP tool: ${req.toolName}` };
  }
  if (!tool.allowedRoles.includes(req.role)) {
    ledger2.recordMcpAudit({
      actor: req.actor,
      role: req.role,
      toolName: tool.name,
      mode: req.mode,
      action: tool.action,
      allowed: false,
      reason: `Role ${req.role} lacks permission for ${tool.name}`
    });
    return { ok: false, error: `RBAC denied: role ${req.role} cannot call ${tool.name}` };
  }
  const args = req.args ?? {};
  const idempotencyKey = typeof args.idempotencyKey === "string" ? args.idempotencyKey : void 0;
  if (tool.action === "WRITE" && req.mode === "PRODUCTION" && tool.requiresIdempotencyKey && !idempotencyKey) {
    ledger2.recordMcpAudit({
      actor: req.actor,
      role: req.role,
      toolName: tool.name,
      mode: req.mode,
      action: tool.action,
      allowed: false,
      reason: "Missing idempotencyKey for production write gate"
    });
    return {
      ok: false,
      error: "Production write gate blocked: idempotencyKey is required to prevent duplicate flight legs."
    };
  }
  if (tool.action === "WRITE" && req.mode === "SANDBOX") {
    ledger2.recordMcpAudit({
      actor: req.actor,
      role: req.role,
      toolName: tool.name,
      mode: req.mode,
      action: tool.action,
      allowed: true,
      reason: "Validated in SANDBOX dry-run mode (no production state mutated)",
      idempotencyKey
    });
    return {
      ok: true,
      sandbox: true,
      message: `Dry-run validated ${tool.name} in SANDBOX mode. Production ledger untouched.`,
      proposedArgs: args
    };
  }
  let data;
  if (tool.name === "leon_list_flights") {
    data = ledger2.flights;
  } else if (tool.name === "leon_get_crew_ftl") {
    data = ledger2.crew;
  } else if (tool.name === "leon_list_mel_items") {
    data = ledger2.melItems;
  } else if (tool.name === "leon_update_checklist") {
    data = ledger2.updateChecklistItem(
      String(args.flightId),
      String(args.itemId),
      String(args.status),
      `${req.actor} (MCP)`
    );
  } else if (tool.name === "leon_upsert_flight_leg") {
    data = ledger2.upsertFlightLeg({
      id: typeof args.id === "string" ? args.id : void 0,
      flightNumber: String(args.flightNumber),
      aircraftId: String(args.aircraftId),
      departureIcao: String(args.departureIcao),
      arrivalIcao: String(args.arrivalIcao),
      stdUtc: String(args.stdUtc),
      staUtc: String(args.staUtc),
      paxCount: typeof args.paxCount === "number" ? args.paxCount : void 0,
      idempotencyKey
    });
  } else if (tool.name === "leon_list_quotes") {
    data = ledger2.quotes;
  } else if (tool.name === "leon_create_mel") {
    data = ledger2.createMelItem({
      aircraftId: String(args.aircraftId),
      ataChapter: String(args.ataChapter),
      category: String(args.category),
      description: String(args.description),
      dueDateUtc: String(args.dueDateUtc),
      status: typeof args.status === "string" ? args.status : void 0
    });
  } else if (tool.name === "leon_auto_roster_flight") {
    data = ledger2.autoRosterFlight(String(args.flightId));
  }
  ledger2.recordMcpAudit({
    actor: req.actor,
    role: req.role,
    toolName: tool.name,
    mode: req.mode,
    action: tool.action,
    allowed: true,
    reason: "Executed successfully",
    idempotencyKey
  });
  return { ok: true, sandbox: false, data };
}

// apps/api/src/wingman/engine.ts
function askWingman(ledger2, prompt, role) {
  const q = prompt.toLowerCase();
  let reply;
  if (q.includes("delay") || q.includes("mel") || q.includes("hil")) {
    const delayed = ledger2.flights.filter((f) => f.status === "DELAYED");
    const openMel = ledger2.melItems.filter((m) => m.status !== "CLEARED");
    reply = `OPS Status: ${delayed.length} delayed flight(s) (${delayed.map((f) => `${f.flightNumber} ${f.registration}`).join(", ") || "none"}). Open/Deferred MEL items: ${openMel.length} (${openMel.map((m) => `${m.registration} ATA ${m.ataChapter}`).join("; ")}).`;
  } else if (q.includes("crew") || q.includes("ftl") || q.includes("rest")) {
    if (role === "SALES") {
      reply = "Access restricted: Your SALES role does not include Crew FTL/Rest records.";
    } else {
      const avail = ledger2.crew.filter((c) => c.status === "AVAILABLE");
      const expiring = ledger2.crew.filter((c) => c.currencyExpiringSoon);
      reply = `Crew FTL Summary: ${avail.length} crew AVAILABLE (${avail.map((c) => `${c.code} ${c.name}`).join(", ")}). Currency expiring soon: ${expiring.map((c) => c.name).join(", ") || "none"}.`;
    }
  } else if (q.includes("cost") || q.includes("tier") || q.includes("mtow") || q.includes("fleet")) {
    const totalEur = ledger2.fleet.reduce((s, a) => s + a.monthlyLicenseEur, 0);
    reply = `Fleet Licensing (Leon PRO MTOW Tiers): ${ledger2.fleet.length} tails totaling \u20AC${totalEur.toLocaleString()}/month (${ledger2.fleet.map((a) => `${a.registration}: \u20AC${a.monthlyLicenseEur}`).join(", ")}).`;
  } else {
    reply = `Wingman (${role}): Tracking ${ledger2.flights.length} active flights across ${ledger2.fleet.length} aircraft, ${ledger2.melItems.length} MEL items, and ${ledger2.quotes.length} charter quotes. Ask about "delays/MEL", "crew FTL", or "fleet MTOW cost".`;
  }
  const tokensUsed = Math.max(80, Math.round((prompt.length + reply.length) * 1.4));
  ledger2.consumeWingmanTokens(tokensUsed);
  return {
    reply,
    role,
    tokensUsed,
    poolRemaining: ledger2.wingmanPool.monthlyLimitTokens - ledger2.wingmanPool.usedTokens,
    nonTrainingPolicy: true
  };
}

// apps/api/src/index.ts
var app = express();
app.use(cors());
app.use(express.json());
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "fyc-aviation-os-api", timestamp: (/* @__PURE__ */ new Date()).toISOString() });
});
app.get("/api/overview", (_req, res) => {
  res.json({
    fleet: ledger.fleet,
    flights: ledger.flights,
    crew: ledger.crew,
    melItems: ledger.melItems,
    quotes: ledger.quotes,
    webhooks: ledger.webhooks,
    mcpAuditLog: ledger.mcpAuditLog,
    wingmanPool: ledger.wingmanPool,
    warehouseSnapshot: ledger.exportWarehouseSnapshot()
  });
});
app.post("/graphql", async (req, res) => {
  const { query, variables } = req.body ?? {};
  if (!query || typeof query !== "string") {
    res.status(400).json({ error: "Missing GraphQL query string" });
    return;
  }
  const result = await executeGraphql(ledger, query, variables);
  res.json(result);
});
app.post("/api/flights/:id/auto-roster", (req, res) => {
  try {
    const result = ledger.autoRosterFlight(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.patch("/api/flights/:flightId/checklists/:itemId", (req, res) => {
  try {
    const { status, actor = "OPS_DISPATCH" } = req.body ?? {};
    const validStatuses = ["PENDING", "IN_PROGRESS", "COMPLETED", "BLOCKED"];
    if (!validStatuses.includes(status)) {
      res.status(400).json({ error: `Invalid checklist status. Expected one of: ${validStatuses.join(", ")}` });
      return;
    }
    const flight = ledger.updateChecklistItem(req.params.flightId, req.params.itemId, status, String(actor));
    res.json({ flight });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});
app.post("/api/flights/:flightId/movements", (req, res) => {
  try {
    const { message } = req.body ?? {};
    if (!message || typeof message !== "string") {
      res.status(400).json({ error: "Missing movement message" });
      return;
    }
    const flight = ledger.addMovementMessage(req.params.flightId, message);
    res.status(201).json({ flight });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});
app.get("/api/crew/per-diems", (_req, res) => {
  res.json(ledger.getCrewPerDiems());
});
app.post("/api/crew/trade", (req, res) => {
  try {
    const { flightId, role, newCrewId } = req.body ?? {};
    if (!flightId || role !== "CPT" && role !== "FO" || !newCrewId) {
      res.status(400).json({ error: "Requires flightId, role (CPT|FO), and newCrewId" });
      return;
    }
    const result = ledger.tradeCrewDuty(String(flightId), role, String(newCrewId));
    if (!result.ok) {
      res.status(422).json({ code: "COMPLIANCE_VIOLATION", ...result });
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.post("/api/mel", (req, res) => {
  try {
    const { aircraftId, ataChapter, category, description, dueDateUtc, status } = req.body ?? {};
    if (!aircraftId || !ataChapter || !category || !description || !dueDateUtc) {
      res.status(400).json({ error: "Missing required MEL fields: aircraftId, ataChapter, category, description, dueDateUtc" });
      return;
    }
    const result = ledger.createMelItem({
      aircraftId: String(aircraftId),
      ataChapter: String(ataChapter),
      category: String(category),
      description: String(description),
      dueDateUtc: String(dueDateUtc),
      status: typeof status === "string" ? status : void 0
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.patch("/api/mel/:id", (req, res) => {
  try {
    const { status } = req.body ?? {};
    const validStatuses = ["OPEN", "DEFERRED", "CLEARED"];
    if (!validStatuses.includes(status)) {
      res.status(400).json({ error: `Invalid MEL status. Expected one of: ${validStatuses.join(", ")}` });
      return;
    }
    const result = ledger.updateMelItemStatus(req.params.id, status);
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});
app.post("/api/quotes", (req, res) => {
  try {
    const { clientName, aircraftId, route, departureDateUtc, priceEur, avinodeSynced = false } = req.body ?? {};
    if (!clientName || !aircraftId || !route || !departureDateUtc || typeof priceEur !== "number") {
      res.status(400).json({ error: "Missing required quote fields: clientName, aircraftId, route, departureDateUtc, priceEur" });
      return;
    }
    const quote = ledger.createCharterQuote({
      clientName: String(clientName),
      aircraftId: String(aircraftId),
      route: String(route),
      departureDateUtc: String(departureDateUtc),
      priceEur,
      avinodeSynced: Boolean(avinodeSynced)
    });
    res.status(201).json({ quote });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.get("/api/reports/wizard", (req, res) => {
  const rawType = typeof req.query.type === "string" ? req.query.type.toLowerCase() : "ops";
  const validTypes = ["ops", "crew", "fleet", "sales"];
  if (!validTypes.includes(rawType)) {
    res.status(400).json({ error: `Invalid report type. Expected one of: ${validTypes.join(", ")}` });
    return;
  }
  res.json(ledger.generateWizardReport(rawType));
});
app.get("/api/owner-board", (_req, res) => {
  res.json(ledger.getOwnerBoard());
});
app.post("/api/webhooks", (req, res) => {
  const { name, targetUrl, events, active = true } = req.body ?? {};
  if (!name || !targetUrl || !Array.isArray(events)) {
    res.status(400).json({ error: "Missing required webhook fields: name, targetUrl, events[]" });
    return;
  }
  const webhook = ledger.createWebhook({
    name: String(name),
    targetUrl: String(targetUrl),
    events: events.map(String),
    active: Boolean(active)
  });
  res.status(201).json({ webhook });
});
app.post("/api/webhooks/:id/test", (req, res) => {
  try {
    const result = ledger.testWebhook(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});
app.post("/api/pipelines/ssim", (req, res) => {
  const { message } = req.body ?? {};
  if (!message || typeof message !== "string") {
    res.status(400).json({ error: "Missing SSIM/ASM/SSM message payload" });
    return;
  }
  res.json(ledger.ingestSsimMessage(message));
});
app.post("/api/pipelines/solver", (_req, res) => {
  res.json(ledger.runExternalSolverRecovery());
});
app.get("/api/pipelines/warehouse", (_req, res) => {
  res.json(ledger.exportWarehouseSnapshot());
});
app.post("/api/wingman/chat", (req, res) => {
  const { prompt, role = "OPS_DISPATCH" } = req.body ?? {};
  if (!prompt || typeof prompt !== "string") {
    res.status(400).json({ error: "Missing prompt" });
    return;
  }
  res.json(askWingman(ledger, prompt, role));
});
app.get("/api/mcp/tools", (_req, res) => {
  res.json({ tools: MCP_TOOLS, auditLog: ledger.mcpAuditLog });
});
app.post("/api/mcp/invoke", (req, res) => {
  const { toolName, actor = "agent@fyc.aero", role = "OPS_DISPATCH", mode = "SANDBOX", args = {} } = req.body ?? {};
  const result = invokeMcpTool(ledger, { toolName, actor, role, mode, args });
  res.status(result.ok ? 200 : 403).json(result);
});
var PORT = Number(process.env.PORT ?? 4e3);
if (process.env.NODE_ENV !== "test" && !process.env.FUNCTION_TARGET && !process.env.K_SERVICE) {
  app.listen(PORT, () => {
    console.log(`FYC Aviation OS API listening on http://localhost:${PORT}`);
  });
}

// functions/entry.ts
var api = onRequest({ region: "us-central1", cors: true }, app);
export {
  api
};
