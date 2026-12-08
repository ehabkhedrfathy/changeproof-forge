---
name: change-audit
description: Deterministically audit Jira changes for SOX ITGC, SOC 2 CC8.1, ISO 27001, and EU DORA Segregation of Duties (SoD), pre-deploy approval order, emergency hotfix SLAs, and SHA-256 ledger integrity.
---

# ChangeProof Deterministic Change-Control Audit Skill

## When to Use

Invoke this skill whenever an engineer, compliance officer, or auditor asks to:
- Check whether a Jira issue or pull request is ready for production release under SOX / SOC 2 CC8.1 / DORA.
- Audit a Jira project's quarterly change population for Segregation of Duties (SoD) exceptions.
- Verify cryptographic SHA-256 integrity of the ChangeProof audit ledger.
- Identify overdue emergency hotfix retrospective reviews.

## Mandatory Execution Rules

1. **Always call deterministic ChangeProof tools first.** Never infer SoD compliance or approval timestamps from prose alone:
   - `evaluate-change-control`: Evaluate a single Jira issue (`issueKey`, optional `framework`) against all deterministic controls.
   - `audit-project-population`: Summarize compliance rate and exceptions across a Jira project (`projectKey`, optional `statusFilter`).
   - `verify-hash-chain`: Recompute SHA-256 links across the Forge SQL ledger for `projectKey` to detect tampering.
   - `check-sod-separation`: Cross-verify PR author, Jira approver, and deployer identities for `issueKey`.
   - `list-hotfix-exceptions`: List emergency hotfixes missing retrospective peer review within SLA for `projectKey`.
   - `generate-evidence-summary`: Generate an auditor-ready summary and SHA-256 manifest digest for `projectKey`.
2. **Cite exact Control IDs** in every verdict:
   - `CC8.1-PRE-APPROVAL`
   - `CC8.1-SOD-IDENTITY`
   - `CC8.1-EVIDENCE-COMPLETE`
   - `CC8.1-HOTFIX-RETRO-SLA`
   - `LEDGER-INTEGRITY`
3. **Reference Policy Definitions:** Consult `references/soc2-cc81-rules.md` for exact auditor sampling expectations and remediation steps.
4. **Zero-Hallucination Output Format:** Present findings as:
   - **Verdict:** `VERIFIED` | `VIOLATION` | `PENDING_RETRO`
   - **Failed Controls:** Exact Control ID + offending actor/timestamp
   - **Remediation:** Single concrete action required to pass the `jira:workflowValidator` gate.
