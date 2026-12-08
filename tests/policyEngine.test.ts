import { describe, expect, it } from 'vitest';
import {
  ChangeRecord,
  LedgerRow,
  computeLedgerHash,
  evaluateChangeControl,
  verifyHashChain
} from '../src/engine/policyEngine.js';

function makeValidRecord(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    issueKey: 'PAY-101',
    projectKey: 'PAY',
    summary: 'Payment gateway v2.4 TLS rotation',
    isEmergencyHotfix: false,
    prAuthorId: 'user-dev-1',
    prMergedAt: '2026-12-01T10:00:00.000Z',
    approverId: 'user-app-2',
    approvedAt: '2026-12-01T11:00:00.000Z',
    deployerId: 'user-rel-3',
    deployedAt: '2026-12-01T13:00:00.000Z',
    prAuthorTeams: ['team-payments'],
    approverTeams: ['team-security'],
    enforceCrossTeamSoD: false,
    hasTestEvidence: true,
    hasRollbackPlan: true,
    retroReviewedAt: null,
    retroSlaHours: 48,
    ...overrides
  };
}

function buildLedgerRows(payloads: string[]): LedgerRow[] {
  let prevHash = 'GENESIS';
  return payloads.map((payloadJson, idx) => {
    const currHash = computeLedgerHash(prevHash, payloadJson);
    const row: LedgerRow = {
      id: idx + 1,
      prevHash,
      payloadJson,
      currHash
    };
    prevHash = currHash;
    return row;
  });
}

describe('ChangeProof Policy Engine — CC8.1-PRE-APPROVAL', () => {
  it('passes when approved strictly before deployment', () => {
    const res = evaluateChangeControl(makeValidRecord(), '2026-12-01T14:00:00.000Z');
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.passed).toBe(true);
    expect(res.verdict).toBe('VERIFIED');
    expect(res.canRelease).toBe(true);
  });

  it('passes for an approved change not yet deployed', () => {
    const res = evaluateChangeControl(
      makeValidRecord({ deployedAt: null, deployerId: null }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.passed).toBe(true);
    expect(res.canRelease).toBe(true);
  });

  it('fails when approverId is missing', () => {
    const res = evaluateChangeControl(
      makeValidRecord({ approverId: null }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.passed).toBe(false);
    expect(check?.severity).toBe('BLOCKER');
    expect(check?.reason).toContain('Missing independent approval');
    expect(res.verdict).toBe('VIOLATION');
    expect(res.canRelease).toBe(false);
  });

  it('fails when approvedAt is missing', () => {
    const res = evaluateChangeControl(
      makeValidRecord({ approvedAt: null }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.passed).toBe(false);
    expect(res.canRelease).toBe(false);
  });

  it('fails when both approverId and approvedAt are missing on undeployed ticket', () => {
    const res = evaluateChangeControl(
      makeValidRecord({ approverId: null, approvedAt: null, deployedAt: null }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.passed).toBe(false);
    expect(res.verdict).toBe('VIOLATION');
  });

  it('fails when deployment occurs before Jira approval (PAY-103 scenario)', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        issueKey: 'PAY-103',
        deployedAt: '2026-12-01T10:00:00.000Z',
        approvedAt: '2026-12-01T13:00:00.000Z'
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.passed).toBe(false);
    expect(check?.reason).toContain('Deployment occurred before Jira approval timestamp');
    expect(res.verdict).toBe('VIOLATION');
    expect(res.canRelease).toBe(false);
  });

  it('fails when approvedAt equals deployedAt (not strictly before)', () => {
    const ts = '2026-12-01T12:00:00.000Z';
    const res = evaluateChangeControl(
      makeValidRecord({ approvedAt: ts, deployedAt: ts }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.passed).toBe(false);
    expect(res.canRelease).toBe(false);
  });

  it('passes when approved 1 millisecond before deployment', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        approvedAt: '2026-12-01T12:00:00.000Z',
        deployedAt: '2026-12-01T12:00:00.001Z'
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.passed).toBe(true);
  });

  it('skips CC8.1-PRE-APPROVAL check for emergency hotfixes', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        approverId: null,
        approvedAt: null,
        deployedAt: '2026-12-01T12:00:00.000Z'
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check).toBeUndefined();
  });

  it('tags CC8.1-PRE-APPROVAL with SOX, SOC2_CC81, and DORA frameworks', () => {
    const res = evaluateChangeControl(makeValidRecord(), '2026-12-01T14:00:00.000Z');
    const check = res.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');
    expect(check?.frameworkRefs).toEqual(['SOX', 'SOC2_CC81', 'DORA']);
  });
});

describe('ChangeProof Policy Engine — CC8.1-SOD-IDENTITY', () => {
  it('passes when PR author, approver, and deployer are distinct identities', () => {
    const res = evaluateChangeControl(makeValidRecord(), '2026-12-01T14:00:00.000Z');
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(true);
    expect(check?.reason).toContain('Independent Segregation of Duties verified');
  });

  it('blocks when PR author equals approver (PAY-102 scenario)', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        issueKey: 'PAY-102',
        prAuthorId: 'dev-alex',
        approverId: 'dev-alex'
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(false);
    expect(check?.severity).toBe('BLOCKER');
    expect(check?.reason).toContain('dev-alex');
    expect(res.verdict).toBe('VIOLATION');
    expect(res.canRelease).toBe(false);
  });

  it('blocks when PR author solely deploys without an approverId', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        prAuthorId: 'dev-alex',
        approverId: null,
        approvedAt: null,
        deployerId: 'dev-alex',
        deployedAt: '2026-12-01T12:00:00.000Z'
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(false);
    expect(check?.reason).toContain('deployed without independent approval');
    expect(res.verdict).toBe('VIOLATION');
    expect(res.canRelease).toBe(false);
  });

  it('allows PR author to execute deploy when an independent approver approved', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        prAuthorId: 'dev-alex',
        approverId: 'lead-sara',
        deployerId: 'dev-alex'
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(true);
    expect(res.verdict).toBe('VERIFIED');
  });

  it('allows same-team approval when enforceCrossTeamSoD is false', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        prAuthorTeams: ['team-core'],
        approverTeams: ['team-core'],
        enforceCrossTeamSoD: false
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(true);
  });

  it('blocks same-team-only approval when enforceCrossTeamSoD is true', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        prAuthorTeams: ['team-core'],
        approverTeams: ['team-core'],
        enforceCrossTeamSoD: true
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(false);
    expect(check?.reason).toContain('same Atlassian Team');
    expect(res.verdict).toBe('VIOLATION');
  });

  it('blocks when approver teams are a strict subset of author teams under cross-team SoD', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        prAuthorTeams: ['team-core', 'team-payments'],
        approverTeams: ['team-payments'],
        enforceCrossTeamSoD: true
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(false);
  });

  it('passes cross-team SoD when approver belongs to an external security/compliance team', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        prAuthorTeams: ['team-core'],
        approverTeams: ['team-core', 'team-security'],
        enforceCrossTeamSoD: true
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(true);
  });

  it('passes cross-team SoD when teams are completely disjoint', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        prAuthorTeams: ['team-checkout'],
        approverTeams: ['team-platform-sec'],
        enforceCrossTeamSoD: true
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(true);
  });

  it('does not trigger same-team failure when team lists are empty', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        prAuthorTeams: [],
        approverTeams: [],
        enforceCrossTeamSoD: true
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(true);
  });

  it('does not false-positive self-approval when both prAuthorId and approverId are null', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        prAuthorId: null,
        approverId: null,
        approvedAt: null,
        deployerId: null
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.passed).toBe(true);
  });

  it('tags CC8.1-SOD-IDENTITY with SOX, SOC2_CC81, and ISO27001 frameworks', () => {
    const res = evaluateChangeControl(makeValidRecord(), '2026-12-01T14:00:00.000Z');
    const check = res.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
    expect(check?.frameworkRefs).toEqual(['SOX', 'SOC2_CC81', 'ISO27001']);
  });
});

describe('ChangeProof Policy Engine — CC8.1-EVIDENCE-COMPLETE', () => {
  it('passes when both test evidence and rollback plan are present', () => {
    const res = evaluateChangeControl(makeValidRecord(), '2026-12-01T14:00:00.000Z');
    const check = res.checks.find((c) => c.controlId === 'CC8.1-EVIDENCE-COMPLETE');
    expect(check?.passed).toBe(true);
    expect(check?.reason).toContain('Test verification and rollback plan attached');
  });

  it('blocks when test evidence is missing', () => {
    const res = evaluateChangeControl(
      makeValidRecord({ hasTestEvidence: false }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-EVIDENCE-COMPLETE');
    expect(check?.passed).toBe(false);
    expect(check?.severity).toBe('BLOCKER');
    expect(check?.reason).toBe('Missing required artifacts: test evidence.');
    expect(res.canRelease).toBe(false);
  });

  it('blocks when rollback plan is missing', () => {
    const res = evaluateChangeControl(
      makeValidRecord({ hasRollbackPlan: false }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-EVIDENCE-COMPLETE');
    expect(check?.passed).toBe(false);
    expect(check?.reason).toBe('Missing required artifacts: rollback plan.');
    expect(res.canRelease).toBe(false);
  });

  it('lists both artifacts when both test evidence and rollback plan are missing', () => {
    const res = evaluateChangeControl(
      makeValidRecord({ hasTestEvidence: false, hasRollbackPlan: false }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-EVIDENCE-COMPLETE');
    expect(check?.passed).toBe(false);
    expect(check?.reason).toBe('Missing required artifacts: test evidence, rollback plan.');
  });

  it('tags CC8.1-EVIDENCE-COMPLETE with SOC2_CC81 and ISO27001', () => {
    const res = evaluateChangeControl(makeValidRecord(), '2026-12-01T14:00:00.000Z');
    const check = res.checks.find((c) => c.controlId === 'CC8.1-EVIDENCE-COMPLETE');
    expect(check?.frameworkRefs).toEqual(['SOC2_CC81', 'ISO27001']);
  });
});

describe('ChangeProof Policy Engine — CC8.1-HOTFIX-RETRO-SLA', () => {
  it('returns PENDING_RETRO warning and allows release within 48h SLA (PAY-104 scenario)', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        issueKey: 'PAY-104',
        isEmergencyHotfix: true,
        approverId: null,
        approvedAt: null,
        deployerId: 'user-oncall-9',
        deployedAt: '2026-12-01T08:00:00.000Z',
        retroReviewedAt: null,
        retroSlaHours: 48
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-HOTFIX-RETRO-SLA');
    expect(check?.passed).toBe(false);
    expect(check?.severity).toBe('WARNING');
    expect(check?.reason).toContain('6.0h / 48h SLA');
    expect(res.verdict).toBe('PENDING_RETRO');
    expect(res.canRelease).toBe(true);
  });

  it('stays PENDING_RETRO at exact 48.0h SLA boundary', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        approverId: null,
        approvedAt: null,
        deployedAt: '2026-12-01T00:00:00.000Z',
        retroReviewedAt: null,
        retroSlaHours: 48
      }),
      '2026-12-03T00:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-HOTFIX-RETRO-SLA');
    expect(check?.severity).toBe('WARNING');
    expect(res.verdict).toBe('PENDING_RETRO');
    expect(res.canRelease).toBe(true);
  });

  it('escalates to VIOLATION blocker when elapsed time exceeds 48h SLA (PAY-105 scenario)', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        issueKey: 'PAY-105',
        isEmergencyHotfix: true,
        approverId: null,
        approvedAt: null,
        deployerId: 'user-oncall-9',
        deployedAt: '2026-11-28T14:00:00.000Z',
        hasRollbackPlan: false,
        retroReviewedAt: null,
        retroSlaHours: 48
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-HOTFIX-RETRO-SLA');
    expect(check?.passed).toBe(false);
    expect(check?.severity).toBe('BLOCKER');
    expect(check?.reason).toContain('72.0h > 48h SLA');
    expect(res.verdict).toBe('VIOLATION');
    expect(res.canRelease).toBe(false);
  });

  it('returns VERIFIED when emergency hotfix has completed retrospective review', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        approverId: 'user-sec-2',
        approvedAt: null,
        deployedAt: '2026-11-28T14:00:00.000Z',
        retroReviewedAt: '2026-11-29T10:00:00.000Z'
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-HOTFIX-RETRO-SLA');
    expect(check?.passed).toBe(true);
    expect(res.verdict).toBe('VERIFIED');
    expect(res.canRelease).toBe(true);
  });

  it('supports custom retroSlaHours (e.g., 24h)', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        approverId: null,
        approvedAt: null,
        deployedAt: '2026-12-01T00:00:00.000Z',
        retroReviewedAt: null,
        retroSlaHours: 24
      }),
      '2026-12-02T01:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-HOTFIX-RETRO-SLA');
    expect(check?.severity).toBe('BLOCKER');
    expect(check?.reason).toContain('25.0h > 24h SLA');
    expect(res.verdict).toBe('VIOLATION');
  });

  it('does not add hotfix SLA check if hotfix has not been deployed yet', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        deployedAt: null,
        deployerId: null
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-HOTFIX-RETRO-SLA');
    expect(check).toBeUndefined();
    expect(res.verdict).toBe('VERIFIED');
  });

  it('returns VIOLATION (not PENDING_RETRO) when an active hotfix also fails SoD', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        prAuthorId: 'dev-alex',
        approverId: null,
        approvedAt: null,
        deployerId: 'dev-alex',
        deployedAt: '2026-12-01T10:00:00.000Z',
        retroReviewedAt: null
      }),
      '2026-12-01T14:00:00.000Z'
    );
    expect(res.verdict).toBe('VIOLATION');
    expect(res.canRelease).toBe(false);
  });

  it('returns VIOLATION (not PENDING_RETRO) when an active hotfix is missing rollback plan', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        approverId: null,
        approvedAt: null,
        deployerId: 'user-oncall-9',
        deployedAt: '2026-12-01T10:00:00.000Z',
        hasRollbackPlan: false,
        retroReviewedAt: null
      }),
      '2026-12-01T14:00:00.000Z'
    );
    expect(res.verdict).toBe('VIOLATION');
    expect(res.canRelease).toBe(false);
  });

  it('tags CC8.1-HOTFIX-RETRO-SLA with DORA and SOC2_CC81', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        isEmergencyHotfix: true,
        deployedAt: '2026-12-01T10:00:00.000Z'
      }),
      '2026-12-01T14:00:00.000Z'
    );
    const check = res.checks.find((c) => c.controlId === 'CC8.1-HOTFIX-RETRO-SLA');
    expect(check?.frameworkRefs).toEqual(['DORA', 'SOC2_CC81']);
  });
});

describe('ChangeProof Policy Engine — Metadata & Multi-Control Aggregation', () => {
  it('preserves issueKey and evaluatedAt timestamp on output', () => {
    const now = '2026-12-08T02:00:00.000Z';
    const res = evaluateChangeControl(makeValidRecord({ issueKey: 'FIN-42' }), now);
    expect(res.issueKey).toBe('FIN-42');
    expect(res.evaluatedAt).toBe(now);
  });

  it('reports all failed controls simultaneously when multiple controls fail', () => {
    const res = evaluateChangeControl(
      makeValidRecord({
        prAuthorId: 'dev-alex',
        approverId: 'dev-alex',
        approvedAt: '2026-12-01T15:00:00.000Z',
        deployedAt: '2026-12-01T12:00:00.000Z',
        hasTestEvidence: false,
        hasRollbackPlan: false
      }),
      '2026-12-01T16:00:00.000Z'
    );
    const failedIds = res.checks.filter((c) => !c.passed).map((c) => c.controlId);
    expect(failedIds).toEqual([
      'CC8.1-PRE-APPROVAL',
      'CC8.1-SOD-IDENTITY',
      'CC8.1-EVIDENCE-COMPLETE'
    ]);
    expect(res.verdict).toBe('VIOLATION');
    expect(res.canRelease).toBe(false);
  });
});

describe('ChangeProof Hash-Chain Ledger — computeLedgerHash & verifyHashChain', () => {
  it('produces a 64-character lowercase SHA-256 hex digest deterministically', () => {
    const h1 = computeLedgerHash('GENESIS', '{"issueKey":"PAY-101"}');
    const h2 = computeLedgerHash('GENESIS', '{"issueKey":"PAY-101"}');
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes hash when prevHash changes', () => {
    const h1 = computeLedgerHash('GENESIS', '{"issueKey":"PAY-101"}');
    const h2 = computeLedgerHash('abc123', '{"issueKey":"PAY-101"}');
    expect(h1).not.toBe(h2);
  });

  it('changes hash when payloadJson changes by a single character', () => {
    const h1 = computeLedgerHash('GENESIS', '{"verdict":"VERIFIED"}');
    const h2 = computeLedgerHash('GENESIS', '{"verdict":"VIOLATION"}');
    expect(h1).not.toBe(h2);
  });

  it('verifies an empty ledger as valid', () => {
    const result = verifyHashChain([]);
    expect(result).toEqual({
      valid: true,
      checkedRows: 0,
      brokenAtRowId: null,
      reason: 'All 0 ledger entries verified intact.'
    });
  });

  it('verifies a single GENESIS-anchored row as valid', () => {
    const rows = buildLedgerRows(['{"issueKey":"PAY-101","verdict":"VERIFIED"}']);
    const result = verifyHashChain(rows);
    expect(result.valid).toBe(true);
    expect(result.checkedRows).toBe(1);
    expect(result.brokenAtRowId).toBeNull();
  });

  it('verifies a multi-row Q4 audit chain (5 rows) as valid', () => {
    const rows = buildLedgerRows([
      '{"issueKey":"PAY-101","verdict":"VERIFIED"}',
      '{"issueKey":"PAY-102","verdict":"VIOLATION"}',
      '{"issueKey":"PAY-103","verdict":"VIOLATION"}',
      '{"issueKey":"PAY-104","verdict":"PENDING_RETRO"}',
      '{"issueKey":"PAY-105","verdict":"VIOLATION"}'
    ]);
    const result = verifyHashChain(rows);
    expect(result.valid).toBe(true);
    expect(result.checkedRows).toBe(5);
    expect(result.brokenAtRowId).toBeNull();
  });

  it('detects a non-GENESIS prevHash on row 1', () => {
    const rows = buildLedgerRows(['{"issueKey":"PAY-101"}']);
    rows[0] = {
      ...rows[0]!,
      prevHash: 'NOT_GENESIS',
      currHash: computeLedgerHash('NOT_GENESIS', rows[0]!.payloadJson)
    };
    const result = verifyHashChain(rows);
    expect(result.valid).toBe(false);
    expect(result.brokenAtRowId).toBe(1);
    expect(result.reason).toContain('Broken prev_hash link');
  });

  it('detects payload tampering on row 1 even when later rows are untouched', () => {
    const rows = buildLedgerRows(['{"a":1}', '{"a":2}', '{"a":3}']);
    rows[0] = { ...rows[0]!, payloadJson: '{"a":999}' };
    const result = verifyHashChain(rows);
    expect(result.valid).toBe(false);
    expect(result.brokenAtRowId).toBe(1);
    expect(result.reason).toContain('Payload hash mismatch');
  });

  it('pinpoints mid-chain payload tampering at the exact row ID (Simulate Record Tamper)', () => {
    const rows = buildLedgerRows(['{"a":1}', '{"a":2}', '{"a":3}', '{"a":4}']);
    rows[2] = {
      ...rows[2]!,
      payloadJson: '{"a":2,"verdict":"VERIFIED"}'
    };
    const result = verifyHashChain(rows);
    expect(result.valid).toBe(false);
    expect(result.checkedRows).toBe(4);
    expect(result.brokenAtRowId).toBe(3);
    expect(result.reason).toContain('row 3');
  });

  it('pinpoints tampering at the final row of the chain', () => {
    const rows = buildLedgerRows(['{"a":1}', '{"a":2}', '{"a":3}']);
    rows[2] = { ...rows[2]!, currHash: '0'.repeat(64) };
    const result = verifyHashChain(rows);
    expect(result.valid).toBe(false);
    expect(result.brokenAtRowId).toBe(3);
  });

  it('detects broken prevHash link when a middle row is deleted', () => {
    const rows = buildLedgerRows(['{"a":1}', '{"a":2}', '{"a":3}']);
    const truncated = [rows[0]!, rows[2]!];
    const result = verifyHashChain(truncated);
    expect(result.valid).toBe(false);
    expect(result.brokenAtRowId).toBe(3);
    expect(result.reason).toContain('Broken prev_hash link');
  });

  it('detects row reordering', () => {
    const rows = buildLedgerRows(['{"a":1}', '{"a":2}', '{"a":3}']);
    const reordered = [rows[0]!, rows[2]!, rows[1]!];
    const result = verifyHashChain(reordered);
    expect(result.valid).toBe(false);
    expect(result.brokenAtRowId).toBe(3);
  });

  it('detects silent payload + currHash rewrite on a middle row because the next row prevHash breaks', () => {
    const rows = buildLedgerRows(['{"a":1}', '{"a":2}', '{"a":3}']);
    const tamperedPayload = '{"a":999}';
    rows[1] = {
      ...rows[1]!,
      payloadJson: tamperedPayload,
      currHash: computeLedgerHash(rows[1]!.prevHash, tamperedPayload)
    };
    const result = verifyHashChain(rows);
    expect(result.valid).toBe(false);
    expect(result.brokenAtRowId).toBe(3);
  });
});

describe('ChangeProof Demo Seed Dataset (PAY-101..PAY-105) Contract', () => {
  const now = '2026-12-08T02:00:00.000Z';

  it('evaluates PAY-101..PAY-105 with expected verdicts', () => {
    const records: ChangeRecord[] = [
      makeValidRecord({ issueKey: 'PAY-101' }),
      makeValidRecord({ issueKey: 'PAY-102', prAuthorId: 'dev-alex', approverId: 'dev-alex' }),
      makeValidRecord({
        issueKey: 'PAY-103',
        deployedAt: '2026-12-01T10:00:00.000Z',
        approvedAt: '2026-12-01T13:00:00.000Z'
      }),
      makeValidRecord({
        issueKey: 'PAY-104',
        isEmergencyHotfix: true,
        approverId: null,
        approvedAt: null,
        deployerId: 'oncall-1',
        deployedAt: '2026-12-07T20:00:00.000Z'
      }),
      makeValidRecord({
        issueKey: 'PAY-105',
        isEmergencyHotfix: true,
        approverId: null,
        approvedAt: null,
        deployerId: 'oncall-1',
        deployedAt: '2026-12-05T02:00:00.000Z',
        hasRollbackPlan: false
      })
    ];

    const verdicts = records.map((r) => evaluateChangeControl(r, now).verdict);
    expect(verdicts).toEqual(['VERIFIED', 'VIOLATION', 'VIOLATION', 'PENDING_RETRO', 'VIOLATION']);
  });
});
