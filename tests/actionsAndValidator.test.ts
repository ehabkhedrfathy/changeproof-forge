import { describe, expect, it, vi } from 'vitest';
import { handleAction, type ActionDependencies } from '../src/actions/index';
import { computeLedgerHash } from '../src/engine/policyEngine';
import { buildDemoSeedRecords } from '../src/ledger/hashLedger';
import { evaluateWorkflowGate } from '../src/validators/releaseGate';

const fixedNow = '2026-12-08T03:00:00.000Z';

function buildDeps(): ActionDependencies {
  const records = buildDemoSeedRecords('PAY', Date.parse(fixedNow));
  return {
    resolveContext: async (issueKey) => {
      const found = records.find((r) => r.issueKey === issueKey);
      if (!found) return null;
      return {
        record: found,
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
    },
    listRecords: async () => records,
    listLedgerRows: async () => [
      {
        id: 1,
        projectKey: 'PAY',
        issueKey: 'PAY-101',
        eventType: 'EVALUATION',
        verdict: 'VERIFIED',
        failedControlsJson: '[]',
        actorAccountId: 'seed',
        payloadJson: '{"issueKey":"PAY-101"}',
        prevHash: 'GENESIS',
        currHash: computeLedgerHash('GENESIS', '{"issueKey":"PAY-101"}'),
        createdAt: fixedNow
      }
    ],
    verifyLedger: async () => ({
      valid: true,
      checkedRows: 1,
      brokenAtRowId: null,
      reason: 'All 1 ledger entries verified intact.'
    }),
    nowIso: () => fixedNow
  };
}

describe('ChangeProof Rovo & MCP Actions', () => {
  it('evaluates a single issue via evaluate-change-control', async () => {
    const res = await handleAction(
      { issueKey: 'PAY-101', context: { moduleKey: 'evaluate-change-control' } },
      buildDeps()
    );
    expect(res.found).toBe(true);
    expect(res.verdict).toBe('VERIFIED');
    expect(res.canRelease).toBe(true);
  });

  it('filters checks by compliance framework on evaluate-change-control', async () => {
    const res = await handleAction(
      { issueKey: 'PAY-102', framework: 'ISO27001', context: { moduleKey: 'evaluate-change-control' } },
      buildDeps()
    );
    expect(res.verdict).toBe('VIOLATION');
    const checks = res.checks as Array<{ controlId: string }>;
    expect(checks.map((c) => c.controlId)).toEqual(['CC8.1-SOD-IDENTITY', 'CC8.1-EVIDENCE-COMPLETE']);
  });

  it('audits project population and filters by statusFilter', async () => {
    const res = await handleAction(
      { projectKey: 'PAY', statusFilter: 'VIOLATION', context: { moduleKey: 'audit-project-population' } },
      buildDeps()
    );
    expect(res.totalEvaluated).toBe(5);
    expect(res.violationCount).toBe(3);
    expect((res.results as unknown[]).length).toBe(3);
  });

  it('verifies hash chain integrity and detects tampering via verify-hash-chain', async () => {
    const deps = buildDeps();
    deps.verifyLedger = async () => ({
      valid: false,
      checkedRows: 5,
      brokenAtRowId: 3,
      reason: 'Payload hash mismatch at row 3.'
    });
    const res = await handleAction(
      { projectKey: 'PAY', context: { moduleKey: 'verify-hash-chain' } },
      deps
    );
    expect(res.verdict).toBe('VIOLATION');
    expect(res.controlId).toBe('LEDGER-INTEGRITY');
    expect(res.remediation).toContain('brokenAtRowId');
  });

  it('checks Segregation of Duties via check-sod-separation', async () => {
    const res = await handleAction(
      { issueKey: 'PAY-102', context: { moduleKey: 'check-sod-separation' } },
      buildDeps()
    );
    expect(res.verdict).toBe('VIOLATION');
    expect(res.prAuthorId).toBe('dev-alex');
    expect(res.approverId).toBe('dev-alex');
    expect(res.remediation).toContain('independent reviewer');
  });

  it('lists overdue/active emergency hotfixes via list-hotfix-exceptions', async () => {
    const res = await handleAction(
      { projectKey: 'PAY', context: { moduleKey: 'list-hotfix-exceptions' } },
      buildDeps()
    );
    expect(res.exceptionCount).toBe(2);
  });

  it('generates evidence pack summary + SHA-256 digest via generate-evidence-summary', async () => {
    const res = await handleAction(
      { projectKey: 'PAY', context: { moduleKey: 'generate-evidence-summary' } },
      buildDeps()
    );
    expect(res.recordCount).toBe(5);
    expect(typeof res.manifestSha256).toBe('string');
    expect((res.manifestSha256 as string).length).toBe(64);
  });
});

describe('ChangeProof Workflow Release Gate Validator', () => {
  it('allows transition when all controls pass', async () => {
    const deps = buildDeps();
    const logGateEvent = vi.fn().mockResolvedValue({});
    const gate = await evaluateWorkflowGate(
      { issue: { id: '1', key: 'PAY-101' }, user: { accountId: 'rel-1' } },
      { resolveContext: deps.resolveContext, logGateEvent, nowIso: deps.nowIso }
    );
    expect(gate).toEqual({ result: true });
    expect(logGateEvent).toHaveBeenCalledTimes(1);
  });

  it('blocks transition citing exact Control IDs on SoD violation (PAY-102)', async () => {
    const deps = buildDeps();
    const gate = await evaluateWorkflowGate(
      { issue: { id: '2', key: 'PAY-102' } },
      { resolveContext: deps.resolveContext, logGateEvent: vi.fn().mockResolvedValue({}), nowIso: deps.nowIso }
    );
    expect(gate.result).toBe(false);
    expect(gate.errorMessage).toContain('CC8.1-SOD-IDENTITY');
  });

  it('still enforces block even if SQL ledger logging throws', async () => {
    const deps = buildDeps();
    const gate = await evaluateWorkflowGate(
      { issue: { id: '3', key: 'PAY-103' } },
      {
        resolveContext: deps.resolveContext,
        logGateEvent: vi.fn().mockRejectedValue(new Error('SQL timeout')),
        nowIso: deps.nowIso
      }
    );
    expect(gate.result).toBe(false);
    expect(gate.errorMessage).toContain('CC8.1-PRE-APPROVAL');
  });

  it('fails safely when no issue key or evidence is present', async () => {
    const gateMissingKey = await evaluateWorkflowGate(
      {},
      { resolveContext: vi.fn(), logGateEvent: vi.fn(), nowIso: () => fixedNow }
    );
    expect(gateMissingKey.result).toBe(false);

    const gateNoRecord = await evaluateWorkflowGate(
      { issue: { key: 'PAY-999' } },
      { resolveContext: vi.fn().mockResolvedValue(null), logGateEvent: vi.fn(), nowIso: () => fixedNow }
    );
    expect(gateNoRecord.result).toBe(false);
    expect(gateNoRecord.errorMessage).toContain('No change-control evidence found');
  });
});
