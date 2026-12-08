# ChangeProof for Jira

**Zero-egress SOX ITGC, SOC 2 Type II (CC8.1), ISO 27001, and EU DORA change-control enforcement, Segregation of Duties (SoD) verification, and SHA-256 hash-chained audit evidence on Atlassian Forge.**

## Architecture

ChangeProof runs 100% inside Atlassian Forge (`nodejs22.x`, ARM64) with **zero external egress** (`Runs on Atlassian` eligible) and **zero vendor LLM API spend**:

- **Deterministic Core Engine (`src/engine/policyEngine.ts`):** Pure TypeScript control evaluator shared across all Jira UI Kit surfaces, the `jira:workflowValidator` release gate, Rovo Agent/Skill actions, and external MCP clients (`rovo:mcp`).
- **SHA-256 Hash-Chained Ledger (`@forge/sql`):** Append-only `change_ledger` table storing canonical JSON snapshots linked via `prev_hash` -> `curr_hash` (`SHA-256(prev_hash + '|' + payload_json)`), plus one-click tamper detection and Q4 audit dataset seeding.
- **Teamwork Graph + Jira REST Fallback:** Queries curated Teamwork Graph endpoints (`jiraWorkItemLinkedExternalPullRequests`, `jiraWorkItemLinkedExternalDeployments`, `atlassianUserInTeams`) with graceful Jira REST / demo-seed fallbacks for clean test sites.
- **Rovo Agent, Skill & MCP (`rovo:agent`, `rovo:skill`, `rovo:mcp`):** 6 read-only deterministic actions (`<= 10` inputs each) for conversational auditing and pre-merge IDE checks in Claude Code / Cursor.

> **External MCP Consent Note:** Invoking any ChangeProof action once inside in-product Rovo Chat persists OAuth user consent for external MCP clients (Claude Code / Cursor).

## Deterministic Controls

| Control ID | Frameworks | Enforced Rule |
|---|---|---|
| `CC8.1-PRE-APPROVAL` | SOX ITGC, SOC 2 CC8.1, DORA | Standard changes require independent approval strictly prior to production deployment (`approvedAt < deployedAt`). |
| `CC8.1-SOD-IDENTITY` | SOX ITGC, SOC 2 CC8.1, ISO 27001 | PR author cannot approve their own change or solely deploy without an independent approver (with optional cross-team SoD). |
| `CC8.1-EVIDENCE-COMPLETE` | SOC 2 CC8.1, ISO 27001 | Both test verification evidence and a rollback plan must be present before release. |
| `CC8.1-HOTFIX-RETRO-SLA` | DORA, SOC 2 CC8.1 | Emergency hotfixes must receive independent post-deploy retrospective peer review within SLA (default 48h). |
| `LEDGER-INTEGRITY` | SOX ITGC, DORA | Every Forge SQL ledger row verifies deterministically from `GENESIS` to head. |

## Development & Verification

```bash
npm install
npm test
npm run typecheck
forge lint
forge eligibility
```

See `docs/ARCHITECTURE.md`, `docs/REQUIREMENTS.md`, and `docs/SPECS.md` for full technical specifications.
