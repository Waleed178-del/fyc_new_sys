import express from 'express';
import cors from 'cors';
import { UserRole } from '@fyc/shared';
import { ledger } from './store/ledger.js';
import { executeGraphql } from './graphql/schema.js';
import { MCP_TOOLS, invokeMcpTool } from './mcp/server.js';
import { askWingman } from './wingman/engine.js';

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

const PORT = Number(process.env.PORT ?? 4000);
if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`FYC Aviation OS API listening on http://localhost:${PORT}`);
  });
}
