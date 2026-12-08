import { evaluateChangeControl } from '../engine/policyEngine.js';
import {
  listDemoSeedRecords,
  verifyProjectLedger
} from '../ledger/hashLedger.js';

interface ActionPayload {
  issueKey?: string;
  projectKey?: string;
  statusFilter?: string;
}

export async function handler(payload: ActionPayload): Promise<Record<string, unknown>> {
  const issueKey = payload.issueKey ?? 'PAY-101';
  const projectKey = payload.projectKey ?? (issueKey.split('-')[0] || 'PAY');
  const nowIso = new Date().toISOString();

  const records = await listDemoSeedRecords(projectKey);
  const evaluations = records.map((r) => evaluateChangeControl(r, nowIso));
  const integrity = await verifyProjectLedger(projectKey);

  if (payload.issueKey) {
    const found = evaluations.find((e) => e.issueKey === issueKey) ?? null;
    return {
      issueKey,
      evaluation: found,
      integrity
    };
  }

  const filtered = payload.statusFilter
    ? evaluations.filter((e) => e.verdict === payload.statusFilter)
    : evaluations;

  return {
    projectKey,
    totalEvaluated: evaluations.length,
    results: filtered,
    integrity
  };
}
