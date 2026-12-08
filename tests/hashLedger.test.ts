import { describe, expect, it } from 'vitest';
import { evaluateChangeControl } from '../src/engine/policyEngine.js';
import {
  LEDGER_MIGRATIONS,
  buildDemoSeedRecords,
  canonicalizePayload
} from '../src/ledger/hashLedger.js';

describe('ChangeProof Hash Ledger Helpers', () => {
  it('canonicalizes nested object keys deterministically regardless of insertion order', () => {
    const a = canonicalizePayload({ b: 1, a: { z: true, m: 'ok' } });
    const b = canonicalizePayload({ a: { m: 'ok', z: true }, b: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"m":"ok","z":true},"b":1}');
  });

  it('defines single-statement MySQL DDL migrations without semicolons inside statements', () => {
    expect(LEDGER_MIGRATIONS.length).toBe(2);
    for (const migration of LEDGER_MIGRATIONS) {
      expect(migration.statement.includes(';')).toBe(false);
      expect(migration.statement.toUpperCase()).toContain('CREATE TABLE IF NOT EXISTS');
    }
  });

  it('builds 5 Q4 audit demo records covering VERIFIED, VIOLATION, and PENDING_RETRO', () => {
    const nowMs = Date.parse('2026-12-08T02:00:00.000Z');
    const records = buildDemoSeedRecords('PAY', nowMs);
    expect(records.map((r) => r.issueKey)).toEqual([
      'PAY-101',
      'PAY-102',
      'PAY-103',
      'PAY-104',
      'PAY-105'
    ]);

    const verdicts = records.map((r) => evaluateChangeControl(r, new Date(nowMs).toISOString()).verdict);
    expect(verdicts).toEqual(['VERIFIED', 'VIOLATION', 'VIOLATION', 'PENDING_RETRO', 'VIOLATION']);
  });
});
