import { UserRole } from '@fyc/shared';
import { AviationLedger } from '../store/ledger.js';

export interface WingmanResponse {
  reply: string;
  role: UserRole;
  tokensUsed: number;
  poolRemaining: number;
  nonTrainingPolicy: true;
}

export function askWingman(ledger: AviationLedger, prompt: string, role: UserRole): WingmanResponse {
  const q = prompt.toLowerCase();
  let reply: string;

  if (q.includes('delay') || q.includes('mel') || q.includes('hil')) {
    const delayed = ledger.flights.filter((f) => f.status === 'DELAYED');
    const openMel = ledger.melItems.filter((m) => m.status !== 'CLEARED');
    reply = `OPS Status: ${delayed.length} delayed flight(s) (${delayed.map((f) => `${f.flightNumber} ${f.registration}`).join(', ') || 'none'}). Open/Deferred MEL items: ${openMel.length} (${openMel.map((m) => `${m.registration} ATA ${m.ataChapter}`).join('; ')}).`;
  } else if (q.includes('crew') || q.includes('ftl') || q.includes('rest')) {
    if (role === 'SALES') {
      reply = 'Access restricted: Your SALES role does not include Crew FTL/Rest records.';
    } else {
      const avail = ledger.crew.filter((c) => c.status === 'AVAILABLE');
      const expiring = ledger.crew.filter((c) => c.currencyExpiringSoon);
      reply = `Crew FTL Summary: ${avail.length} crew AVAILABLE (${avail.map((c) => `${c.code} ${c.name}`).join(', ')}). Currency expiring soon: ${expiring.map((c) => c.name).join(', ') || 'none'}.`;
    }
  } else if (q.includes('cost') || q.includes('tier') || q.includes('mtow') || q.includes('fleet')) {
    const totalEur = ledger.fleet.reduce((s, a) => s + a.monthlyLicenseEur, 0);
    reply = `Fleet Licensing (Leon PRO MTOW Tiers): ${ledger.fleet.length} tails totaling €${totalEur.toLocaleString()}/month (${ledger.fleet.map((a) => `${a.registration}: €${a.monthlyLicenseEur}`).join(', ')}).`;
  } else {
    reply = `Wingman (${role}): Tracking ${ledger.flights.length} active flights across ${ledger.fleet.length} aircraft, ${ledger.melItems.length} MEL items, and ${ledger.quotes.length} charter quotes. Ask about "delays/MEL", "crew FTL", or "fleet MTOW cost".`;
  }

  const tokensUsed = Math.max(80, Math.round((prompt.length + reply.length) * 1.4));
  ledger.consumeWingmanTokens(tokensUsed);

  return {
    reply,
    role,
    tokensUsed,
    poolRemaining: ledger.wingmanPool.monthlyLimitTokens - ledger.wingmanPool.usedTokens,
    nonTrainingPolicy: true,
  };
}
