import { evaluateChangeControl } from '../engine/policyEngine.js';
import { listDemoSeedRecords } from '../ledger/hashLedger.js';

interface ValidatorEvent {
  issue?: {
    key?: string;
    fields?: {
      project?: {
        key?: string;
      };
      summary?: string;
    };
  };
}

export async function handler(event: ValidatorEvent): Promise<{ result: boolean; errorMessage?: string }> {
  const issueKey = event.issue?.key ?? 'UNKNOWN';
  const projectKey = event.issue?.fields?.project?.key ?? issueKey.split('-')[0] ?? 'PAY';

  try {
    const records = await listDemoSeedRecords(projectKey);
    const matched = records.find((r) => r.issueKey === issueKey);

    if (!matched) {
      return { result: true };
    }

    const evaluation = evaluateChangeControl(matched, new Date().toISOString());
    if (evaluation.canRelease) {
      return { result: true };
    }

    const failed = evaluation.checks
      .filter((c) => !c.passed && c.severity === 'BLOCKER')
      .map((c) => `[${c.controlId}] ${c.reason}`)
      .join(' | ');

    return {
      result: false,
      errorMessage: `ChangeProof Release Gate blocked ${issueKey}: ${failed}`
    };
  } catch (err) {
    return {
      result: false,
      errorMessage: `ChangeProof Release Gate failed safely on evaluation error: ${err instanceof Error ? err.message : 'unknown error'}`
    };
  }
}
