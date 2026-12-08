import { createHash } from 'node:crypto';

export type ComplianceFramework = 'SOX' | 'SOC2_CC81' | 'ISO27001' | 'DORA';

export type ControlId =
  | 'CC8.1-PRE-APPROVAL'
  | 'CC8.1-SOD-IDENTITY'
  | 'CC8.1-EVIDENCE-COMPLETE'
  | 'CC8.1-HOTFIX-RETRO-SLA'
  | 'LEDGER-INTEGRITY';

export type ComplianceVerdict = 'VERIFIED' | 'VIOLATION' | 'PENDING_RETRO';

export interface ChangeRecord {
  issueKey: string;
  projectKey: string;
  summary: string;
  isEmergencyHotfix: boolean;
  prAuthorId: string | null;
  prMergedAt: string | null;
  approverId: string | null;
  approvedAt: string | null;
  deployerId: string | null;
  deployedAt: string | null;
  prAuthorTeams: string[];
  approverTeams: string[];
  enforceCrossTeamSoD: boolean;
  hasTestEvidence: boolean;
  hasRollbackPlan: boolean;
  retroReviewedAt: string | null;
  retroSlaHours: number;
}

export interface ControlCheckResult {
  controlId: ControlId;
  frameworkRefs: ComplianceFramework[];
  passed: boolean;
  severity: 'BLOCKER' | 'WARNING';
  reason: string;
}

export interface PolicyEvaluation {
  issueKey: string;
  verdict: ComplianceVerdict;
  canRelease: boolean;
  checks: ControlCheckResult[];
  evaluatedAt: string;
}

export interface LedgerRow {
  id: number;
  prevHash: string;
  payloadJson: string;
  currHash: string;
}

export interface ChainVerificationResult {
  valid: boolean;
  checkedRows: number;
  brokenAtRowId: number | null;
  reason: string;
}

export function computeLedgerHash(prevHash: string, payloadJson: string): string {
  return createHash('sha256').update(`${prevHash}|${payloadJson}`).digest('hex');
}

export function verifyHashChain(rows: LedgerRow[]): ChainVerificationResult {
  let expectedPrev = 'GENESIS';

  for (const row of rows) {
    if (row.prevHash !== expectedPrev) {
      return {
        valid: false,
        checkedRows: rows.length,
        brokenAtRowId: row.id,
        reason: `Broken prev_hash link at row ${row.id}.`
      };
    }

    const recomputed = computeLedgerHash(row.prevHash, row.payloadJson);
    if (recomputed !== row.currHash) {
      return {
        valid: false,
        checkedRows: rows.length,
        brokenAtRowId: row.id,
        reason: `Payload hash mismatch (record tampered) at row ${row.id}.`
      };
    }

    expectedPrev = row.currHash;
  }

  return {
    valid: true,
    checkedRows: rows.length,
    brokenAtRowId: null,
    reason: `All ${rows.length} ledger entries verified intact.`
  };
}

export function evaluateChangeControl(
  record: ChangeRecord,
  nowIso: string = new Date().toISOString()
): PolicyEvaluation {
  const checks: ControlCheckResult[] = [];

  // 1. Pre-Deployment Approval Order
  if (!record.isEmergencyHotfix) {
    const hasApproval = Boolean(record.approvedAt && record.approverId);
    const deployedAfterApproval =
      !record.deployedAt ||
      (hasApproval && Date.parse(record.approvedAt!) < Date.parse(record.deployedAt));

    checks.push({
      controlId: 'CC8.1-PRE-APPROVAL',
      frameworkRefs: ['SOX', 'SOC2_CC81', 'DORA'],
      passed: hasApproval && deployedAfterApproval,
      severity: 'BLOCKER',
      reason: !hasApproval
        ? 'Missing independent approval before release.'
        : !deployedAfterApproval
          ? 'Deployment occurred before Jira approval timestamp.'
          : 'Pre-deployment approval verified.'
    });
  }

  // 2. Cross-System Segregation of Duties (SoD)
  const selfApproved =
    Boolean(record.prAuthorId && record.approverId) && record.prAuthorId === record.approverId;
  const soleSelfDeploy =
    Boolean(record.prAuthorId && record.deployerId) &&
    record.prAuthorId === record.deployerId &&
    !record.approverId;
  const sameTeamOnly =
    record.enforceCrossTeamSoD &&
    record.prAuthorTeams.length > 0 &&
    record.approverTeams.length > 0 &&
    record.approverTeams.every((t) => record.prAuthorTeams.includes(t));

  checks.push({
    controlId: 'CC8.1-SOD-IDENTITY',
    frameworkRefs: ['SOX', 'SOC2_CC81', 'ISO27001'],
    passed: !selfApproved && !soleSelfDeploy && !sameTeamOnly,
    severity: 'BLOCKER',
    reason: selfApproved
      ? `SoD violation: PR author (${record.prAuthorId}) approved their own change.`
      : soleSelfDeploy
        ? `SoD violation: PR author (${record.prAuthorId}) deployed without independent approval.`
        : sameTeamOnly
          ? 'SoD violation: Approver belongs exclusively to the same Atlassian Team as PR author.'
          : 'Independent Segregation of Duties verified.'
  });

  // 3. Required Test & Rollback Evidence
  const evidencePassed = record.hasTestEvidence && record.hasRollbackPlan;
  checks.push({
    controlId: 'CC8.1-EVIDENCE-COMPLETE',
    frameworkRefs: ['SOC2_CC81', 'ISO27001'],
    passed: evidencePassed,
    severity: 'BLOCKER',
    reason: evidencePassed
      ? 'Test verification and rollback plan attached.'
      : `Missing required artifacts: ${[
          !record.hasTestEvidence ? 'test evidence' : null,
          !record.hasRollbackPlan ? 'rollback plan' : null
        ]
          .filter(Boolean)
          .join(', ')}.`
  });

  // 4. Emergency Hotfix Retrospective SLA
  let pendingRetro = false;
  if (record.isEmergencyHotfix && record.deployedAt) {
    if (record.retroReviewedAt) {
      checks.push({
        controlId: 'CC8.1-HOTFIX-RETRO-SLA',
        frameworkRefs: ['DORA', 'SOC2_CC81'],
        passed: true,
        severity: 'BLOCKER',
        reason: 'Emergency hotfix retrospective peer review completed.'
      });
    } else {
      const elapsedHours = (Date.parse(nowIso) - Date.parse(record.deployedAt)) / 3_600_000;
      const overdue = elapsedHours > record.retroSlaHours;
      pendingRetro = !overdue;

      checks.push({
        controlId: 'CC8.1-HOTFIX-RETRO-SLA',
        frameworkRefs: ['DORA', 'SOC2_CC81'],
        passed: false,
        severity: overdue ? 'BLOCKER' : 'WARNING',
        reason: overdue
          ? `Emergency hotfix retrospective review overdue (${elapsedHours.toFixed(1)}h > ${record.retroSlaHours}h SLA).`
          : `Emergency hotfix awaiting retrospective review (${elapsedHours.toFixed(1)}h / ${record.retroSlaHours}h SLA).`
      });
    }
  }

  const hasBlocker = checks.some((c) => !c.passed && c.severity === 'BLOCKER');
  const verdict: ComplianceVerdict = hasBlocker
    ? 'VIOLATION'
    : pendingRetro
      ? 'PENDING_RETRO'
      : 'VERIFIED';

  return {
    issueKey: record.issueKey,
    verdict,
    canRelease: !hasBlocker,
    checks,
    evaluatedAt: nowIso
  };
}
