# Privacy Policy — ChangeProof for Jira

**Effective Date:** December 8, 2026  
**Owner / Publisher:** Ehab Khedr (`owner@ehabkhedr.com`)  
**Application:** ChangeProof for Jira (Atlassian Forge)

## 1. Zero-Egress Architecture

ChangeProof for Jira operates **100% inside Atlassian Forge** (`Runs on Atlassian`). The application declares zero external network egress (`external.fetch.backend: []`, `external.fetch.client: []`), operates no external backend servers, and never transmits Jira, Teamwork Graph, or audit ledger data outside Atlassian's cloud infrastructure.

## 2. Data Accessed & Stored

ChangeProof accesses only the minimum least-privilege Atlassian scopes declared in `manifest.yml`:

- `read:jira-work` and `read:jira-user` — to read Jira work item metadata, changelogs, approvals, and actor identifiers needed to evaluate SOX ITGC, SOC 2 CC8.1, ISO 27001, and DORA change controls.
- `read:graph:user:atlassian` and `read:graph:issue:jira` — to read linked pull requests, deployments, and team memberships via Atlassian Teamwork Graph curated queries on behalf of the invoking user.
- `storage:app` (Atlassian Forge SQL) — to persist append-only SHA-256 hash-chained change-control evaluation entries (`change_ledger`) and optional sandbox demonstration records (`demo_seed_records`) containing issue keys, timestamps, control verdicts, and Atlassian Account IDs (`actor_account_id`).

## 3. AI / Rovo Processing

ChangeProof executes deterministic compliance logic in Node.js without calling external LLM APIs. When invoked through Atlassian Rovo (`rovo:agent`, `rovo:skill`, `rovo:mcp`), natural-language interactions occur strictly inside the customer's Atlassian Rovo boundary using deterministic read-only actions.

## 4. Data Retention & Deletion

- All Forge SQL records are scoped strictly to the installed Atlassian site and project.
- Project administrators and evaluators can delete sandbox/ledger records at any time using the **Clear Sandbox** action inside **ChangeProof Auditor Command Center**.
- Uninstalling ChangeProof from an Atlassian site removes access and triggers Atlassian Forge hosted storage lifecycle cleanup.

## 5. Contact

For privacy, security, or data erasure inquiries, contact **`owner@ehabkhedr.com`**.
