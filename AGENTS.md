# ChangeProof — Antigravity Coding Agent Instructions

## Mission

Build **ChangeProof for Jira**, a zero-egress Atlassian Forge application for **SOX ITGC, SOC 2 Type II (CC8.1), ISO 27001, and EU DORA** change control, cross-system Segregation of Duties (SoD) enforcement, and SHA-256 hash-chained audit evidence targeting the **Codegeist 2026 — Apps for Specialized Industries** track.

## Read First (Every Session)

1. `docs/ARCHITECTURE.md` — System topology, Forge SQL schema, Teamwork Graph queries, and Dual-App-ID split.
2. `docs/REQUIREMENTS.md` — Functional/non-functional requirements, SPC guardrails, and judging rubric proof map.
3. `docs/SPECS.md` — Deterministic policy rules, TypeScript contracts, UI Kit components, and MCP/Rovo action schemas.
4. `manifest.yml` — Forge module declarations and least-privilege scopes.

## Non-Negotiable Engineering Guardrails (Late-2026 Forge Landmines)

1. **Single Deterministic Core Engine:** Every surface (`jira:issuePanel`, `jira:issueContext`, `jira:projectPage`, `jira:workflowValidator`, `rovo:agent`, `rovo:mcp`) MUST call `src/engine/policyEngine.ts`. Never duplicate rule logic in UI or prompt text.
2. **Zero External Egress (`Runs on Atlassian`):** Never add external fetch URLs, external databases, or remote MCP servers (`rovo:agentConnector`). Run `forge eligibility` after any `manifest.yml` edit.
3. **Zero Forge LLM API Calls (`$0` AI Cost):** Never call Forge LLM APIs (0 free credits). Keep verification 100% deterministic in Node.js 22/24 and let `rovo:agent` / `rovo:skill` handle natural-language reasoning on customer-billed Rovo credits.
4. **No Confluence Write Scopes (Nov 2026 MCP Bug):** Keep the app strictly **Jira-anchored** on Forge SQL. Requesting both Jira and Confluence OAuth scopes breaks external MCP `asUser()` calls with `MCP_UNAUTHENTICATED`.
5. **Teamwork Graph Safety:**
   - Use **Curated Queries** only (raw `cypherQuery` is blocked for new apps).
   - Every GraphQL operation MUST have a named operation formatted `chp_<operationName>` (e.g., `chp_getPrLinks`). Always inspect `payload.errors` even when `res.ok === true` (HTTP 200 `DataFetchingException` trap).
   - Cap pagination at `first: 25`, use exponential backoff, and always implement a Jira REST fallback so blank judge sites never crash.
6. **MCP Action Parameter Ceiling:** Keep every `action` module at `<= 10` input parameters.
7. **Forge UI Kit Stability:** Use **uncontrolled inputs** for text fields/forms to avoid keystroke drops across the Forge bridge.
8. **Forge SQL Limits:** Single SQL statement per query, 5s SELECT / 10s DML timeout, 1 GiB prod limit.
9. **Dual Forge App ID Rule:** Never add `licensing.enabled: true` to the Devpost judging App ID (`App ID #1`), or Sharing links permanently break. Use `App ID #2` for Marketplace review submission.
10. **Clean Repo Hygiene:** Zero secrets, zero hardcoded personal tokens, and zero local absolute filesystem paths in any tracked file.

## Build & Verification Commands

- Connect Atlassian Forge MCP Server in Antigravity (`https://mcp.atlassian.com/v1/forge/mcp`) before modifying Forge SDK calls.
- Unit tests: `npm test` (target 50+ deterministic policy & hash-chain tests before UI polish).
- Typecheck & lint: `npm run typecheck && npm run lint`.
- Forge validation: `forge lint && forge eligibility`.
- **PR Review Gate:** Before merging any PR to `main`, wait for automated PR reviewers (Copilot, Codex, CodeRabbit) to finish, triage every finding, fix valid improvements/legal/code issues, and re-verify checks.
