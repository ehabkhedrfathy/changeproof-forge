import type {
  ChainVerificationResult,
  ChangeRecord,
  ComplianceVerdict,
  ControlCheckResult,
  PolicyEvaluation
} from './engine/policyEngine';
import type { StoredLedgerRow } from './ledger/hashLedger';

export interface LinkedPullRequestInfo {
  id: string;
  title: string;
  url: string | null;
  authorId: string | null;
  mergedAt: string | null;
  status: string | null;
}

export interface LinkedDeploymentInfo {
  id: string;
  environment: string | null;
  state: string | null;
  deployedAt: string | null;
  deployerId: string | null;
}

export interface HydrationTelemetry {
  source: 'SEED' | 'JIRA_AND_TWG' | 'JIRA_REST_FALLBACK';
  twgPrCount: number;
  twgDeploymentCount: number;
  twgErrors: string[];
  jiraFallbackUsed: boolean;
}

export interface HydratedChangeContext {
  record: ChangeRecord;
  pullRequests: LinkedPullRequestInfo[];
  deployments: LinkedDeploymentInfo[];
  telemetry: HydrationTelemetry;
}

export interface IssueCompliancePayload {
  issueKey: string;
  projectKey: string;
  record: ChangeRecord;
  evaluation: PolicyEvaluation;
  pullRequests: LinkedPullRequestInfo[];
  deployments: LinkedDeploymentInfo[];
  telemetry: HydrationTelemetry;
  ledgerRows: StoredLedgerRow[];
  integrity: ChainVerificationResult;
}

export interface RecordEvidenceInput {
  issueKey: string;
  projectKey?: string;
  summary?: string;
  prAuthorId: string;
  approverId: string;
  deployerId?: string;
  isEmergencyHotfix?: boolean;
  enforceCrossTeamSoD?: boolean;
  hasTestEvidence: boolean;
  hasRollbackPlan: boolean;
  markRetroReviewed?: boolean;
}

export interface ProjectAuditSummaryPayload {
  projectKey: string;
  accountId: string;
  evaluations: PolicyEvaluation[];
  records: ChangeRecord[];
  counts: {
    total: number;
    verified: number;
    violation: number;
    pendingRetro: number;
    complianceRatePct: number;
  };
  ledgerRows: StoredLedgerRow[];
  integrity: ChainVerificationResult;
}

export interface EvidencePackResult {
  projectKey: string;
  generatedAt: string;
  manifestSha256: string;
  recordCount: number;
  ledgerRowCount: number;
  integrityValid: boolean;
  brokenAtRowId: number | null;
  summary: {
    verified: number;
    violation: number;
    pendingRetro: number;
    complianceRatePct: number;
  };
  csvContent: string;
  jsonContent: string;
}

export type {
  ChainVerificationResult,
  ChangeRecord,
  ComplianceVerdict,
  ControlCheckResult,
  PolicyEvaluation,
  StoredLedgerRow
};
