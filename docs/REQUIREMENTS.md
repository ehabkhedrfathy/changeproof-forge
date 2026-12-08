# ChangeProof — Product Requirements & Judging Rubric Alignment

## 1. Target Problem & Buyer Persona

Regulated software teams (FinTech, SaaS, banking, healthcare tech) undergoing **SOX ITGC, SOC 2 Type II (CC8.1), ISO 27001, and EU DORA** audits waste days every quarter manually stitching Jira approvals, Git PR authors, deployment timestamps, and Confluence specs into spreadsheets to prove Segregation of Duties (SoD) and unaltered change populations.

- **Primary Track:** Codegeist 2026 — *Apps for Specialized Industries*
- **Target Pricing (Post-Hackathon):** Free (<=10 users) | Standard (~$16/user/yr) | Advanced (~$24/user/yr, ~$2,100/yr at 100 users)

## 2. Functional Requirements

| ID | Requirement | Surface | Priority |
|---|---|---|---|
| **FR-01** | Evaluate 5 deterministic change controls (Pre-Deploy Approval Order, Cross-System SoD, Test/Rollback Evidence, Emergency Hotfix Retro SLA, Ledger Chain Integrity). | `src/engine/policyEngine.ts` | P0 |
| **FR-02** | Block Jira transition to `Released` / `Done` when any P0 control fails, citing exact control IDs and violating actor/timestamp. | `jira:workflowValidator` | P0 |
| **FR-03** | Persist every evaluation and approval event into an append-only SHA-256 hash-chained Forge SQL ledger. | `@forge/sql` | P0 |
| **FR-04** | Detect and pinpoint any altered ledger row via deterministic chain re-hashing, demonstrable via a one-click **"Simulate Record Tamper"** button. | `jira:projectPage` | P0 |
| **FR-05** | Provide a one-click **"Seed Q4 SOX/SOC 2 Audit Dataset"** (and one-click cleanup) so judges on blank Jira sites see compliant changes, an author-equals-approver SoD violation, and an overdue emergency hotfix immediately. | `jira:projectPage` | P0 |
| **FR-06** | Export an **Auditor Evidence Pack** (CSV/JSON population + SHA-256 manifest digest). | `jira:projectPage` | P0 |
| **FR-07** | Query Teamwork Graph curated endpoints (`jiraWorkItemLinkedExternalPullRequests`, `jiraWorkItemLinkedExternalDeployments`, `atlassianUserInTeams`) with Jira REST fallback, and sync snapshots via `graph:connector`. | Backend Resolver | P0 |
| **FR-08** | Expose 6 deterministic actions (<=10 params each) to `rovo:agent`, reusable `rovo:skill`, and `rovo:mcp` for live Claude Code / Cursor pre-merge checks. | `rovo:*` + `action` | P0 |

## 3. Non-Functional Requirements (Security, Performance, Cost — SPC)

- **Security:**
  - Zero external egress (`external.fetch.backend: []`), passing `forge eligibility` for *Runs on Atlassian*.
  - Least-privilege Jira-only scopes (no Confluence write scopes, preventing the Nov 2026 MCP `asUser()` OAuth defect).
  - Zero PII logged in console traces; zero secrets committed to Git.
- **Performance:**
  - Every Forge SQL SELECT completes in < 1s (hard limit 5s); DML < 2s (hard limit 10s).
  - Teamwork Graph pagination capped at `first: 25` with exponential backoff.
  - All Forge UI Kit text inputs implemented as **uncontrolled inputs** to avoid keystroke drops.
- **Cost (`$0`-First):**
  - Zero Forge LLM API usage (`$0` vendor AI COGS).
  - All AI interactions execute via Rovo Agent/Skill (billed to customer/judge org credits).

## 4. Codegeist 2026 Judging Rubric Proof Map (5 x 20%)

1. **Technological Implementation (20% — First Tie-Breaker):** Single deterministic TypeScript engine with 50+ passing unit tests, Forge SQL SHA-256 hash chain, Teamwork Graph curated queries + connector, live `jira:workflowValidator`, and working `rovo:mcp` invocation from Claude Code/Cursor.
2. **Design (20%):** Native Forge UI Kit badges, zero-config one-click judge sandbox seeding, clean Auditor Command Center.
3. **Potential Impact (20%):** Solves quarterly SOX/SOC 2/DORA audit pain for thousands of Data Center-to-Cloud regulated teams.
4. **Innovation / Idea (20%):** Cryptographic tamper-evident ledger inside zero-egress Forge SQL + live "Simulate Record Tamper" proof + pre-merge MCP compliance gate.
5. **Presentation (20%):** 4:30 public YouTube demo mapped to all 5 criteria + 3-minute Devpost judge verification checklist + Dual-App Marketplace Review Ticket.
