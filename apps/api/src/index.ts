import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { extractAuthContext } from './auth/middleware.js';
import { ChecklistStatus, MelItem, ReportWizardType, UserRole } from '@fyc/shared';
import { ledger } from './store/ledger.js';
import { executeGraphql } from './graphql/schema.js';
import { MCP_TOOLS, invokeMcpTool } from './mcp/server.js';
import { askWingman } from './wingman/engine.js';
import { eventBus } from './events/bus.js';

export const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'fyc-aviation-os-api', timestamp: new Date().toISOString() });
});

app.get('/api/overview', (_req, res) => {
  res.json({
    fleet: ledger.fleet,
    flights: ledger.flights,
    crew: ledger.crew,
    melItems: ledger.melItems,
    quotes: ledger.quotes,
    webhooks: ledger.webhooks,
    mcpAuditLog: ledger.mcpAuditLog,
    wingmanPool: ledger.wingmanPool,
    warehouseSnapshot: ledger.exportWarehouseSnapshot(),
  });
});

app.post('/graphql', async (req, res) => {
  const { query, variables } = req.body ?? {};
  if (!query || typeof query !== 'string') {
    res.status(400).json({ error: 'Missing GraphQL query string' });
    return;
  }
  const result = await executeGraphql(ledger, query, variables);
  res.json(result);
});

app.post('/api/flights/:id/auto-roster', (req, res) => {
  try {
    const result = ledger.autoRosterFlight(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.patch('/api/flights/:flightId/checklists/:itemId', (req, res) => {
  try {
    const { status, actor = 'OPS_DISPATCH' } = req.body ?? {};
    const validStatuses: ChecklistStatus[] = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'];
    if (!validStatuses.includes(status)) {
      res.status(400).json({ error: `Invalid checklist status. Expected one of: ${validStatuses.join(', ')}` });
      return;
    }
    const flight = ledger.updateChecklistItem(req.params.flightId, req.params.itemId, status, String(actor));
    res.json({ flight });
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.post('/api/flights/:flightId/movements', (req, res) => {
  try {
    const { message } = req.body ?? {};
    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'Missing movement message' });
      return;
    }
    const flight = ledger.addMovementMessage(req.params.flightId, message);
    res.status(201).json({ flight });
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.get('/api/crew/per-diems', (_req, res) => {
  res.json(ledger.getCrewPerDiems());
});

app.post('/api/crew/trade', (req, res) => {
  try {
    const { flightId, role, newCrewId } = req.body ?? {};
    if (!flightId || (role !== 'CPT' && role !== 'FO') || !newCrewId) {
      res.status(400).json({ error: 'Requires flightId, role (CPT|FO), and newCrewId' });
      return;
    }
    const result = ledger.tradeCrewDuty(String(flightId), role, String(newCrewId));
    if (!result.ok) {
      res.status(422).json({ code: 'COMPLIANCE_VIOLATION', ...result });
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/mel', (req, res) => {
  try {
    const { aircraftId, ataChapter, category, description, dueDateUtc, status } = req.body ?? {};
    if (!aircraftId || !ataChapter || !category || !description || !dueDateUtc) {
      res.status(400).json({ error: 'Missing required MEL fields: aircraftId, ataChapter, category, description, dueDateUtc' });
      return;
    }
    const result = ledger.createMelItem({
      aircraftId: String(aircraftId),
      ataChapter: String(ataChapter),
      category: String(category) as MelItem['category'],
      description: String(description),
      dueDateUtc: String(dueDateUtc),
      status: typeof status === 'string' ? (status as MelItem['status']) : undefined,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.patch('/api/mel/:id', (req, res) => {
  try {
    const { status } = req.body ?? {};
    const validStatuses: MelItem['status'][] = ['OPEN', 'DEFERRED', 'CLEARED'];
    if (!validStatuses.includes(status)) {
      res.status(400).json({ error: `Invalid MEL status. Expected one of: ${validStatuses.join(', ')}` });
      return;
    }
    const result = ledger.updateMelItemStatus(req.params.id, status);
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.post('/api/quotes', (req, res) => {
  try {
    const { clientName, aircraftId, route, departureDateUtc, priceEur, avinodeSynced = false } = req.body ?? {};
    if (!clientName || !aircraftId || !route || !departureDateUtc || typeof priceEur !== 'number') {
      res.status(400).json({ error: 'Missing required quote fields: clientName, aircraftId, route, departureDateUtc, priceEur' });
      return;
    }
    const quote = ledger.createCharterQuote({
      clientName: String(clientName),
      aircraftId: String(aircraftId),
      route: String(route),
      departureDateUtc: String(departureDateUtc),
      priceEur,
      avinodeSynced: Boolean(avinodeSynced),
    });
    res.status(201).json({ quote });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.get('/api/reports/wizard', (req, res) => {
  const rawType = typeof req.query.type === 'string' ? req.query.type.toLowerCase() : 'ops';
  const validTypes: ReportWizardType[] = ['ops', 'crew', 'fleet', 'sales'];
  if (!validTypes.includes(rawType as ReportWizardType)) {
    res.status(400).json({ error: `Invalid report type. Expected one of: ${validTypes.join(', ')}` });
    return;
  }
  res.json(ledger.generateWizardReport(rawType as ReportWizardType));
});

app.get('/api/owner-board', (_req, res) => {
  res.json(ledger.getOwnerBoard());
});

app.post('/api/webhooks', (req, res) => {
  const { name, targetUrl, events, active = true } = req.body ?? {};
  if (!name || !targetUrl || !Array.isArray(events)) {
    res.status(400).json({ error: 'Missing required webhook fields: name, targetUrl, events[]' });
    return;
  }
  const webhook = ledger.createWebhook({
    name: String(name),
    targetUrl: String(targetUrl),
    events: events.map(String),
    active: Boolean(active),
  });
  res.status(201).json({ webhook });
});

app.post('/api/webhooks/:id/test', (req, res) => {
  try {
    const result = ledger.testWebhook(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.post('/api/pipelines/ssim', (req, res) => {
  const { message } = req.body ?? {};
  if (!message || typeof message !== 'string') {
    res.status(400).json({ error: 'Missing SSIM/ASM/SSM message payload' });
    return;
  }
  res.json(ledger.ingestSsimMessage(message));
});

app.post('/api/pipelines/solver', (_req, res) => {
  res.json(ledger.runExternalSolverRecovery());
});

app.get('/api/pipelines/warehouse', (_req, res) => {
  res.json(ledger.exportWarehouseSnapshot());
});

app.post('/api/wingman/chat', (req, res) => {
  const { prompt, role = 'OPS_DISPATCH' } = req.body ?? {};
  if (!prompt || typeof prompt !== 'string') {
    res.status(400).json({ error: 'Missing prompt' });
    return;
  }
  res.json(askWingman(ledger, prompt, role as UserRole));
});

app.get('/api/mcp/tools', (_req, res) => {
  res.json({ tools: MCP_TOOLS, auditLog: ledger.mcpAuditLog });
});

app.post('/api/mcp/invoke', (req, res) => {
  const { toolName, actor = 'agent@fyc.aero', role = 'OPS_DISPATCH', mode = 'SANDBOX', args = {} } = req.body ?? {};
  const result = invokeMcpTool(ledger, { toolName, actor, role, mode, args });
  res.status(result.ok ? 200 : 403).json(result);
});

app.get('/api/events', (req, res) => {
  const limit = Number(req.query.limit ?? 30);
  res.json({ events: eventBus.recent(Number.isFinite(limit) ? limit : 30) });
});

app.post('/api/events', (req, res) => {
  const { department = 'OCC', eventType = 'foms.event', summary, actor = 'USER' } = req.body ?? {};
  if (!summary || typeof summary !== 'string') {
    res.status(400).json({ error: 'Missing summary' });
    return;
  }
  const event = eventBus.publish(String(department), String(eventType), summary, String(actor));
  res.status(201).json(event);
});

app.get('/api/events/stream', (req, res) => {
  const unsubscribe = eventBus.subscribe(res);
  req.on('close', unsubscribe);
});

app.get('/api/weather/:icao', async (req, res) => {
  const icao = String(req.params.icao ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(icao)) {
    res.status(400).json({ error: 'Invalid 4-letter ICAO airport code' });
    return;
  }
  try {
    const resp = await fetch(`https://aviationweather.gov/api/data/metar?ids=${icao}&format=json`, {
      signal: AbortSignal.timeout(4000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as Array<Record<string, unknown>>;
      if (Array.isArray(data) && data.length > 0) {
        res.json({ source: 'aviationweather.gov', icao, metar: data[0] });
        return;
      }
    }
  } catch {
    // fall through to offline METAR fallback
  }
  res.json({
    source: 'fallback',
    icao,
    metar: { rawOb: `${icao} ${new Date().toISOString().slice(8, 10)}${new Date().toISOString().slice(11, 13)}50Z 26010KT 9999 FEW035 18/09 Q1016 NOSIG` },
  });
});

app.get('/api/auth/whoami', (req, res) => {
  res.json(extractAuthContext(req));
});

app.post('/api/solver/roster', (req, res) => {
  const solverPath = path.resolve(process.cwd(), '../../services/solver/roster_solver.py');
  const altSolverPath = path.resolve(process.cwd(), 'services/solver/roster_solver.py');
  const script = path.basename(process.cwd()) === 'api' ? solverPath : altSolverPath;
  const run = spawnSync('python3', [script], {
    input: JSON.stringify(req.body ?? {}),
    encoding: 'utf-8',
    timeout: 10_000,
  });
  if (run.status !== 0) {
    res.status(500).json({ error: run.stderr || 'Solver execution failed' });
    return;
  }
  try {
    res.json(JSON.parse(run.stdout));
  } catch {
    res.status(500).json({ error: 'Invalid solver JSON output' });
  }
});

const PORT = Number(process.env.PORT ?? 4000);
if (process.env.NODE_ENV !== 'test' && !process.env.FUNCTION_TARGET && !process.env.K_SERVICE) {
  app.listen(PORT, () => {
    console.log(`FYC Aviation OS API listening on http://localhost:${PORT}`);
  });
}
