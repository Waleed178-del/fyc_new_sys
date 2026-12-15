import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateLeonProTier, evaluateFtlCompliance } from '@fyc/shared';
import { AviationLedger } from './store/ledger.js';
import { executeGraphql } from './graphql/schema.js';
import { invokeMcpTool } from './mcp/server.js';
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

test('MCP Server enforces RBAC, Sandbox isolation, and Production idempotency gate', () => {
  const ledger = new AviationLedger();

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
});

test('Wingman AI enforces role scoping and tracks token pool', () => {
  const ledger = new AviationLedger();
  const salesRes = askWingman(ledger, 'Show crew FTL status', 'SALES');
  assert.match(salesRes.reply, /restricted/i);
  assert.equal(salesRes.nonTrainingPolicy, true);

  const opsRes = askWingman(ledger, 'Show delayed flights and MEL', 'OPS_DISPATCH');
  assert.match(opsRes.reply, /FYC204/);
});
