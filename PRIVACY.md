# Privacy Policy — ChangeProof for Jira

**Effective Date:** December 9, 2026  
**Operator:** Ehab Khedr (ElKhedr Software Studio)  
**Application:** ChangeProof for Jira (Atlassian Forge)  
**Canonical Web Policy:** <https://ehabkhedr.com/apps/changeproof/privacy>  
**Trust & Security Page:** <https://ehabkhedr.com/apps/changeproof/security>

> **Strict Scope Boundary:** This Privacy Policy applies exclusively to **ChangeProof for Jira** and does not apply to other applications, research portals, or advisory services on `ehabkhedr.com`.

## 1. Zero-Egress Architecture & Atlassian Platform Hosting

ChangeProof for Jira operates **100% inside Atlassian Forge** (`Runs on Atlassian`). The application runs on Atlassian's Forge runtime and Forge SQL infrastructure (with **Atlassian Cloud** acting as the platform host/processor under the customer's Atlassian agreement) and engages **zero additional operator-appointed third-party subprocessors**, zero external backend servers, and zero external analytics SDKs (`external.fetch.backend: []`, `external.fetch.client: []`).

User-initiated **Auditor Evidence Pack** downloads export audit-trail records and SHA-256 ledger row hashes locally, while administrator-enabled external MCP client calls (`rovo:mcp`, such as Claude Code or Cursor) return read-only compliance summaries, control verdicts, ledger integrity status, manifest digest, and actor identifiers (`prAuthor`, `approver`, `deployer`) strictly to that invoking session.

## 2. Data Accessed & Stored

ChangeProof accesses only the minimum least-privilege Atlassian scopes declared in `manifest.yml`:

- `read:jira-work` and `read:jira-user` — to read Jira work item summaries, labels, comments, changelogs, approvals, and actor identifiers (`accountId`) needed to evaluate SOX ITGC, SOC 2 CC8.1, ISO 27001, and DORA change controls and enforce the `jira:workflowValidator` release gate.
- `read:graph:user:atlassian` and `read:graph:issue:jira` — to read linked external pull requests, deployments, and Atlassian Team memberships via Teamwork Graph curated queries on behalf of the invoking user.
- `storage:app` (Atlassian Forge SQL) — to persist append-only SHA-256 hash-chained change-control evaluation entries (`change_ledger`) and optional sandbox demonstration records (`demo_seed_records`) containing issue keys, timestamps, control verdicts, and Atlassian Account IDs (`actor_account_id`).

## 3. AI / Rovo Processing

ChangeProof executes deterministic compliance logic in Node.js (`nodejs22.x`) without calling external LLM APIs. When invoked through Atlassian Rovo (`rovo:agent`, `rovo:skill`) or an administrator-authorized external MCP client (`rovo:mcp`), read-only actions return deterministic compliance verdicts and queried issue/actor fields to that invoking Atlassian Rovo or external MCP session.

## 4. Data Residency, Retention & Deletion

- All Forge SQL records are scoped strictly to the installed Atlassian Cloud site and Jira project.
- Project administrators and evaluators can wipe sandbox and ledger records inside a disposable test project at any time using the **Clear Sandbox** action inside **ChangeProof Auditor Command Center**.
- Uninstalling ChangeProof from an Atlassian site removes access and triggers Atlassian Forge hosted storage lifecycle cleanup.

## 5. Successor Entity Transition (ElKhedr)

Operated by Ehab Khedr (ElKhedr Software Studio). Upon formal corporate establishment of **ElKhedr**, Ehab Khedr may assign and transfer operation of ChangeProof for Jira, along with rights and obligations under this Privacy Policy and its accompanying Terms of Service, to **ElKhedr** without interruption of service or reduction in privacy protections.

## 6. Contact

- **ChangeProof Support, Privacy & Security Inquiries:** `changeproof@ehabkhedr.com` (<https://ehabkhedr.com/apps/changeproof/support>)
