import { evaluateChangeControl } from '../engine/policyEngine';
import { appendLedgerEntry, resolveChangeContext } from '../ledger/hashLedger';
import type { HydratedChangeContext } from '../types';

export interface WorkflowValidatorEvent {
  issue?: {
    id?: string;
    key?: string;
  };
  context?: {
    cloudId?: string;
  };
  user?: {
    accountId?: string;
  };
  transition?: {
    from?: { id?: string };
    to?: { id?: string };
  };
}

export interface ValidatorDependencies {
  resolveContext: (issueKey: string, cloudId?: string) => Promise<HydratedChangeContext | null>;
  logGateEvent: typeof appendLedgerEntry;
  nowIso: () => string;
}

const defaultDeps: ValidatorDependencies = {
  resolveContext: resolveChangeContext,
  logGateEvent: appendLedgerEntry,
  nowIso: () => new Date().toISOString()
};

/**
 * Enforces SOX / SOC 2 CC8.1 / DORA release controls on Jira workflow transitions.
 */
export async function evaluateWorkflowGate(
  event: WorkflowValidatorEvent,
  deps: ValidatorDependencies = defaultDeps
): Promise<{ result: boolean; errorMessage?: string }> {
  const issueKey = event.issue?.key;
  if (!issueKey) {
    return {
      result: false,
      errorMessage: 'ChangeProof Release Gate failed safely: missing issue key on transition event.'
    };
  }

  const projectKey = issueKey.split('-')[0] || 'KAN';

  try {
    const hydrated = await deps.resolveContext(issueKey, event.context?.cloudId);
    if (!hydrated) {
      // If no record/issue metadata exists yet on a brand-new site, fail open only when clearly unconfigured?
      // No: return actionable remediation so auditors know evidence is missing.
      return {
        result: false,
        errorMessage: `ChangeProof Release Gate blocked ${issueKey}: No change-control evidence found. Open the ChangeProof Audit Gate panel to record PR author, approval, test evidence, and rollback plan.`
      };
    }

    const evaluation = evaluateChangeControl(hydrated.record, deps.nowIso());
    const failedBlockers = evaluation.checks.filter((c) => !c.passed && c.severity === 'BLOCKER');

    try {
      await deps.logGateEvent({
        projectKey: hydrated.record.projectKey || projectKey,
        issueKey,
        eventType: 'RELEASE_GATE',
        verdict: evaluation.verdict,
        failedControls: failedBlockers.map((c) => c.controlId),
        actorAccountId: event.user?.accountId ?? 'jira-workflow-validator',
        payload: {
          issueKey,
          verdict: evaluation.verdict,
          canRelease: evaluation.canRelease,
          transitionTo: event.transition?.to?.id ?? null,
          evaluatedAt: evaluation.evaluatedAt
        },
        createdAt: evaluation.evaluatedAt
      });
    } catch {
      // Never crash the transition validator solely due to secondary telemetry logging; policy verdict still enforces.
    }

    if (evaluation.canRelease) {
      return { result: true };
    }

    const details = failedBlockers.map((c) => `[${c.controlId}] ${c.reason}`).join(' | ');
    return {
      result: false,
      errorMessage: `ChangeProof Release Gate blocked ${issueKey}: ${details}`
    };
  } catch (err) {
    return {
      result: false,
      errorMessage: `ChangeProof Release Gate failed safely on evaluation error: ${
        err instanceof Error ? err.message : 'unknown error'
      }`
    };
  }
}

export async function handler(
  event: WorkflowValidatorEvent
): Promise<{ result: boolean; errorMessage?: string }> {
  return evaluateWorkflowGate(event);
}
