# SOX ITGC, SOC 2 CC8.1, ISO 27001 & DORA Change-Control Rules Reference

| Control ID | Frameworks | Auditor Sampling Test | Pass Condition |
|---|---|---|---|
| `CC8.1-PRE-APPROVAL` | SOX ITGC, SOC 2 CC8.1, DORA | Verify change authorization occurred strictly before production deployment. | `approvedAt` exists and `approvedAt < deployedAt` (standard changes). |
| `CC8.1-SOD-IDENTITY` | SOX ITGC, SOC 2 CC8.1, ISO 27001 A.8.32 | Verify developer who authored code cannot approve or solely deploy to production. | `prAuthorId !== approverId` and independent approver exists. |
| `CC8.1-EVIDENCE-COMPLETE` | SOC 2 CC8.1, ISO 27001 | Verify testing results and rollback procedures are documented prior to release. | `hasTestEvidence === true` and `hasRollbackPlan === true`. |
| `CC8.1-HOTFIX-RETRO-SLA` | DORA Art. 9, SOC 2 CC8.1 | Verify emergency changes receive independent post-deployment peer review within SLA. | `retroReviewedAt` recorded within 48 hours of `deployedAt`. |
| `LEDGER-INTEGRITY` | SOX ITGC, DORA | Verify change population export has not been altered or truncated after logging. | Full SHA-256 hash chain verifies from `GENESIS` to latest row. |
