import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  DynamicTable,
  Form,
  FormFooter,
  FormHeader,
  FormSection,
  Heading,
  HelperMessage,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  useForm,
  useProductContext
} from '@forge/react';
import { VerdictLozenge, invokeResolver, truncateHash } from './components/VerdictLozenge';
import type { IssueCompliancePayload } from '../types';

interface EvidenceFormValues {
  prAuthorId: string;
  approverId: string;
  deployerId: string;
  hasTestEvidence: boolean;
  hasRollbackPlan: boolean;
  isEmergencyHotfix: boolean;
  markRetroReviewed: boolean;
}

const EvidenceForm = ({
  data,
  saving,
  onSave
}: {
  data: IssueCompliancePayload;
  saving: boolean;
  onSave: (values: EvidenceFormValues) => Promise<void>;
}) => {
  const { register, handleSubmit, getFieldId } = useForm<EvidenceFormValues>({
    defaultValues: {
      prAuthorId: data.record.prAuthorId ?? '',
      approverId: data.record.approverId ?? '',
      deployerId: data.record.deployerId ?? '',
      hasTestEvidence: data.record.hasTestEvidence,
      hasRollbackPlan: data.record.hasRollbackPlan,
      isEmergencyHotfix: data.record.isEmergencyHotfix,
      markRetroReviewed: Boolean(data.record.retroReviewedAt)
    }
  });

  return (
    <Form onSubmit={handleSubmit(onSave)}>
      <FormHeader title="Record Change-Control & SoD Evidence">
        <Text>
          Updates are evaluated deterministically and appended to the SHA-256 Forge SQL ledger.
        </Text>
      </FormHeader>
      <FormSection>
        <Stack space="space.150">
          <Box>
            <Label labelFor={getFieldId('prAuthorId')}>PR Author Account ID / Handle</Label>
            <Textfield
              {...register('prAuthorId')}
              placeholder="e.g. dev-alex or Atlassian accountId"
            />
            <HelperMessage>Must differ from Approver ID to pass CC8.1-SOD-IDENTITY.</HelperMessage>
          </Box>
          <Box>
            <Label labelFor={getFieldId('approverId')}>Independent Approver Account ID / Handle</Label>
            <Textfield
              {...register('approverId')}
              placeholder="e.g. sec-priya or secondary reviewer accountId"
            />
          </Box>
          <Box>
            <Label labelFor={getFieldId('deployerId')}>Deployer Account ID (Optional)</Label>
            <Textfield {...register('deployerId')} placeholder="e.g. rel-bot" />
          </Box>
          <Checkbox {...register('hasTestEvidence')} label="Test Verification Evidence Attached" />
          <Checkbox {...register('hasRollbackPlan')} label="Documented Rollback Plan Attached" />
          <Checkbox {...register('isEmergencyHotfix')} label="Emergency P1 Hotfix (48h Retro SLA)" />
          <Checkbox {...register('markRetroReviewed')} label="Emergency Retrospective Peer Review Completed" />
        </Stack>
      </FormSection>
      <FormFooter>
        <LoadingButton appearance="primary" type="submit" isLoading={saving}>
          Evaluate & Append to Ledger
        </LoadingButton>
      </FormFooter>
    </Form>
  );
};

const IssuePanelApp = () => {
  const context = useProductContext();
  const [data, setData] = useState<IssueCompliancePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const issueKey = (context?.extension as { issue?: { key?: string } } | undefined)?.issue?.key;
  const projectKey = (context?.extension as { project?: { key?: string } } | undefined)?.project?.key;

  const loadCompliance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await invokeResolver<IssueCompliancePayload>('getIssueCompliance', {
        issueKey,
        projectKey
      });
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to evaluate issue compliance.');
    } finally {
      setLoading(false);
    }
  }, [issueKey, projectKey]);

  useEffect(() => {
    void loadCompliance();
  }, [loadCompliance]);

  const handleSaveEvidence = async (values: EvidenceFormValues) => {
    if (!data) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await invokeResolver<IssueCompliancePayload>('recordIssueEvidence', {
        issueKey: data.issueKey,
        projectKey: data.projectKey,
        prAuthorId: values.prAuthorId,
        approverId: values.approverId,
        deployerId: values.deployerId,
        hasTestEvidence: values.hasTestEvidence,
        hasRollbackPlan: values.hasRollbackPlan,
        isEmergencyHotfix: values.isEmergencyHotfix,
        markRetroReviewed: values.markRetroReviewed
      });
      setData(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to append ledger evidence.');
    } finally {
      setSaving(false);
    }
  };

  const handleAskRovo = async () => {
    if (!data) return;
    await rovo.open({
      type: 'forge',
      agentName: 'ChangeProof Compliance Officer',
      agentKey: 'changeproof-compliance-officer',
      prompt: `Evaluate change-control compliance, SoD separation, and ledger integrity for Jira issue ${data.issueKey} in project ${data.projectKey}.`
    });
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" />
        <Text>Evaluating SOX / SOC 2 CC8.1 / DORA controls...</Text>
      </Inline>
    );
  }

  if (error || !data) {
    return (
      <SectionMessage appearance="error" title="ChangeProof Evaluation Error">
        <Text>{error ?? 'No compliance payload returned.'}</Text>
      </SectionMessage>
    );
  }

  const controlRows = data.evaluation.checks.map((check) => ({
    key: check.controlId,
    cells: [
      { key: 'id', content: <Text>{check.controlId}</Text> },
      { key: 'fw', content: <Text>{check.frameworkRefs.join(', ')}</Text> },
      {
        key: 'status',
        content: (
          <Lozenge appearance={check.passed ? 'success' : check.severity === 'WARNING' ? 'inprogress' : 'removed'}>
            {check.passed ? 'PASS' : check.severity}
          </Lozenge>
        )
      },
      { key: 'reason', content: <Text>{check.reason}</Text> }
    ]
  }));

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h3">ChangeProof Audit Gate — {data.issueKey}</Heading>
          <VerdictLozenge verdict={data.evaluation.verdict} />
          <Lozenge appearance={data.evaluation.canRelease ? 'success' : 'removed'}>
            {data.evaluation.canRelease ? 'RELEASE GATE: PASS' : 'RELEASE GATE: BLOCKED'}
          </Lozenge>
        </Inline>
        <ButtonGroup>
          <Button appearance="subtle" onClick={() => void loadCompliance()}>
            Refresh
          </Button>
          <Button appearance="default" onClick={() => void handleAskRovo()}>
            Ask Rovo Officer
          </Button>
        </ButtonGroup>
      </Inline>

      <SectionMessage
        appearance={data.integrity.valid ? 'success' : 'error'}
        title={data.integrity.valid ? 'SHA-256 Ledger Integrity Intact' : 'SHA-256 Ledger Tamper Detected'}
      >
        <Text>{data.integrity.reason}</Text>
      </SectionMessage>

      <Inline space="space.200" alignBlock="center">
        <Text>
          Data Source: <Lozenge>{data.telemetry.source}</Lozenge>
        </Text>
        <Text>
          Linked PRs: <Badge appearance="primary">{data.pullRequests.length}</Badge>
        </Text>
        <Text>
          Deployments: <Badge appearance="primary">{data.deployments.length}</Badge>
        </Text>
        <Text>
          Ledger Entries: <Badge appearance="default">{data.ledgerRows.length}</Badge>
        </Text>
      </Inline>

      <DynamicTable
        head={{
          cells: [
            { key: 'id', content: 'Control ID' },
            { key: 'fw', content: 'Frameworks' },
            { key: 'status', content: 'Status' },
            { key: 'reason', content: 'Deterministic Finding' }
          ]
        }}
        rows={controlRows}
        emptyView={<Text>No controls evaluated.</Text>}
      />

      {data.ledgerRows.length > 0 && (
        <Text>
          Latest Hash Head: {truncateHash(data.ledgerRows[0]!.currHash)} (prev:{' '}
          {truncateHash(data.ledgerRows[0]!.prevHash)})
        </Text>
      )}

      <EvidenceForm key={`${data.issueKey}-${data.ledgerRows.length}`} data={data} saving={saving} onSave={handleSaveEvidence} />
    </Stack>
  );
};

ForgeReconciler.render(<IssuePanelApp />);
