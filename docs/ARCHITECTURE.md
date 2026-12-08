# ChangeProof — End-to-End Product Architecture

## 1. System Topology (Zero-Egress `Runs on Atlassian`)

ChangeProof runs 100% inside Atlassian Forge (Node.js 22.x ARM64) with zero external servers, zero outbound network fetches, and zero external databases.

```
[Jira Issue Panel / Context / Project Page]   [Jira Workflow Validator]   [Rovo Agent + Skill]   [External MCP: Claude / Cursor]
                       \                              |                            /                          /
                        +-----------------------------+---------------------------+--------------------------+
                                                      |
                                                      v
                                 +----------------------------------------+
                                 |  Deterministic Core Policy Engine      |
                                 |  src/engine/policyEngine.ts            |
                                 |  (Pure TypeScript, 50+ Unit Tests)     |
                                 +----------------------------------------+
                                    /                 |                  \
                                   v                  v                   v
                      +------------------+  +-------------------+  +------------------------+
                      | Teamwork Graph   |  | Jira REST API v3  |  | Forge SQL (Jira-scoped)|
                      | Curated Queries  |  | Fallback & Fields |  | SHA-256 Hash-Chain DB  |
                      | + graph:connector|  |                   |  | (Append-only Ledger)   |
                      +------------------+  +-------------------+  +------------------------+
```

## 2. Single Source of Truth Design

Every Atlassian surface invokes the exact same pure TypeScript module (`src/engine/policyEngine.ts`):
- **Jira Issue Panel & Context (`UI Kit`)**: Renders live verdict badges (`VERIFIED`, `VIOLATION`, `PENDING_RETRO`), Teamwork Graph PR/deployment chips, and ledger hash verification status.
- **Jira Workflow Validator (`jira:workflowValidator`)**: Intercepts transitions to `Released` / `Done` and blocks non-compliant issues with explicit control IDs and remediation guidance. Fails safely with structured diagnostics on upstream timeouts.
- **Jira Project Page (`Auditor Command Center`)**: Aggregates population compliance rate, exception queues, one-click **Seed Q4 SOX/SOC 2 Audit Dataset**, one-click **Simulate Record Tamper**, and **Auditor Evidence Pack Export** (CSV/JSON + SHA-256 manifest digest).
- **Rovo Agent & Skill (`rovo:agent`, `rovo:skill`)**: Grounded conversational auditing on customer-billed Rovo credits (`$0` vendor AI cost).
- **External MCP (`rovo:mcp`)**: Exposes the same 6 read-only verification actions to Claude Code and Cursor for pre-merge / pre-deploy compliance checks.

## 3. Forge SQL Schema (Append-Only SHA-256 Hash Chain)

Respecting Forge SQL limits (1 GiB prod storage, single SQL statement per call, 5s SELECT / 10s DML timeouts):

```sql
CREATE TABLE IF NOT EXISTS change_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_key TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  event_type TEXT NOT NULL,           -- EVALUATION | APPROVAL | RELEASE_GATE | TAMPER_TEST
  verdict TEXT NOT NULL,              -- VERIFIED | VIOLATION | PENDING_RETRO
  failed_controls_json TEXT NOT NULL, -- JSON array of failed control IDs
  actor_account_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,         -- Canonical sorted JSON snapshot
  prev_hash TEXT NOT NULL,            -- GENESIS for row 1, else prior row curr_hash
  curr_hash TEXT NOT NULL,            -- SHA-256(prev_hash + '|' + payload_json)
  created_at TEXT NOT NULL            -- ISO-8601 UTC timestamp
);

CREATE INDEX IF NOT EXISTS idx_ledger_project_id ON change_ledger (project_key, id);
CREATE INDEX IF NOT EXISTS idx_ledger_issue ON change_ledger (issue_key, created_at);

CREATE TABLE IF NOT EXISTS demo_seed_records (
  issue_key TEXT PRIMARY KEY,
  project_key TEXT NOT NULL,
  record_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

## 4. Teamwork Graph Integration & Fallback Strategy

- **Curated Queries Only:** Raw `cypherQuery` is blocked for new apps. Use curated endpoints:
  - `jiraWorkItemLinkedExternalPullRequests`
  - `jiraWorkItemLinkedExternalDeployments`
  - `atlassianUserInTeams`
- **Named Operations & Error Handling:** Every GraphQL query uses a named operation (`chp_getPrLinks`, `chp_getDeployments`, `chp_getUserTeams`). Always check `body.errors` even when HTTP status is `200 OK` (handles `DataFetchingException`).
- **Rate Limits & Blank-Site Fallback:** Keep page sizes at `first: 25`, apply exponential backoff, and automatically fall back to Jira REST / seeded demo records when a fresh judge test site has sparse Teamwork Graph edges.
- **Graph Connector (`graph:connector`):** Publishes verified Control Evidence Snapshots (`atlassian:document`, uppercase `DOCUMENT` category, `replicatesPermissions`, `syncFidelity: mirror`) linked via `issueIdOrKeys`.

## 5. Dual Forge App ID Deployment Topology

Because enabling Marketplace licensing disables Forge Sharing installation links:
- **App ID #1 (`changeproof-codegeist`):** Unlicensed, Sharing enabled -> submitted as the live Devpost judging installation link.
- **App ID #2 (`changeproof-marketplace`):** Licensed release branch -> submitted to Atlassian Marketplace under `owner@ehabkhedr.com` to generate the official Marketplace Review Ticket URL for the `$1,500` Bonus Prize.
