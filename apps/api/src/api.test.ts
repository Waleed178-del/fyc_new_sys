import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateLeonProTier, evaluateFtlCompliance } from '@fyc/shared';
import { AviationLedger } from './store/ledger.js';
import { executeGraphql } from './graphql/schema.js';
import { MCP_TOOLS, invokeMcpTool } from './mcp/server.js';
import { askWingman } from './wingman/engine.js';

test('Leon PRO MTOW tier pricing matches specification', () => {
  assert.deepEqual(calculateLeonProTier(20200), { tier: 'LIGHT_UNDER_50K', monthlyLicenseEur: 350 });
  assert.deepEqual(calculateLeonProTier(91000), { tier: 'MID_50K_110K', monthlyLicenseEur: 535 });
  assert.deepEqual(calculateLeonProTier(174165), { tier: 'HEAVY_OVER_110K', monthlyLicenseEur: 929 });
});

test('FTL compliance blocks crew exceeding FDP or in mandatory rest', () => {
  const ledger = new AviationLedger();
  const tiredCaptain = ledger.crew.find((c) => c.id === 'cr-3')!;
  const restingFo = ledger.crew.find((c) => c.id === 'cr-4')!;

  const res1 = evaluateFtlCompliance(tiredCaptain, 3.0);
  assert.equal(res1.compliant, false);

  const res2 = evaluateFtlCompliance(restingFo, 2.0);
  assert.equal(res2.compliant, false);
});

test('Idempotent flight upsert prevents duplicate legs', () => {
  const ledger = new AviationLedger();
  const initialCount = ledger.flights.length;
  const payload = {
    flightNumber: 'FYC900',
    aircraftId: 'ac-2',
    departureIcao: 'LOWW',
    arrivalIcao: 'EGLL',
    stdUtc: '2026-12-16T08:00:00Z',
    staUtc: '2026-12-16T10:30:00Z',
    idempotencyKey: 'idem-900',
  };
  const first = ledger.upsertFlightLeg(payload);
  const second = ledger.upsertFlightLeg(payload);

  assert.equal(first.action, 'CREATED');
  assert.equal(second.action, 'IDEMPOTENT_REPLAY');
  assert.equal(ledger.flights.length, initialCount + 1);
});

test('GraphQL API queries fleet and mutates checklist', async () => {
  const ledger = new AviationLedger();
  const res = await executeGraphql(ledger, '{ fleet { registration monthlyLicenseEur } }');
  assert.equal(res.errors, undefined);
  assert.equal((res.data as { fleet: unknown[] }).fleet.length, 4);
});

test('MCP Server exposes 8+ tools and enforces RBAC, Sandbox isolation, and Production idempotency gate', () => {
  const ledger = new AviationLedger();
  assert.ok(MCP_TOOLS.length >= 8);

  // 1. READONLY_AUDITOR blocked from write
  const denied = invokeMcpTool(ledger, {
    toolName: 'leon_update_checklist',
    actor: 'auditor@fyc.aero',
    role: 'READONLY_AUDITOR',
    mode: 'PRODUCTION',
    args: { flightId: 'flt-101', itemId: 'chk-3', status: 'COMPLETED' },
  });
  assert.equal(denied.ok, false);

  // 2. PRODUCTION write without idempotencyKey blocked
  const noKey = invokeMcpTool(ledger, {
    toolName: 'leon_upsert_flight_leg',
    actor: 'ops@fyc.aero',
    role: 'OPS_DISPATCH',
    mode: 'PRODUCTION',
    args: {
      flightNumber: 'FYC777',
      aircraftId: 'ac-2',
      departureIcao: 'LOWW',
      arrivalIcao: 'LFMN',
      stdUtc: '2026-12-16T12:00:00Z',
      staUtc: '2026-12-16T14:00:00Z',
    },
  });
  assert.equal(noKey.ok, false);

  // 3. SANDBOX mode validates without mutating production state
  const countBefore = ledger.flights.length;
  const sandboxRes = invokeMcpTool(ledger, {
    toolName: 'leon_upsert_flight_leg',
    actor: 'ops@fyc.aero',
    role: 'OPS_DISPATCH',
    mode: 'SANDBOX',
    args: { flightNumber: 'FYC777', aircraftId: 'ac-2' },
  });
  assert.equal(sandboxRes.ok, true);
  assert.equal(ledger.flights.length, countBefore);

  // 4. New MCP tools: leon_list_quotes, leon_create_mel, leon_auto_roster_flight
  const quotesDenied = invokeMcpTool(ledger, {
    toolName: 'leon_list_quotes',
    actor: 'maint@fyc.aero',
    role: 'MAINTENANCE',
    mode: 'PRODUCTION',
  });
  assert.equal(quotesDenied.ok, false);

  const quotesAllowed = invokeMcpTool(ledger, {
    toolName: 'leon_list_quotes',
    actor: 'sales@fyc.aero',
    role: 'SALES',
    mode: 'PRODUCTION',
  });
  assert.equal(quotesAllowed.ok, true);

  const melBefore = ledger.melItems.length;
  const melCreated = invokeMcpTool(ledger, {
    toolName: 'leon_create_mel',
    actor: 'camo@fyc.aero',
    role: 'MAINTENANCE',
    mode: 'PRODUCTION',
    args: {
      aircraftId: 'ac-2',
      ataChapter: '33-10-01',
      category: 'C',
      description: 'Cockpit Map Light Inop',
      dueDateUtc: '2026-12-20T00:00:00Z',
    },
  });
  assert.equal(melCreated.ok, true);
  assert.equal(ledger.melItems.length, melBefore + 1);

  const rosterRes = invokeMcpTool(ledger, {
    toolName: 'leon_auto_roster_flight',
    actor: 'crew@fyc.aero',
    role: 'CREW_PLANNER',
    mode: 'PRODUCTION',
    args: { flightId: 'flt-101' },
  });
  assert.equal(rosterRes.ok, true);
});

test('Wingman AI enforces role scoping and tracks token pool', () => {
  const ledger = new AviationLedger();
  const salesRes = askWingman(ledger, 'Show crew FTL status', 'SALES');
  assert.match(salesRes.reply, /restricted/i);
  assert.equal(salesRes.nonTrainingPolicy, true);

  const opsRes = askWingman(ledger, 'Show delayed flights and MEL', 'OPS_DISPATCH');
  assert.match(opsRes.reply, /FYC204/);
});

test('Movement messages append and update flight status on DLA and AD', () => {
  const ledger = new AviationLedger();
  const delayed = ledger.addMovementMessage('flt-101', 'DLA FYC101/15.GFYCB.LHR SI SLOT');
  assert.equal(delayed.status, 'DELAYED');
  assert.ok(delayed.movementMessages.some((m) => m.includes('DLA FYC101')));

  const enRoute = ledger.addMovementMessage('flt-101', 'MVT FYC101/15.GFYCB.LHR AD1415/1422');
  assert.equal(enRoute.status, 'EN_ROUTE');
});

test('Crew Per Diems and Duty Trade enforce FTL compliance', () => {
  const ledger = new AviationLedger();
  const { perDiems, totalEur } = ledger.getCrewPerDiems();
  assert.equal(perDiems.length, ledger.crew.length);
  assert.ok(totalEur > 0);

  // Resting FO cr-4 should be blocked by FTL compliance
  const blocked = ledger.tradeCrewDuty('flt-101', 'FO', 'cr-4');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.compliant, false);

  // Available CPT cr-1 should succeed on flt-204
  const allowed = ledger.tradeCrewDuty('flt-204', 'CPT', 'cr-1');
  assert.equal(allowed.ok, true);
  assert.equal(allowed.flight?.captainId, 'cr-1');
});

test('MEL CRUD updates aircraft activeMelCount and Quotes compute 5% tax', () => {
  const ledger = new AviationLedger();
  const acBefore = ledger.fleet.find((a) => a.id === 'ac-2')!.activeMelCount;
  const { melItem, aircraft } = ledger.createMelItem({
    aircraftId: 'ac-2',
    ataChapter: '23-10-00',
    category: 'D',
    description: 'Cabin Speaker Inop',
    dueDateUtc: '2026-12-30T00:00:00Z',
  });
  assert.equal(aircraft.activeMelCount, acBefore + 1);

  const cleared = ledger.updateMelItemStatus(melItem.id, 'CLEARED');
  assert.equal(cleared.melItem.status, 'CLEARED');
  assert.equal(cleared.aircraft?.activeMelCount, acBefore);

  const quote = ledger.createCharterQuote({
    clientName: 'Alpine Jets',
    aircraftId: 'ac-2',
    route: 'LSGG -> LFMN',
    departureDateUtc: '2026-12-22T09:00:00Z',
    priceEur: 20000,
    avinodeSynced: true,
  });
  assert.equal(quote.taxEur, 1000);
});

test('Report Wizard, Owner Board, and Webhooks test delivery work end-to-end', () => {
  const ledger = new AviationLedger();
  for (const type of ['ops', 'crew', 'fleet', 'sales'] as const) {
    const report = ledger.generateWizardReport(type);
    assert.equal(report.type, type);
    assert.ok(Array.isArray(report.rows));
  }

  const board = ledger.getOwnerBoard();
  assert.equal(board.aircraft.length, ledger.fleet.length);
  assert.ok(board.totalMonthlyLicenseEur > 0);

  const wh = ledger.createWebhook({
    name: 'Test Hook',
    targetUrl: 'https://example.com/hook',
    events: ['flight.updated'],
  });
  const tested = ledger.testWebhook(wh.id);
  assert.equal(tested.webhook.lastDeliveryStatus, 200);
  assert.ok(tested.webhook.lastDeliveredAt);
});
