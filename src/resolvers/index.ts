import Resolver from '@forge/resolver';
import { evaluateChangeControl } from '../engine/policyEngine.js';
import {
  clearProjectSeedData,
  listDemoSeedRecords,
  listProjectLedgerRows,
  seedAuditDataset,
  simulateTamperAtLatestRow,
  verifyProjectLedger
} from '../ledger/hashLedger.js';

const resolver = new Resolver();

resolver.define('getProjectAuditSummary', async ({ payload, context }) => {
  const projectKey = typeof payload?.projectKey === 'string' && payload.projectKey ? payload.projectKey : 'PAY';
  const records = await listDemoSeedRecords(projectKey);
  const nowIso = new Date().toISOString();
  const evaluations = records.map((record) => evaluateChangeControl(record, nowIso));
  const ledgerRows = await listProjectLedgerRows(projectKey, 200);
  const integrity = await verifyProjectLedger(projectKey);

  return {
    projectKey,
    accountId: context.accountId ?? 'anonymous',
    evaluations,
    ledgerRowsCount: ledgerRows.length,
    integrity
  };
});

resolver.define('seedAuditDataset', async ({ payload, context }) => {
  const projectKey = typeof payload?.projectKey === 'string' && payload.projectKey ? payload.projectKey : 'PAY';
  return seedAuditDataset(projectKey, context.accountId ?? 'system-seed');
});

resolver.define('clearAuditDataset', async ({ payload }) => {
  const projectKey = typeof payload?.projectKey === 'string' && payload.projectKey ? payload.projectKey : 'PAY';
  await clearProjectSeedData(projectKey);
  return { cleared: true, projectKey };
});

resolver.define('simulateTamper', async ({ payload }) => {
  const projectKey = typeof payload?.projectKey === 'string' && payload.projectKey ? payload.projectKey : 'PAY';
  const result = await simulateTamperAtLatestRow(projectKey);
  const integrity = await verifyProjectLedger(projectKey);
  return { ...result, integrity };
});

export const handler = resolver.getDefinitions();
