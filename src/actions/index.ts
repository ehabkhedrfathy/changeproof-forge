import {
  evaluateChangeControl,
  type ChainVerificationResult,
  type ChangeRecord,
  type ComplianceFramework,
  type PolicyEvaluation
} from '../engine/policyEngine';
import { buildEvidencePack } from '../export/evidencePack';
import {
  listDemoSeedRecords,
  listProjectLedgerRows,
  resolveChangeContext,
  verifyProjectLedger
} from '../ledger/hashLedger';
import type { HydratedChangeContext, StoredLedgerRow } from '../types';

export interface RovoActionPayload {
  actionKey?: string;
  issueKey?: string;
  projectKey?: string;
  framework?: ComplianceFramework;
  statusFilter?: string;
  context?: {
    cloudId?: string;
    moduleKey?: string;
    jira?: {
      issueKey?: string;
      projectKey?: string;
    };
  };
}

export interface ActionDependencies {
  resolveContext: (issueKey: string, cloudId?: string) => Promise<HydratedChangeContext | null>;
  listRecords: (projectKey: string) => Promise<ChangeRecord[]>;
  listLedgerRows: (projectKey: string, limit?: number) => Promise<StoredLedgerRow[]>;
  verifyLedger: (projectKey: string) => Promise<ChainVerificationResult>;
  nowIso: () => string;
}

const defaultDeps: ActionDependencies = {
  resolveContext: resolveChangeContext,
  listRecords: listDemoSeedRecords,
  listLedgerRows: listProjectLedgerRows,
  verifyLedger: verifyProjectLedger,
  nowIso: () => new Date().toISOString()
};

function remediationForControl(controlId: string): string {
  switch (controlId) {
    case 'CC8.1-PRE-APPROVAL':
      return 'Obtain an independent Jira approval strictly prior to production deployment.';
    case 'CC8.1-SOD-IDENTITY':
      return 'Assign an independent reviewer/approver distinct from the PR author (and outside the author team when cross-team SoD is active).';
    case 'CC8.1-EVIDENCE-COMPLETE':
      return 'Attach both automated/manual test verification evidence and a documented rollback plan.';
    case 'CC8.1-HOTFIX-RETRO-SLA':
      return 'Record an independent post-deployment retrospective peer review within the 48-hour SLA.';
    case 'LEDGER-INTEGRITY':
      return 'Investigate and reconcile the tampered Forge SQL ledger row reported in brokenAtRowId.';
    default:
      return 'Review failed control details and update change evidence before release.';
  }
}

function summarizeEvaluation(evaluation: PolicyEvaluation, framework?: ComplianceFramework) {
  const checks = framework
    ? evaluation.checks.filter((c) => c.frameworkRefs.includes(framework))
    : evaluation.checks;
  const failedChecks = checks.filter((c) => !c.passed);

  return {
    issueKey: evaluation.issueKey,
    verdict: evaluation.verdict,
    canRelease: evaluation.canRelease,
    evaluatedAt: evaluation.evaluatedAt,
    checks,
    failedControls: failedChecks.map((c) => ({
      controlId: c.controlId,
      severity: c.severity,
      reason: c.reason,
      remediation: remediationForControl(c.controlId)
    }))
  };
}

/**
 * Dispatches all 6 deterministic Rovo Agent & External MCP actions.
 */
export async function handleAction(
  payload: RovoActionPayload,
  deps: ActionDependencies = defaultDeps
): Promise<Record<string, unknown>> {
  const moduleKey = payload.actionKey ?? payload.context?.moduleKey ?? 'evaluate-change-control';
  const issueKey = payload.issueKey ?? payload.context?.jira?.issueKey ?? 'PAY-101';
  const projectKey =
    payload.projectKey ??
    payload.context?.jira?.projectKey ??
    (issueKey.includes('-') ? issueKey.split('-')[0] : 'PAY') ??
    'PAY';
  const cloudId = payload.context?.cloudId;
  const nowIso = deps.nowIso();

  if (moduleKey === 'verify-hash-chain') {
    const integrity = await deps.verifyLedger(projectKey);
    return {
      action: moduleKey,
      projectKey,
      verdict: integrity.valid ? 'VERIFIED' : 'VIOLATION',
      controlId: 'LEDGER-INTEGRITY',
      integrity,
      remediation: integrity.valid ? null : remediationForControl('LEDGER-INTEGRITY')
    };
  }

  if (moduleKey === 'evaluate-change-control' || moduleKey === 'check-sod-separation') {
    const hydrated = await deps.resolveContext(issueKey, cloudId);
    if (!hydrated) {
      return {
        action: moduleKey,
        issueKey,
        projectKey,
        found: false,
        verdict: 'UNKNOWN',
        message: `No Jira issue or seeded audit record found for ${issueKey}. Seed the Q4 Audit Dataset or open an existing Jira issue.`
      };
    }

    const evaluation = evaluateChangeControl(hydrated.record, nowIso);
    if (moduleKey === 'check-sod-separation') {
      const sodCheck = evaluation.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY') ?? null;
      return {
        action: moduleKey,
        issueKey,
        prAuthorId: hydrated.record.prAuthorId,
        approverId: hydrated.record.approverId,
        deployerId: hydrated.record.deployerId,
        prAuthorTeams: hydrated.record.prAuthorTeams,
        approverTeams: hydrated.record.approverTeams,
        enforceCrossTeamSoD: hydrated.record.enforceCrossTeamSoD,
        sodCheck,
        verdict: sodCheck?.passed ? 'VERIFIED' : 'VIOLATION',
        remediation: sodCheck?.passed ? null : remediationForControl('CC8.1-SOD-IDENTITY'),
        telemetry: hydrated.telemetry
      };
    }

    const integrity = await deps.verifyLedger(hydrated.record.projectKey);
    return {
      action: moduleKey,
      found: true,
      ...summarizeEvaluation(evaluation, payload.framework),
      ledgerIntegrity: integrity,
      telemetry: hydrated.telemetry
    };
  }

  const records = await deps.listRecords(projectKey);
  const evaluations = records.map((r) => evaluateChangeControl(r, nowIso));
  const integrity = await deps.verifyLedger(projectKey);

  if (moduleKey === 'list-hotfix-exceptions') {
    const hotfixExceptions = records
      .map((record, i) => ({ record, evaluation: evaluations[i]! }))
      .filter(({ record }) => record.isEmergencyHotfix)
      .map(({ record, evaluation }) => {
        const hotfixCheck = evaluation.checks.find((c) => c.controlId === 'CC8.1-HOTFIX-RETRO-SLA');
        return {
          issueKey: record.issueKey,
          summary: record.summary,
          deployedAt: record.deployedAt,
          retroReviewedAt: record.retroReviewedAt,
          retroSlaHours: record.retroSlaHours,
          verdict: evaluation.verdict,
          check: hotfixCheck ?? null,
          remediation:
            hotfixCheck && !hotfixCheck.passed ? remediationForControl('CC8.1-HOTFIX-RETRO-SLA') : null
        };
      })
      .filter((item) => item.check && !item.check.passed);

    return {
      action: moduleKey,
      projectKey,
      exceptionCount: hotfixExceptions.length,
      exceptions: hotfixExceptions
    };
  }

  if (moduleKey === 'generate-evidence-summary') {
    const ledgerRows = await deps.listLedgerRows(projectKey, 500);
    const pack = buildEvidencePack({
      projectKey,
      records,
      evaluations,
      ledgerRows,
      integrity,
      generatedAt: nowIso
    });
    return {
      action: moduleKey,
      projectKey,
      generatedAt: pack.generatedAt,
      manifestSha256: pack.manifestSha256,
      recordCount: pack.recordCount,
      ledgerRowCount: pack.ledgerRowCount,
      integrityValid: pack.integrityValid,
      brokenAtRowId: pack.brokenAtRowId,
      summary: pack.summary
    };
  }

  // Default: audit-project-population
  const filtered = payload.statusFilter
    ? evaluations.filter((e) => e.verdict === payload.statusFilter)
    : evaluations;

  return {
    action: 'audit-project-population',
    projectKey,
    totalEvaluated: evaluations.length,
    verifiedCount: evaluations.filter((e) => e.verdict === 'VERIFIED').length,
    violationCount: evaluations.filter((e) => e.verdict === 'VIOLATION').length,
    pendingRetroCount: evaluations.filter((e) => e.verdict === 'PENDING_RETRO').length,
    integrity,
    results: filtered.map((ev) => summarizeEvaluation(ev))
  };
}

export async function handler(payload: RovoActionPayload): Promise<Record<string, unknown>> {
  return handleAction(payload);
}
