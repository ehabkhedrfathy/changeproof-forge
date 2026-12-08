import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { computeLedgerHash, evaluateChangeControl } from '../src/engine/policyEngine';
import { buildEvidencePack } from '../src/export/evidencePack';
import { buildDemoSeedRecords } from '../src/ledger/hashLedger';
import type { StoredLedgerRow } from '../src/types';

describe('Auditor Evidence Pack Exporter', () => {
  const nowIso = '2026-12-08T03:00:00.000Z';

  it('generates deterministic CSV, JSON, and SHA-256 manifest digest', () => {
    const records = buildDemoSeedRecords('KAN', Date.parse(nowIso));
    const evaluations = records.map((r) => evaluateChangeControl(r, nowIso));
    const prev = 'GENESIS';
    const payloadJson = '{"issueKey":"KAN-101"}';
    const ledgerRows: StoredLedgerRow[] = [
      {
        id: 1,
        projectKey: 'KAN',
        issueKey: 'KAN-101',
        eventType: 'EVALUATION',
        verdict: 'VERIFIED',
        failedControlsJson: '[]',
        actorAccountId: 'system-seed',
        payloadJson,
        prevHash: prev,
        currHash: computeLedgerHash(prev, payloadJson),
        createdAt: nowIso
      }
    ];

    const pack = buildEvidencePack({
      projectKey: 'KAN',
      records,
      evaluations,
      ledgerRows,
      integrity: { valid: true, checkedRows: 1, brokenAtRowId: null, reason: 'ok' },
      generatedAt: nowIso
    });

    const expectedSha = createHash('sha256').update(pack.jsonContent).digest('hex');
    expect(pack.manifestSha256).toBe(expectedSha);
    expect(pack.recordCount).toBe(5);
    expect(pack.summary.verified).toBe(1);
    expect(pack.summary.violation).toBe(3);
    expect(pack.summary.pendingRetro).toBe(1);
    expect(pack.summary.complianceRatePct).toBe(20);
    expect(pack.csvContent.split('\n').length).toBe(6);
    expect(pack.csvContent).toContain('KAN-102');
    expect(pack.csvContent).toContain('CC8.1-SOD-IDENTITY');
  });

  it('escapes commas and double quotes in CSV summaries cleanly (RFC 4180)', () => {
    const records = buildDemoSeedRecords('KAN', Date.parse(nowIso));
    records[0] = {
      ...records[0]!,
      summary: 'Update "TLS", cipher suite'
    };
    const evaluations = records.map((r) => evaluateChangeControl(r, nowIso));
    const pack = buildEvidencePack({
      projectKey: 'KAN',
      records,
      evaluations,
      ledgerRows: [],
      integrity: { valid: false, checkedRows: 2, brokenAtRowId: 2, reason: 'Tampered' },
      generatedAt: nowIso
    });

    expect(pack.csvContent).toContain('"Update ""TLS"", cipher suite"');
    expect(pack.integrityValid).toBe(false);
    expect(pack.brokenAtRowId).toBe(2);
  });
});
