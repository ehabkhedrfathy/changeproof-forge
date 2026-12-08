import Resolver from '@forge/resolver';
import { evaluateChangeControl } from '../engine/policyEngine';
import { buildEvidencePack } from '../export/evidencePack';
import {
  appendLedgerEntry,
  clearProjectSeedData,
  listDemoSeedRecords,
  listIssueLedgerRows,
  listProjectLedgerRows,
  resolveChangeContext,
  seedAuditDataset,
  simulateTamperAtLatestRow,
  upsertDemoSeedRecord,
  verifyProjectLedger
} from '../ledger/hashLedger';
import type {
  ChangeRecord,
  EvidencePackResult,
  IssueCompliancePayload,
  ProjectAuditSummaryPayload,
  RecordEvidenceInput
} from '../types';

const resolver = new Resolver();

function extractProjectKey(payload: Record<string, unknown> | undefined, context: any): string {
  const fromPayload = typeof payload?.projectKey === 'string' ? payload.projectKey.trim() : '';
  if (fromPayload) return fromPayload;
  const fromContext = context?.extension?.project?.key;
  if (typeof fromContext === 'string' && fromContext.trim()) return fromContext.trim();
  const fromIssue = extractIssueKey(payload, context);
  if (fromIssue.includes('-')) return fromIssue.split('-')[0] || 'KAN';
  return 'KAN';
}

function extractIssueKey(payload: Record<string, unknown> | undefined, context: any): string {
  const fromPayload = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
  if (fromPayload) return fromPayload;
  const fromContext = context?.extension?.issue?.key;
  if (typeof fromContext === 'string' && fromContext.trim()) return fromContext.trim();
  return 'KAN-101';
}

async function buildIssueCompliance(
  issueKey: string,
  projectKey: string,
  cloudId?: string
): Promise<IssueCompliancePayload> {
  const nowIso = new Date().toISOString();
  const hydrated = await resolveChangeContext(issueKey, cloudId);

  const record: ChangeRecord = hydrated?.record ?? {
    issueKey,
    projectKey,
    summary: `Jira work item ${issueKey}`,
    isEmergencyHotfix: false,
    prAuthorId: null,
    prMergedAt: null,
    approverId: null,
    approvedAt: null,
    deployerId: null,
    deployedAt: null,
    prAuthorTeams: [],
    approverTeams: [],
    enforceCrossTeamSoD: false,
    hasTestEvidence: false,
    hasRollbackPlan: false,
    retroReviewedAt: null,
    retroSlaHours: 48
  };

  const evaluation = evaluateChangeControl(record, nowIso);
  const [ledgerRows, integrity] = await Promise.all([
    listIssueLedgerRows(issueKey, 50),
    verifyProjectLedger(record.projectKey || projectKey)
  ]);

  return {
    issueKey,
    projectKey: record.projectKey || projectKey,
    record,
    evaluation,
    pullRequests: hydrated?.pullRequests ?? [],
    deployments: hydrated?.deployments ?? [],
    telemetry: hydrated?.telemetry ?? {
      source: 'JIRA_REST_FALLBACK',
      twgPrCount: 0,
      twgDeploymentCount: 0,
      twgErrors: [],
      jiraFallbackUsed: true
    },
    ledgerRows,
    integrity
  };
}

resolver.define('getIssueCompliance', async ({ payload, context }) => {
  const issueKey = extractIssueKey(payload as Record<string, unknown> | undefined, context);
  const projectKey = extractProjectKey(payload as Record<string, unknown> | undefined, context);
  const cloudId = typeof (context as any)?.cloudId === 'string' ? (context as any).cloudId : undefined;
  return buildIssueCompliance(issueKey, projectKey, cloudId);
});

resolver.define('recordIssueEvidence', async ({ payload, context }) => {
  const input = (payload ?? {}) as Partial<RecordEvidenceInput>;
  const issueKey = extractIssueKey(payload as Record<string, unknown> | undefined, context);
  const projectKey = extractProjectKey(payload as Record<string, unknown> | undefined, context);
  const cloudId = typeof (context as any)?.cloudId === 'string' ? (context as any).cloudId : undefined;
  const actorAccountId = typeof (context as any)?.accountId === 'string' ? (context as any).accountId : 'jira-user';

  const existing = await resolveChangeContext(issueKey, cloudId);
  const nowIso = new Date().toISOString();
  const base = existing?.record;

  const prAuthorId = input.prAuthorId?.trim() || base?.prAuthorId || null;
  const approverId = input.approverId?.trim() || base?.approverId || null;
  const deployerId = input.deployerId?.trim() || base?.deployerId || null;
  const isEmergencyHotfix =
    typeof input.isEmergencyHotfix === 'boolean' ? input.isEmergencyHotfix : base?.isEmergencyHotfix ?? false;

  const updatedRecord: ChangeRecord = {
    issueKey,
    projectKey,
    summary: input.summary?.trim() || base?.summary || `Jira work item ${issueKey}`,
    isEmergencyHotfix,
    prAuthorId,
    prMergedAt: base?.prMergedAt ?? (prAuthorId ? nowIso : null),
    approverId,
    approvedAt: approverId ? base?.approvedAt ?? nowIso : null,
    deployerId,
    deployedAt: base?.deployedAt ?? (deployerId ? nowIso : null),
    prAuthorTeams: base?.prAuthorTeams ?? [],
    approverTeams: base?.approverTeams ?? [],
    enforceCrossTeamSoD:
      typeof input.enforceCrossTeamSoD === 'boolean'
        ? input.enforceCrossTeamSoD
        : base?.enforceCrossTeamSoD ?? false,
    hasTestEvidence: Boolean(input.hasTestEvidence),
    hasRollbackPlan: Boolean(input.hasRollbackPlan),
    retroReviewedAt: input.markRetroReviewed ? nowIso : base?.retroReviewedAt ?? null,
    retroSlaHours: base?.retroSlaHours ?? 48
  };

  await upsertDemoSeedRecord(updatedRecord, nowIso);
  const evaluation = evaluateChangeControl(updatedRecord, nowIso);

  await appendLedgerEntry({
    projectKey,
    issueKey,
    eventType: approverId ? 'APPROVAL' : 'EVALUATION',
    verdict: evaluation.verdict,
    failedControls: evaluation.checks.filter((c) => !c.passed).map((c) => c.controlId),
    actorAccountId,
    payload: {
      issueKey,
      prAuthorId: updatedRecord.prAuthorId,
      approverId: updatedRecord.approverId,
      hasTestEvidence: updatedRecord.hasTestEvidence,
      hasRollbackPlan: updatedRecord.hasRollbackPlan,
      verdict: evaluation.verdict,
      canRelease: evaluation.canRelease,
      evaluatedAt: evaluation.evaluatedAt
    },
    createdAt: nowIso
  });

  return buildIssueCompliance(issueKey, projectKey, cloudId);
});

resolver.define('getProjectAuditSummary', async ({ payload, context }): Promise<ProjectAuditSummaryPayload> => {
  const projectKey = extractProjectKey(payload as Record<string, unknown> | undefined, context);
  const records = await listDemoSeedRecords(projectKey);
  const nowIso = new Date().toISOString();
  const evaluations = records.map((record) => evaluateChangeControl(record, nowIso));
  const [ledgerRows, integrity] = await Promise.all([
    listProjectLedgerRows(projectKey, 200),
    verifyProjectLedger(projectKey)
  ]);

  const verified = evaluations.filter((e) => e.verdict === 'VERIFIED').length;
  const violation = evaluations.filter((e) => e.verdict === 'VIOLATION').length;
  const pendingRetro = evaluations.filter((e) => e.verdict === 'PENDING_RETRO').length;
  const total = evaluations.length;
  const complianceRatePct = total === 0 ? 100 : Math.round((verified / total) * 100);

  return {
    projectKey,
    accountId: (context as any)?.accountId ?? 'anonymous',
    evaluations,
    records,
    counts: {
      total,
      verified,
      violation,
      pendingRetro,
      complianceRatePct
    },
    ledgerRows,
    integrity
  };
});

resolver.define('seedAuditDataset', async ({ payload, context }) => {
  const projectKey = extractProjectKey(payload as Record<string, unknown> | undefined, context);
  return seedAuditDataset(projectKey, (context as any)?.accountId ?? 'system-seed');
});

resolver.define('clearAuditDataset', async ({ payload, context }) => {
  const projectKey = extractProjectKey(payload as Record<string, unknown> | undefined, context);
  await clearProjectSeedData(projectKey);
  return { cleared: true, projectKey };
});

resolver.define('simulateTamper', async ({ payload, context }) => {
  const projectKey = extractProjectKey(payload as Record<string, unknown> | undefined, context);
  const result = await simulateTamperAtLatestRow(projectKey);
  const integrity = await verifyProjectLedger(projectKey);
  return { ...result, integrity };
});

resolver.define('verifyChain', async ({ payload, context }) => {
  const projectKey = extractProjectKey(payload as Record<string, unknown> | undefined, context);
  return verifyProjectLedger(projectKey);
});

resolver.define('exportEvidencePack', async ({ payload, context }): Promise<EvidencePackResult> => {
  const projectKey = extractProjectKey(payload as Record<string, unknown> | undefined, context);
  const records = await listDemoSeedRecords(projectKey);
  const nowIso = new Date().toISOString();
  const evaluations = records.map((record) => evaluateChangeControl(record, nowIso));
  const [ledgerRows, integrity] = await Promise.all([
    listProjectLedgerRows(projectKey, 500),
    verifyProjectLedger(projectKey)
  ]);

  return buildEvidencePack({
    projectKey,
    records,
    evaluations,
    ledgerRows,
    integrity,
    generatedAt: nowIso
  });
});

export const handler = resolver.getDefinitions();
