# ChangeProof — Technical Specifications & Contracts

## 1. Core TypeScript Interfaces

```ts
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
  prMergedAt: string | null;       // ISO-8601
  approverId: string | null;
  approvedAt: string | null;       // ISO-8601
  deployerId: string | null;
  deployedAt: string | null;       // ISO-8601
  prAuthorTeams: string[];
  approverTeams: string[];
  enforceCrossTeamSoD: boolean;
  hasTestEvidence: boolean;
  hasRollbackPlan: boolean;
  retroReviewedAt: string | null;  // ISO-8601 (required for hotfixes)
  retroSlaHours: number;           // default 48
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
```

## 2. Deterministic Control Rules

1. **`CC8.1-PRE-APPROVAL` (SOX, SOC 2 CC8.1, DORA):**
   - For standard changes (`!isEmergencyHotfix`), `approvedAt` MUST exist and `Date.parse(approvedAt) < Date.parse(deployedAt)` (when deployed).
   - For emergency hotfixes, pre-approval may be bypassed only if `CC8.1-HOTFIX-RETRO-SLA` is tracked.
2. **`CC8.1-SOD-IDENTITY` (SOX, SOC 2 CC8.1, ISO 27001):**
   - `prAuthorId` MUST NOT equal `approverId`.
   - `prAuthorId` MUST NOT be the sole `deployerId` without an independent `approverId`.
   - If `enforceCrossTeamSoD` is enabled, `prAuthorTeams` and `approverTeams` must not overlap exclusively on the same single team.
3. **`CC8.1-EVIDENCE-COMPLETE` (SOC 2 CC8.1, ISO 27001):**
   - Both `hasTestEvidence === true` and `hasRollbackPlan === true` must hold before release.
4. **`CC8.1-HOTFIX-RETRO-SLA` (DORA, SOC 2 CC8.1):**
   - If `isEmergencyHotfix === true` and `deployedAt` exists:
     - If `retroReviewedAt` is null and elapsed hours <= `retroSlaHours` (48h) -> verdict `PENDING_RETRO` (warning).
     - If `retroReviewedAt` is null and elapsed hours > `retroSlaHours` -> `VIOLATION` (blocker).
5. **`LEDGER-INTEGRITY` (SOX, DORA):**
   - Every row `i` in `change_ledger` for a `projectKey` must satisfy `row[i].prev_hash === (i === 0 ? 'GENESIS' : row[i-1].curr_hash)` and `row[i].curr_hash === sha256(row[i].prev_hash + '|' + row[i].payload_json)`.
   - First mismatching row ID is returned explicitly as `brokenAtRowId`.

## 3. One-Click Demo Seed Dataset ("Seed Q4 SOX/SOC 2 Audit Dataset")

Must seed 5 realistic issues into `demo_seed_records` + `change_ledger`:
1. **`PAY-101` (`VERIFIED`):** Standard payment gateway upgrade; independent PR author vs. approver; approved 2h before deploy; test & rollback evidence attached.
2. **`PAY-102` (`VIOLATION` — SoD Breach):** Developer `dev-alex` authored PR #418 AND approved Jira ticket `PAY-102` -> blocked by `CC8.1-SOD-IDENTITY`.
3. **`PAY-103` (`VIOLATION` — Post-Deploy Approval):** Deployed to prod 3 hours BEFORE approval timestamp -> blocked by `CC8.1-PRE-APPROVAL`.
4. **`PAY-104` (`PENDING_RETRO` — Active Emergency Hotfix):** P1 checkout fix deployed 6 hours ago; awaiting independent peer review within 48h SLA.
5. **`PAY-105` (`VIOLATION` — Overdue Hotfix + Missing Rollback):** Emergency hotfix deployed 72 hours ago with no retrospective review and no rollback plan.

## 4. UI Kit & MCP Constraints

- **UI Kit Forms:** Use uncontrolled inputs (`defaultValue`, submit via form handler) to prevent keystroke loss.
- **MCP Actions:** 6 read-only actions (`evaluate-change-control`, `audit-project-population`, `verify-hash-chain`, `check-sod-separation`, `list-hotfix-exceptions`, `generate-evidence-summary`), each with 1–2 inputs (well under the 10-input ceiling).
- **External MCP Consent Note:** Document in README that invoking any action once inside in-product Rovo Chat persists OAuth user consent for external MCP clients (Claude Code / Cursor).
