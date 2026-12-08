import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import ForgeReconciler, {
  Button,
  ButtonGroup,
  Lozenge,
  Spinner,
  Stack,
  Text,
  useProductContext
} from '@forge/react';
import { VerdictLozenge, invokeResolver } from './components/VerdictLozenge';
import type { IssueCompliancePayload } from '../types';

const IssueContextApp = () => {
  const context = useProductContext();
  const [data, setData] = useState<IssueCompliancePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const issueKey = (context?.extension as { issue?: { key?: string } } | undefined)?.issue?.key;
  const projectKey = (context?.extension as { project?: { key?: string } } | undefined)?.project?.key;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await invokeResolver<IssueCompliancePayload>('getIssueCompliance', {
        issueKey,
        projectKey
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [issueKey, projectKey]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (loading) {
    return <Spinner size="small" />;
  }

  if (!data) {
    return <Text>Unable to load ChangeProof SoD status.</Text>;
  }

  const sodCheck = data.evaluation.checks.find((c) => c.controlId === 'CC8.1-SOD-IDENTITY');
  const preApproval = data.evaluation.checks.find((c) => c.controlId === 'CC8.1-PRE-APPROVAL');

  const openRovo = async () => {
    await rovo.open({
      type: 'forge',
      agentName: 'ChangeProof Compliance Officer',
      agentKey: 'changeproof-compliance-officer',
      prompt: `Check Segregation of Duties (SoD) and release readiness for ${data.issueKey}.`
    });
  };

  return (
    <Stack space="space.100">
      <VerdictLozenge verdict={data.evaluation.verdict} />
      <Text>
        Release Gate:{' '}
        <Lozenge appearance={data.evaluation.canRelease ? 'success' : 'removed'}>
          {data.evaluation.canRelease ? 'ALLOWED' : 'BLOCKED'}
        </Lozenge>
      </Text>
      <Text>
        SoD Identity:{' '}
        <Lozenge appearance={sodCheck?.passed ? 'success' : 'removed'}>
          {sodCheck?.passed ? 'INDEPENDENT' : 'VIOLATION'}
        </Lozenge>
      </Text>
      {preApproval && (
        <Text>
          Pre-Approval:{' '}
          <Lozenge appearance={preApproval.passed ? 'success' : 'removed'}>
            {preApproval.passed ? 'VERIFIED' : 'MISSING / LATE'}
          </Lozenge>
        </Text>
      )}
      <Text>
        PR Author: {data.record.prAuthorId ?? 'Unassigned'} | Approver:{' '}
        {data.record.approverId ?? 'Pending'}
      </Text>
      <Text>
        SHA-256 Chain:{' '}
        <Lozenge appearance={data.integrity.valid ? 'success' : 'removed'}>
          {data.integrity.valid ? 'INTACT' : `TAMPER ROW #${data.integrity.brokenAtRowId}`}
        </Lozenge>
      </Text>
      <ButtonGroup>
        <Button appearance="subtle" onClick={() => void refresh()}>
          Refresh
        </Button>
        <Button appearance="default" onClick={() => void openRovo()}>
          Ask Rovo
        </Button>
      </ButtonGroup>
    </Stack>
  );
};

ForgeReconciler.render(<IssueContextApp />);
