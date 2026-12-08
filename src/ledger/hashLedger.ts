import { migrationRunner, sql, type UpdateQueryResponse } from '@forge/sql';
import {
  ChangeRecord,
  ChainVerificationResult,
  LedgerRow,
  computeLedgerHash,
  evaluateChangeControl,
  verifyHashChain
} from '../engine/policyEngine';
import { hydrateJiraChangeContext } from '../graph/teamworkGraph';
import type { HydratedChangeContext } from '../types';

export type LedgerEventType = 'EVALUATION' | 'APPROVAL' | 'RELEASE_GATE' | 'TAMPER_TEST';

export interface LedgerEntryInput {
  projectKey: string;
  issueKey: string;
  eventType: LedgerEventType;
  verdict: string;
  failedControls: string[];
  actorAccountId: string;
  payload: Record<string, unknown>;
  createdAt?: string;
}

export interface StoredLedgerRow extends LedgerRow {
  seqNo?: number;
  projectKey: string;
  issueKey: string;
  eventType: LedgerEventType;
  verdict: string;
  failedControlsJson: string;
  actorAccountId: string;
  createdAt: string;
}

interface RawLedgerRow {
  id: number;
  seq_no: number;
  project_key: string;
  issue_key: string;
  event_type: LedgerEventType;
  verdict: string;
  failed_controls_json: string;
  actor_account_id: string;
  payload_json: string;
  prev_hash: string;
  curr_hash: string;
  created_at: string;
}

interface RawHashRow {
  seq_no: number;
  curr_hash: string;
}

interface RawSeedRow {
  record_json: string;
}

/**
 * Recursively sorts object keys so JSON serialization is deterministic for SHA-256 hashing.
 */
export function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalizePayload(payload: Record<string, unknown>): string {
  return JSON.stringify(canonicalizeValue(payload));
}

export const LEDGER_MIGRATIONS: ReadonlyArray<{ name: string; statement: string }> = [
  {
    name: '001_create_change_ledger',
    statement: `CREATE TABLE IF NOT EXISTS change_ledger (
      id INT AUTO_INCREMENT PRIMARY KEY,
      seq_no INT NOT NULL DEFAULT 0,
      project_key VARCHAR(64) NOT NULL,
      issue_key VARCHAR(64) NOT NULL,
      event_type VARCHAR(32) NOT NULL,
      verdict VARCHAR(32) NOT NULL,
      failed_controls_json TEXT NOT NULL,
      actor_account_id VARCHAR(128) NOT NULL,
      payload_json TEXT NOT NULL,
      prev_hash VARCHAR(64) NOT NULL,
      curr_hash VARCHAR(64) NOT NULL,
      created_at VARCHAR(64) NOT NULL,
      INDEX idx_ledger_project_id (project_key, id),
      INDEX idx_ledger_project_seq (project_key, seq_no),
      INDEX idx_ledger_issue (issue_key, created_at)
    )`
  },
  {
    name: '002_create_demo_seed_records',
    statement: `CREATE TABLE IF NOT EXISTS demo_seed_records (
      issue_key VARCHAR(64) PRIMARY KEY,
      project_key VARCHAR(64) NOT NULL,
      record_json TEXT NOT NULL,
      updated_at VARCHAR(64) NOT NULL,
      INDEX idx_seed_project (project_key)
    )`
  }
];

let schemaInitPromise: Promise<void> | null = null;

function clampLimit(limit: number, max = 1000): number {
  if (!Number.isFinite(limit)) return 200;
  return Math.max(1, Math.min(max, Math.trunc(limit)));
}

function mapLedgerRow(row: RawLedgerRow): StoredLedgerRow {
  return {
    id: row.id,
    seqNo: row.seq_no,
    projectKey: row.project_key,
    issueKey: row.issue_key,
    eventType: row.event_type,
    verdict: row.verdict,
    failedControlsJson: row.failed_controls_json,
    actorAccountId: row.actor_account_id,
    payloadJson: row.payload_json,
    prevHash: row.prev_hash,
    currHash: row.curr_hash,
    createdAt: row.created_at
  };
}

/**
 * Ensures Forge SQL ledger tables exist (idempotent across concurrent cold starts and legacy schemas).
 */
export async function ensureLedgerSchema(): Promise<void> {
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      for (const migration of LEDGER_MIGRATIONS) {
        migrationRunner.enqueue(migration.name, migration.statement);
      }
      await migrationRunner.run();

      const colCheck = await sql.executeRaw<{ Field?: string }>(
        "SHOW COLUMNS FROM change_ledger LIKE 'seq_no'"
      );
      if (colCheck.rows.length === 0) {
        try {
          await sql.executeDDL('ALTER TABLE change_ledger ADD COLUMN seq_no INT NOT NULL DEFAULT 0');
        } catch {
          // Safe under concurrent schema upgrade: another worker already added seq_no.
        }
        try {
          await sql.executeDDL('CREATE INDEX idx_ledger_project_seq ON change_ledger (project_key, seq_no)');
        } catch {
          // Index already exists.
        }
      }
    })().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  await schemaInitPromise;
}

export async function appendLedgerEntry(input: LedgerEntryInput): Promise<StoredLedgerRow> {
  await ensureLedgerSchema();

  const latest = await sql
    .prepare<RawHashRow>(
      'SELECT seq_no, curr_hash FROM change_ledger WHERE project_key = ? ORDER BY seq_no DESC, id DESC LIMIT 1'
    )
    .bindParams(input.projectKey)
    .execute();

  const prevHash = latest.rows[0]?.curr_hash ?? 'GENESIS';
  const nextSeq = (latest.rows[0]?.seq_no ?? 0) + 1;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const failedControlsJson = JSON.stringify(input.failedControls);
  const payloadJson = canonicalizePayload(input.payload);
  const currHash = computeLedgerHash(prevHash, payloadJson);

  const insertResult = await sql
    .prepare<UpdateQueryResponse>(
      `INSERT INTO change_ledger (
        seq_no, project_key, issue_key, event_type, verdict,
        failed_controls_json, actor_account_id, payload_json,
        prev_hash, curr_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bindParams(
      nextSeq,
      input.projectKey,
      input.issueKey,
      input.eventType,
      input.verdict,
      failedControlsJson,
      input.actorAccountId,
      payloadJson,
      prevHash,
      currHash,
      createdAt
    )
    .execute();

  return {
    id: insertResult.rows.insertId,
    seqNo: nextSeq,
    projectKey: input.projectKey,
    issueKey: input.issueKey,
    eventType: input.eventType,
    verdict: input.verdict,
    failedControlsJson,
    actorAccountId: input.actorAccountId,
    payloadJson,
    prevHash,
    currHash,
    createdAt
  };
}

export async function listProjectLedgerRows(
  projectKey: string,
  limit = 200
): Promise<StoredLedgerRow[]> {
  await ensureLedgerSchema();
  const safeLimit = clampLimit(limit);

  const result = await sql
    .prepare<RawLedgerRow>(
      `SELECT id, seq_no, project_key, issue_key, event_type, verdict,
              failed_controls_json, actor_account_id, payload_json,
              prev_hash, curr_hash, created_at
       FROM change_ledger
       WHERE project_key = ?
       ORDER BY seq_no ASC, id ASC
       LIMIT ${safeLimit}`
    )
    .bindParams(projectKey)
    .execute();

  return result.rows.map(mapLedgerRow);
}

export async function verifyProjectLedger(projectKey: string): Promise<ChainVerificationResult> {
  const rows = await listProjectLedgerRows(projectKey, 1000);
  return verifyHashChain(rows);
}

/**
 * Intentionally modifies a stored payload without updating curr_hash to demonstrate tamper detection.
 */
export async function simulateTamperAtLatestRow(projectKey: string): Promise<{ tamperedRowId: number | null }> {
  await ensureLedgerSchema();
  const rows = await listProjectLedgerRows(projectKey, 1000);
  const target = rows[Math.floor(rows.length / 2)] ?? rows[0];
  if (!target) {
    return { tamperedRowId: null };
  }

  const tamperedPayload = canonicalizePayload({
    tampered: true,
    originalIssue: target.issueKey,
    verdict: 'VERIFIED'
  });

  await sql
    .prepare<UpdateQueryResponse>('UPDATE change_ledger SET payload_json = ? WHERE id = ?')
    .bindParams(tamperedPayload, target.id)
    .execute();

  return { tamperedRowId: target.id };
}

export function buildDemoSeedRecords(
  projectKey: string,
  nowMs: number = Date.now()
): ChangeRecord[] {
  const isoOffset = (hoursAgo: number) => new Date(nowMs - hoursAgo * 3_600_000).toISOString();

  return [
    {
      issueKey: `${projectKey}-101`,
      projectKey,
      summary: 'Payment gateway v2.4 TLS key rotation',
      isEmergencyHotfix: false,
      prAuthorId: 'dev-alex',
      prMergedAt: isoOffset(12),
      approverId: 'sec-priya',
      approvedAt: isoOffset(10),
      deployerId: 'rel-bot',
      deployedAt: isoOffset(8),
      prAuthorTeams: ['team-payments'],
      approverTeams: ['team-security'],
      enforceCrossTeamSoD: true,
      hasTestEvidence: true,
      hasRollbackPlan: true,
      retroReviewedAt: null,
      retroSlaHours: 48
    },
    {
      issueKey: `${projectKey}-102`,
      projectKey,
      summary: 'Settlement batch retry timeout adjustment (SoD breach)',
      isEmergencyHotfix: false,
      prAuthorId: 'dev-alex',
      prMergedAt: isoOffset(9),
      approverId: 'dev-alex',
      approvedAt: isoOffset(8),
      deployerId: 'dev-alex',
      deployedAt: isoOffset(7),
      prAuthorTeams: ['team-payments'],
      approverTeams: ['team-payments'],
      enforceCrossTeamSoD: false,
      hasTestEvidence: true,
      hasRollbackPlan: true,
      retroReviewedAt: null,
      retroSlaHours: 48
    },
    {
      issueKey: `${projectKey}-103`,
      projectKey,
      summary: 'Ledger webhook header signing (Post-deploy approval)',
      isEmergencyHotfix: false,
      prAuthorId: 'dev-maya',
      prMergedAt: isoOffset(11),
      approverId: 'sec-priya',
      approvedAt: isoOffset(4),
      deployerId: 'rel-bot',
      deployedAt: isoOffset(7),
      prAuthorTeams: ['team-payments'],
      approverTeams: ['team-security'],
      enforceCrossTeamSoD: false,
      hasTestEvidence: true,
      hasRollbackPlan: true,
      retroReviewedAt: null,
      retroSlaHours: 48
    },
    {
      issueKey: `${projectKey}-104`,
      projectKey,
      summary: 'P1 Checkout 3DS fallback hotfix (Within 48h retro SLA)',
      isEmergencyHotfix: true,
      prAuthorId: 'dev-maya',
      prMergedAt: isoOffset(6),
      approverId: null,
      approvedAt: null,
      deployerId: 'oncall-omar',
      deployedAt: isoOffset(6),
      prAuthorTeams: ['team-checkout'],
      approverTeams: [],
      enforceCrossTeamSoD: false,
      hasTestEvidence: true,
      hasRollbackPlan: true,
      retroReviewedAt: null,
      retroSlaHours: 48
    },
    {
      issueKey: `${projectKey}-105`,
      projectKey,
      summary: 'Legacy card vault hotfix (Overdue retro + missing rollback)',
      isEmergencyHotfix: true,
      prAuthorId: 'dev-alex',
      prMergedAt: isoOffset(72),
      approverId: null,
      approvedAt: null,
      deployerId: 'oncall-omar',
      deployedAt: isoOffset(72),
      prAuthorTeams: ['team-payments'],
      approverTeams: [],
      enforceCrossTeamSoD: false,
      hasTestEvidence: true,
      hasRollbackPlan: false,
      retroReviewedAt: null,
      retroSlaHours: 48
    }
  ];
}

export async function clearProjectSeedData(projectKey: string): Promise<void> {
  await ensureLedgerSchema();
  await sql
    .prepare<UpdateQueryResponse>('DELETE FROM demo_seed_records WHERE project_key = ?')
    .bindParams(projectKey)
    .execute();
  await sql
    .prepare<UpdateQueryResponse>('DELETE FROM change_ledger WHERE project_key = ?')
    .bindParams(projectKey)
    .execute();
}

export async function seedAuditDataset(
  projectKey: string,
  actorAccountId: string
): Promise<{ seededCount: number }> {
  await clearProjectSeedData(projectKey);
  const nowIso = new Date().toISOString();
  const records = buildDemoSeedRecords(projectKey, Date.parse(nowIso));

  for (const record of records) {
    const evaluation = evaluateChangeControl(record, nowIso);
    await sql
      .prepare<UpdateQueryResponse>(
        'INSERT INTO demo_seed_records (issue_key, project_key, record_json, updated_at) VALUES (?, ?, ?, ?)'
      )
      .bindParams(record.issueKey, projectKey, JSON.stringify(record), nowIso)
      .execute();

    await appendLedgerEntry({
      projectKey,
      issueKey: record.issueKey,
      eventType: 'EVALUATION',
      verdict: evaluation.verdict,
      failedControls: evaluation.checks.filter((c) => !c.passed).map((c) => c.controlId),
      actorAccountId,
      payload: {
        issueKey: record.issueKey,
        verdict: evaluation.verdict,
        canRelease: evaluation.canRelease,
        evaluatedAt: evaluation.evaluatedAt
      },
      createdAt: nowIso
    });
  }

  return { seededCount: records.length };
}

export async function listDemoSeedRecords(projectKey: string): Promise<ChangeRecord[]> {
  await ensureLedgerSchema();
  const res = await sql
    .prepare<RawSeedRow>('SELECT record_json FROM demo_seed_records WHERE project_key = ? ORDER BY issue_key ASC')
    .bindParams(projectKey)
    .execute();

  return res.rows.map((row) => JSON.parse(row.record_json) as ChangeRecord);
}

export async function getDemoSeedRecordByIssue(issueKey: string): Promise<ChangeRecord | null> {
  await ensureLedgerSchema();
  const res = await sql
    .prepare<RawSeedRow>('SELECT record_json FROM demo_seed_records WHERE issue_key = ? LIMIT 1')
    .bindParams(issueKey)
    .execute();

  const row = res.rows[0];
  return row ? (JSON.parse(row.record_json) as ChangeRecord) : null;
}

export async function upsertDemoSeedRecord(
  record: ChangeRecord,
  updatedAt: string = new Date().toISOString()
): Promise<void> {
  await ensureLedgerSchema();
  await sql
    .prepare<UpdateQueryResponse>(
      `INSERT INTO demo_seed_records (issue_key, project_key, record_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         project_key = VALUES(project_key),
         record_json = VALUES(record_json),
         updated_at = VALUES(updated_at)`
    )
    .bindParams(record.issueKey, record.projectKey, JSON.stringify(record), updatedAt)
    .execute();
}

export async function listIssueLedgerRows(
  issueKey: string,
  limit = 50
): Promise<StoredLedgerRow[]> {
  await ensureLedgerSchema();
  const safeLimit = clampLimit(limit);

  const res = await sql
    .prepare<RawLedgerRow>(
      `SELECT id, seq_no, project_key, issue_key, event_type, verdict,
              failed_controls_json, actor_account_id, payload_json,
              prev_hash, curr_hash, created_at
       FROM change_ledger
       WHERE issue_key = ?
       ORDER BY seq_no DESC, id DESC
       LIMIT ${safeLimit}`
    )
    .bindParams(issueKey)
    .execute();

  return res.rows.map(mapLedgerRow);
}

/**
 * Resolves a change record from Forge SQL overrides/seed first, then hydrates live Jira REST + Teamwork Graph.
 */
export async function resolveChangeContext(
  issueKey: string,
  cloudId?: string
): Promise<HydratedChangeContext | null> {
  const seeded = await getDemoSeedRecordByIssue(issueKey);
  if (seeded) {
    return {
      record: seeded,
      pullRequests: [],
      deployments: [],
      telemetry: {
        source: 'SEED',
        twgPrCount: 0,
        twgDeploymentCount: 0,
        twgErrors: [],
        jiraFallbackUsed: false
      }
    };
  }

  return hydrateJiraChangeContext(issueKey, cloudId);
}
