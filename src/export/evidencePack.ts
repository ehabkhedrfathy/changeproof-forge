import { createHash } from 'node:crypto';
import type {
  ChainVerificationResult,
  ChangeRecord,
  EvidencePackResult,
  PolicyEvaluation,
  StoredLedgerRow
} from '../types';

function escapeCsvCell(value: string): string {
  const safe = value.replaceAll('"', '""');
  if (/[",\n\r]/.test(safe)) {
    return `"${safe}"`;
  }
  return safe;
}

/**
 * Builds a deterministic SOX / SOC 2 CC8.1 / DORA Auditor Evidence Pack (CSV + JSON + SHA-256 digest).
 */
export function buildEvidencePack(params: {
  projectKey: string;
  records: ChangeRecord[];
  evaluations: PolicyEvaluation[];
  ledgerRows: StoredLedgerRow[];
  integrity: ChainVerificationResult;
  generatedAt?: string;
}): EvidencePackResult {
  const generatedAt = params.generatedAt ?? new Date().toISOString();
  const evalByIssue = new Map(params.evaluations.map((e) => [e.issueKey, e]));

  let verified = 0;
  let violation = 0;
  let pendingRetro = 0;

  for (const evaluation of params.evaluations) {
    if (evaluation.verdict === 'VERIFIED') verified++;
    else if (evaluation.verdict === 'VIOLATION') violation++;
    else if (evaluation.verdict === 'PENDING_RETRO') pendingRetro++;
  }

  const total = params.evaluations.length;
  const complianceRatePct = total === 0 ? 100 : Math.round((verified / total) * 100);

  const csvHeader = [
    'issue_key',
    'summary',
    'verdict',
    'can_release',
    'emergency_hotfix',
    'pr_author_id',
    'approver_id',
    'approved_at',
    'deployed_at',
    'test_evidence',
    'rollback_plan',
    'failed_controls'
  ].join(',');

  const csvRows = params.records.map((record) => {
    const ev = evalByIssue.get(record.issueKey);
    const failedControls = (ev?.checks ?? [])
      .filter((c) => !c.passed)
      .map((c) => c.controlId)
      .join(';');

    return [
      record.issueKey,
      record.summary,
      ev?.verdict ?? 'UNKNOWN',
      String(ev?.canRelease ?? false),
      String(record.isEmergencyHotfix),
      record.prAuthorId ?? '',
      record.approverId ?? '',
      record.approvedAt ?? '',
      record.deployedAt ?? '',
      String(record.hasTestEvidence),
      String(record.hasRollbackPlan),
      failedControls
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(',');
  });

  const csvContent = [csvHeader, ...csvRows].join('\n');

  const manifestPayload = {
    schemaVersion: 'changeproof.evidence.v1',
    projectKey: params.projectKey,
    generatedAt,
    summary: {
      total,
      verified,
      violation,
      pendingRetro,
      complianceRatePct
    },
    ledgerIntegrity: {
      valid: params.integrity.valid,
      checkedRows: params.integrity.checkedRows,
      brokenAtRowId: params.integrity.brokenAtRowId,
      headHash: params.ledgerRows[params.ledgerRows.length - 1]?.currHash ?? 'GENESIS'
    },
    population: params.records.map((record) => ({
      record,
      evaluation: evalByIssue.get(record.issueKey) ?? null
    })),
    ledgerTrail: params.ledgerRows.map((row) => ({
      id: row.id,
      issueKey: row.issueKey,
      eventType: row.eventType,
      verdict: row.verdict,
      prevHash: row.prevHash,
      currHash: row.currHash,
      createdAt: row.createdAt
    }))
  };

  const jsonContent = JSON.stringify(manifestPayload, null, 2);
  const manifestSha256 = createHash('sha256').update(jsonContent).digest('hex');

  return {
    projectKey: params.projectKey,
    generatedAt,
    manifestSha256,
    recordCount: params.records.length,
    ledgerRowCount: params.ledgerRows.length,
    integrityValid: params.integrity.valid,
    brokenAtRowId: params.integrity.brokenAtRowId,
    summary: {
      verified,
      violation,
      pendingRetro,
      complianceRatePct
    },
    csvContent,
    jsonContent
  };
}
