import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  CodeBlock,
  Heading,
  Inline,
  LoadingButton,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  DynamicTable,
  useProductContext
} from '@forge/react';
import { VerdictLozenge, invokeResolver, truncateHash } from './components/VerdictLozenge';
import type {
  ChainVerificationResult,
  EvidencePackResult,
  ProjectAuditSummaryPayload
} from '../types';

const AuditorHubApp = () => {
  const context = useProductContext();
  const projectKey =
    (context?.extension as { project?: { key?: string } } | undefined)?.project?.key ?? 'KAN';

  const [summary, setSummary] = useState<ProjectAuditSummaryPayload | null>(null);
  const [evidencePack, setEvidencePack] = useState<EvidencePackResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invokeResolver<ProjectAuditSummaryPayload>('getProjectAuditSummary', {
        projectKey
      });
      setSummary(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Auditor Command Center.');
    } finally {
      setLoading(false);
    }
  }, [projectKey]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const runAction = async (actionName: string, fn: () => Promise<void>) => {
    setBusyAction(actionName);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Action ${actionName} failed.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSeed = () =>
    runAction('seed', async () => {
      await invokeResolver('seedAuditDataset', { projectKey });
      setEvidencePack(null);
      await loadSummary();
    });

  const handleSimulateTamper = () =>
    runAction('tamper', async () => {
      await invokeResolver('simulateTamper', { projectKey });
      setEvidencePack(null);
      await loadSummary();
    });

  const handleVerifyChain = () =>
    runAction('verify', async () => {
      await invokeResolver<ChainVerificationResult>('verifyChain', { projectKey });
      await loadSummary();
    });

  const handleExportEvidence = () =>
    runAction('export', async () => {
      const pack = await invokeResolver<EvidencePackResult>('exportEvidencePack', { projectKey });
      setEvidencePack(pack);
    });

  const handleClear = () =>
    runAction('clear', async () => {
      await invokeResolver('clearAuditDataset', { projectKey });
      setEvidencePack(null);
      await loadSummary();
    });

  const handleAskRovo = async () => {
    await rovo.open({
      type: 'forge',
      agentName: 'ChangeProof Compliance Officer',
      agentKey: 'changeproof-compliance-officer',
      prompt: `Audit project ${projectKey} for Q4 SOX/SOC 2 CC8.1 SoD exceptions, emergency hotfix SLAs, and SHA-256 ledger integrity.`
    });
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="large" />
        <Text>Loading ChangeProof Auditor Command Center ({projectKey})...</Text>
      </Inline>
    );
  }

  if (error && !summary) {
    return (
      <SectionMessage appearance="error" title="Auditor Hub Error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  const evalByIssue = new Map((summary?.evaluations ?? []).map((e) => [e.issueKey, e]));

  const populationRows = (summary?.records ?? []).map((record) => {
    const ev = evalByIssue.get(record.issueKey);
    const failed = (ev?.checks ?? [])
      .filter((c) => !c.passed)
      .map((c) => c.controlId)
      .join(', ');

    return {
      key: record.issueKey,
      cells: [
        { key: 'issue', content: <Text>{record.issueKey}</Text> },
        { key: 'summary', content: <Text>{record.summary}</Text> },
        { key: 'verdict', content: <VerdictLozenge verdict={ev?.verdict ?? 'VIOLATION'} /> },
        {
          key: 'gate',
          content: (
            <Lozenge appearance={ev?.canRelease ? 'success' : 'removed'}>
              {ev?.canRelease ? 'PASS' : 'BLOCKED'}
            </Lozenge>
          )
        },
        { key: 'author', content: <Text>{record.prAuthorId ?? '-'}</Text> },
        { key: 'approver', content: <Text>{record.approverId ?? '-'}</Text> },
        { key: 'failed', content: <Text>{failed || 'None'}</Text> }
      ]
    };
  });

  const ledgerRows = (summary?.ledgerRows ?? []).map((row) => ({
    key: String(row.id),
    cells: [
      { key: 'id', content: <Text>#{row.id}</Text> },
      { key: 'issue', content: <Text>{row.issueKey}</Text> },
      { key: 'event', content: <Lozenge>{row.eventType}</Lozenge> },
      { key: 'verdict', content: <VerdictLozenge verdict={row.verdict} /> },
      { key: 'prev', content: <Text>{truncateHash(row.prevHash)}</Text> },
      { key: 'curr', content: <Text>{truncateHash(row.currHash)}</Text> },
      { key: 'time', content: <Text>{row.createdAt}</Text> }
    ]
  }));

  const integrity = summary?.integrity ?? {
    valid: true,
    checkedRows: 0,
    brokenAtRowId: null,
    reason: 'No ledger rows recorded yet.'
  };
  const counts = summary?.counts ?? {
    total: 0,
    verified: 0,
    violation: 0,
    pendingRetro: 0,
    complianceRatePct: 100
  };

  return (
    <Stack space="space.250">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading as="h1">ChangeProof Auditor Command Center ({projectKey})</Heading>
          <Text>
            Zero-egress SOX ITGC, SOC 2 Type II (CC8.1), ISO 27001 & EU DORA Change-Control Ledger
          </Text>
        </Stack>
        <Button appearance="default" onClick={() => void handleAskRovo()}>
          Ask Rovo Compliance Officer
        </Button>
      </Inline>

      {error && (
        <SectionMessage appearance="error" title="Operation Error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      <ButtonGroup>
        <LoadingButton
          appearance="primary"
          isLoading={busyAction === 'seed'}
          onClick={() => void handleSeed()}
        >
          Seed Q4 SOX/SOC 2 Audit Dataset
        </LoadingButton>
        <LoadingButton
          appearance="default"
          isLoading={busyAction === 'verify'}
          onClick={() => void handleVerifyChain()}
        >
          Verify SHA-256 Chain
        </LoadingButton>
        <LoadingButton
          appearance="warning"
          isLoading={busyAction === 'tamper'}
          onClick={() => void handleSimulateTamper()}
        >
          Simulate Record Tamper
        </LoadingButton>
        <LoadingButton
          appearance="default"
          isLoading={busyAction === 'export'}
          onClick={() => void handleExportEvidence()}
        >
          Export Auditor Evidence Pack
        </LoadingButton>
        <LoadingButton
          appearance="subtle"
          isLoading={busyAction === 'clear'}
          onClick={() => void handleClear()}
        >
          Clear Sandbox
        </LoadingButton>
      </ButtonGroup>

      <SectionMessage
        appearance={integrity.valid ? 'success' : 'error'}
        title={
          integrity.valid
            ? `SHA-256 Hash Chain Verified Intact (${integrity.checkedRows} rows)`
            : `TAMPER ALERT: Broken Hash Chain at Row #${integrity.brokenAtRowId}`
        }
      >
        <Text>{integrity.reason}</Text>
      </SectionMessage>

      <Box>
        <Stack space="space.100">
          <Inline space="space.200" alignBlock="center">
            <Text>
              Population Compliance:{' '}
              <Lozenge appearance={counts.violation === 0 ? 'success' : 'inprogress'} isBold>
                {counts.complianceRatePct}%
              </Lozenge>
            </Text>
            <Text>
              Total Changes: <Badge appearance="default">{counts.total}</Badge>
            </Text>
            <Text>
              Verified: <Lozenge appearance="success">{counts.verified}</Lozenge>
            </Text>
            <Text>
              Violations: <Lozenge appearance="removed">{counts.violation}</Lozenge>
            </Text>
            <Text>
              Pending Retro: <Lozenge appearance="inprogress">{counts.pendingRetro}</Lozenge>
            </Text>
          </Inline>
          <ProgressBar
            ariaLabel="Population compliance rate"
            value={counts.complianceRatePct / 100}
            appearance={counts.violation === 0 ? 'success' : 'default'}
          />
        </Stack>
      </Box>

      <Tabs id="auditor-hub-tabs" defaultSelected={0}>
        <TabList>
          <Tab>Change Population ({counts.total})</Tab>
          <Tab>SHA-256 Hash Ledger ({ledgerRows.length})</Tab>
          <Tab>Auditor Evidence Pack</Tab>
        </TabList>

        <TabPanel>
          <DynamicTable
            head={{
              cells: [
                { key: 'issue', content: 'Issue' },
                { key: 'summary', content: 'Change Summary' },
                { key: 'verdict', content: 'Verdict' },
                { key: 'gate', content: 'Release Gate' },
                { key: 'author', content: 'PR Author' },
                { key: 'approver', content: 'Approver' },
                { key: 'failed', content: 'Failed Controls' }
              ]
            }}
            rows={populationRows}
            rowsPerPage={10}
            emptyView={
              <Text>
                No changes recorded in {projectKey}. Click "Seed Q4 SOX/SOC 2 Audit Dataset" to populate sample changes.
              </Text>
            }
          />
        </TabPanel>

        <TabPanel>
          <DynamicTable
            head={{
              cells: [
                { key: 'id', content: 'Row' },
                { key: 'issue', content: 'Issue' },
                { key: 'event', content: 'Event' },
                { key: 'verdict', content: 'Verdict' },
                { key: 'prev', content: 'prev_hash' },
                { key: 'curr', content: 'curr_hash' },
                { key: 'time', content: 'Created At' }
              ]
            }}
            rows={ledgerRows}
            rowsPerPage={15}
            emptyView={<Text>Ledger is empty. Seed or evaluate a change to create GENESIS row.</Text>}
          />
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            {!evidencePack ? (
              <SectionMessage appearance="information" title="Generate Auditor Evidence Pack">
                <Text>
                  Click "Export Auditor Evidence Pack" above to generate an RFC 4180 CSV population, canonical JSON audit trail, and SHA-256 manifest digest.
                </Text>
              </SectionMessage>
            ) : (
              <Stack space="space.150">
                <SectionMessage appearance="success" title="Evidence Pack Generated">
                  <Text>
                    Manifest SHA-256: {evidencePack.manifestSha256} | Records: {evidencePack.recordCount} | Ledger Rows: {evidencePack.ledgerRowCount}
                  </Text>
                </SectionMessage>
                <Heading as="h4">CSV Export (SOX / SOC 2 CC8.1 Population)</Heading>
                <CodeBlock language="text" text={evidencePack.csvContent} showLineNumbers />
                <Heading as="h4">JSON Manifest & Hash Trail</Heading>
                <CodeBlock language="json" text={evidencePack.jsonContent} showLineNumbers />
              </Stack>
            )}
          </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(<AuditorHubApp />);
