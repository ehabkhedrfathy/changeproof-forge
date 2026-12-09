# ChangeProof for Jira

**Zero-egress SOX ITGC, SOC 2 Type II (CC8.1), ISO 27001, and EU DORA change-control enforcement, Segregation of Duties (SoD) verification, and SHA-256 hash-chained audit evidence on Atlassian Forge.**

## Architecture

ChangeProof runs 100% inside Atlassian Forge (`nodejs22.x`, ARM64) with **zero external egress** (`Runs on Atlassian` eligible) and **zero vendor LLM API spend**:

- **Deterministic Core Engine (`src/engine/policyEngine.ts`):** Pure TypeScript control evaluator shared across all Jira UI Kit surfaces, the `jira:workflowValidator` release gate, Rovo Agent/Skill actions, and external MCP clients (`rovo:mcp`).
- **SHA-256 Hash-Chained Ledger (`@forge/sql`):** Append-only `change_ledger` table storing canonical JSON snapshots ordered monotonically by `(project_key, seq_no)` and linked via `prev_hash` -> `curr_hash` (`SHA-256(prev_hash + '|' + payload_json)`), plus one-click tamper detection and Q4 audit dataset seeding.
- **Teamwork Graph + Jira REST Fallback (`src/graph/teamworkGraph.ts`):** Queries curated Teamwork Graph endpoints (`jiraWorkItemLinkedExternalPullRequests`, `jiraWorkItemLinkedExternalDeployments`, `atlassianUserInTeams`) with named `chp_*` operations, `first: 25`, exponential backoff, HTTP 200 `body.errors` checks, and graceful Jira REST / demo-seed fallbacks for clean test sites.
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

## 3-Minute Judge Verification Checklist

1. **Open ChangeProof Auditor Command Center (Disposable Test Project Only):** Create or open a dedicated sandbox/test Jira project (never a production project with live audit history, because seeding resets that project's ledger) and select **`ChangeProof Auditor Command Center`**.
2. **Seed Q4 Audit Population:** Click **Seed Q4 SOX/SOC 2 Audit Dataset** to populate 5 realistic changes (`-101` `VERIFIED`, `-102` SoD `VIOLATION`, `-103` late-approval `VIOLATION`, `-104` active hotfix `PENDING_RETRO`, `-105` overdue hotfix `VIOLATION`) and verify the green **SHA-256 Hash Chain Verified Intact (5 rows)** banner.
3. **Verify Tamper Detection:** Click **Simulate Record Tamper** -> confirm the red **TAMPER ALERT** pinpoints the exact altered ledger row ID. Click **Seed Q4 SOX/SOC 2 Audit Dataset** again to restore a clean chain.
4. **Export Auditor Evidence Pack:** Click **Export Auditor Evidence Pack** and open the **Auditor Evidence Pack** tab to inspect the RFC 4180 CSV, JSON trail, and SHA-256 manifest digest.
5. **Test Issue Panel & SoD Gate:** Open any Jira issue -> open **Apps -> ChangeProof Audit Gate** (and right-sidebar **ChangeProof SoD Status**), record a PR Author and Approver, and click **Evaluate & Append to Ledger** to watch the live verdict and Forge SQL chain update.
6. **Ask Rovo Compliance Officer:** Click **Ask Rovo Compliance Officer** and run: *"Audit Q4 CC8.1 SoD exceptions and explain every violation"*.

## Dual Forge App ID & Edition Strategy (Source-Available Evaluation vs. Marketplace)

ChangeProof maintains separate distribution tracks (operated by **Ehab Khedr / ElKhedr Software Studio**):

- **App ID #1 — Public Evaluation / Codegeist 2026 Edition (`main`):** Unlicensed (`licensing` omitted) with Forge **Sharing** enabled in this public source-available repository so hackathon judges and reviewers can inspect the deterministic core engine, SHA-256 ledger, `jira:workflowValidator`, tests, and 6 Rovo/MCP actions (no open-source reuse license granted unless explicitly published later; supplied as-is without commercial SLA).
- **App ID #2 — Commercial Marketplace Edition (`release/marketplace`):** Separate Atlassian Marketplace listing (`Paid via Atlassian`, `Runs on Atlassian`) designed for managed enterprise teams with commercial support SLAs.

## Trust, Legal & Support Links

- **Product Studio Hub:** <https://ehabkhedr.com/apps/changeproof>
- **Privacy Policy (`Runs on Atlassian`):** <https://ehabkhedr.com/apps/changeproof/privacy> ([`PRIVACY.md`](./PRIVACY.md))
- **Terms of Service / EULA:** <https://ehabkhedr.com/apps/changeproof/terms> ([`TERMS.md`](./TERMS.md))
- **Security & Manifest Scopes:** <https://ehabkhedr.com/apps/changeproof/security>
- **Support (`48h` business SLA — Commercial Marketplace Edition only; community GitHub Issues best-effort for evaluation builds):** <https://ehabkhedr.com/apps/changeproof/support> (`changeproof@ehabkhedr.com`)

## Development & Verification

```bash
npm install
npm test
npm run typecheck
forge lint
forge eligibility --environment development
```

See `docs/ARCHITECTURE.md`, `docs/REQUIREMENTS.md`, and `docs/SPECS.md` for full technical specifications.
