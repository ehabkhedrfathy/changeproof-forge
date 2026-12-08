import api, { route, type APIResponse } from '@forge/api';
import type {
  ChangeRecord,
  HydratedChangeContext,
  LinkedDeploymentInfo,
  LinkedPullRequestInfo
} from '../types';

export interface GraphClients {
  requestTeamworkGraph: (
    query: string,
    variables?: Record<string, unknown>,
    operationName?: string
  ) => Promise<APIResponse>;
  requestJira: (path: ReturnType<typeof route>) => Promise<APIResponse>;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_PAGE_SIZE = 25;
const MAX_RETRIES = 2;

const QUERY_LINKED_PRS = `
query chp_getPrLinks($jiraWorkItemId: ID!, $first: Int!) {
  jiraWorkItemLinkedExternalPullRequests(jiraWorkItemId: $jiraWorkItemId, first: $first) {
    edges {
      node {
        id
        title
        url
        status
        createdAt
        updatedAt
        author {
          accountId
          name
        }
      }
    }
  }
}
`;

const QUERY_LINKED_DEPLOYMENTS = `
query chp_getDeployments($jiraWorkItemId: ID!, $first: Int!) {
  jiraWorkItemLinkedExternalDeployments(jiraWorkItemId: $jiraWorkItemId, first: $first) {
    edges {
      node {
        id
        environment {
          type
          displayName
        }
        state
        lastUpdated
      }
    }
  }
}
`;

const QUERY_USER_TEAMS = `
query chp_getUserTeams($userId: ID!, $first: Int!) {
  atlassianUserInTeams(userId: $userId, first: $first) {
    edges {
      node {
        id
        displayName
      }
    }
  }
}
`;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getDefaultClients(): GraphClients {
  return {
    requestTeamworkGraph: (query, variables, operationName) =>
      api.asUser().requestTeamworkGraph(query, variables, operationName),
    requestJira: async (path) => {
      try {
        return await api.asUser().requestJira(path);
      } catch {
        return api.asApp().requestJira(path);
      }
    },
    sleep: defaultSleep
  };
}

interface GraphPayload<TData = Record<string, unknown>> {
  data?: TData;
  errors?: Array<{ message?: string; extensions?: Record<string, unknown> }>;
}

/**
 * Executes a Teamwork Graph query with exponential backoff and strict HTTP-200 error inspection.
 */
export async function executeTeamworkGraphQuery<TData = Record<string, unknown>>(
  clients: GraphClients,
  query: string,
  operationName: string,
  variables: Record<string, unknown>
): Promise<{ data: TData | null; errors: string[] }> {
  const sleepFn = clients.sleep ?? defaultSleep;
  const collectedErrors: string[] = [];

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await clients.requestTeamworkGraph(query, variables, operationName);
      if (response.status === 429 || response.status >= 500) {
        if (attempt < MAX_RETRIES) {
          await sleepFn(150 * Math.pow(2, attempt));
          continue;
        }
        collectedErrors.push(`TWG HTTP ${response.status} on ${operationName}`);
        return { data: null, errors: collectedErrors };
      }

      if (!response.ok) {
        collectedErrors.push(`TWG HTTP ${response.status} on ${operationName}`);
        return { data: null, errors: collectedErrors };
      }

      const body = (await response.json()) as GraphPayload<TData>;
      // Trap: GraphQL can return HTTP 200 with payload.errors (DataFetchingException).
      if (Array.isArray(body.errors) && body.errors.length > 0) {
        for (const err of body.errors) {
          collectedErrors.push(err.message ?? `Unknown GraphQL error in ${operationName}`);
        }
      }

      return { data: body.data ?? null, errors: collectedErrors };
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        await sleepFn(150 * Math.pow(2, attempt));
        continue;
      }
      collectedErrors.push(err instanceof Error ? err.message : `TWG request failed (${operationName})`);
      return { data: null, errors: collectedErrors };
    }
  }

  return { data: null, errors: collectedErrors };
}

interface JiraIssueResponse {
  id?: string;
  key?: string;
  fields?: {
    summary?: string;
    labels?: string[];
    created?: string;
    updated?: string;
    assignee?: { accountId?: string | null; displayName?: string | null } | null;
    reporter?: { accountId?: string | null; displayName?: string | null } | null;
    description?: unknown;
    comment?: {
      comments?: Array<{
        body?: unknown;
        created?: string;
        author?: { accountId?: string | null };
      }>;
    };
  };
  changelog?: {
    histories?: Array<{
      created?: string;
      author?: { accountId?: string | null };
      items?: Array<{ field?: string; toString?: string | null }>;
    }>;
  };
}

function extractPlainText(node: unknown): string {
  if (typeof node === 'string') {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map((n) => extractPlainText(n)).join(' ');
  }
  if (node && typeof node === 'object') {
    const record = node as Record<string, unknown>;
    const text = typeof record.text === 'string' ? record.text : '';
    const content = record.content ? extractPlainText(record.content) : '';
    return `${text} ${content}`.trim();
  }
  return '';
}

function normalizeTeamIds(edges: Array<{ node?: { id?: string; displayName?: string } }> | undefined): string[] {
  if (!Array.isArray(edges)) {
    return [];
  }
  return edges
    .map((e) => e.node?.displayName ?? e.node?.id ?? null)
    .filter((v): v is string => Boolean(v));
}

export async function fetchUserTeams(
  userId: string,
  cloudId?: string,
  clients: GraphClients = getDefaultClients()
): Promise<{ teams: string[]; errors: string[] }> {
  if (!userId) {
    return { teams: [], errors: [] };
  }
  const userAri = userId.startsWith('ari:')
    ? userId
    : `ari:cloud:identity::user/${userId}`;
  const res = await executeTeamworkGraphQuery<{
    atlassianUserInTeams?: { edges?: Array<{ node?: { id?: string; displayName?: string } }> };
  }>(clients, QUERY_USER_TEAMS, 'chp_getUserTeams', {
    userId: userAri,
    first: DEFAULT_PAGE_SIZE,
    ...(cloudId ? { cloudId } : {})
  });

  return {
    teams: normalizeTeamIds(res.data?.atlassianUserInTeams?.edges),
    errors: res.errors
  };
}

/**
 * Hydrates a Jira issue from Jira REST v3 + Teamwork Graph curated queries, falling back gracefully on blank/unlinked sites.
 */
export async function hydrateJiraChangeContext(
  issueKey: string,
  cloudId?: string,
  clients: GraphClients = getDefaultClients()
): Promise<HydratedChangeContext | null> {
  const projectKey = issueKey.split('-')[0] || 'KAN';
  let issue: JiraIssueResponse | null = null;

  try {
    const res = await clients.requestJira(
      route`/rest/api/3/issue/${issueKey}?expand=changelog&fields=summary,labels,created,updated,assignee,reporter,description,comment`
    );
    if (!res.ok) {
      return null;
    }
    issue = (await res.json()) as JiraIssueResponse;
  } catch {
    return null;
  }

  if (!issue || !issue.key) {
    return null;
  }

  const issueId = issue.id ?? issue.key;
  const labels = (issue.fields?.labels ?? []).map((l) => l.toLowerCase());
  const isEmergencyHotfix =
    labels.includes('hotfix') ||
    labels.includes('emergency') ||
    labels.includes('p1-hotfix');

  const descriptionText = extractPlainText(issue.fields?.description).toLowerCase();
  const commentTexts = (issue.fields?.comment?.comments ?? [])
    .map((c) => extractPlainText(c.body).toLowerCase())
    .join(' ');
  const combinedText = `${descriptionText} ${commentTexts}`;

  const hasTestEvidence =
    labels.includes('tested') ||
    labels.includes('qa-verified') ||
    /test(ed|ing| evidence| pass)|ci green|vitest|jest/.test(combinedText);

  const hasRollbackPlan =
    labels.includes('rollback-ready') ||
    /rollback|revert plan|backout/.test(combinedText);

  // Extract approval and deployment actors from Jira changelog transitions.
  const histories = issue.changelog?.histories ?? [];
  let approverId: string | null = null;
  let approvedAt: string | null = null;
  let deployedAt: string | null = null;
  let deployerId: string | null = null;
  let retroReviewedAt: string | null = null;

  for (const history of histories) {
    for (const item of history.items ?? []) {
      if (item.field !== 'status') {
        continue;
      }
      const target = (item.toString ?? '').toLowerCase();
      if (
        (target.includes('review') || target.includes('approv') || target.includes('ready')) &&
        history.created
      ) {
        approverId = history.author?.accountId ?? approverId;
        approvedAt = history.created;
      }
      if ((target.includes('done') || target.includes('released') || target.includes('deploy')) && history.created) {
        deployerId = history.author?.accountId ?? deployerId;
        deployedAt = history.created;
      }
    }
  }

  // Also check explicit retro comment marker for emergency hotfixes.
  for (const comment of issue.fields?.comment?.comments ?? []) {
    const body = extractPlainText(comment.body).toLowerCase();
    if (body.includes('retrospective approved') || body.includes('retro reviewed')) {
      if (comment.created && comment.author?.accountId && comment.author.accountId !== issue.fields?.assignee?.accountId) {
        retroReviewedAt = comment.created;
      }
    }
  }

  const jiraWorkItemAri = cloudId
    ? `ari:cloud:jira:${cloudId}:issue/${issueId}`
    : issueId;

  const twgErrors: string[] = [];
  const prResult = await executeTeamworkGraphQuery<{
    jiraWorkItemLinkedExternalPullRequests?: {
      edges?: Array<{
        node?: {
          id?: string;
          title?: string;
          url?: string;
          status?: string;
          createdAt?: string;
          updatedAt?: string;
          author?: { accountId?: string; name?: string };
        };
      }>;
    };
  }>(clients, QUERY_LINKED_PRS, 'chp_getPrLinks', {
    jiraWorkItemId: jiraWorkItemAri,
    first: DEFAULT_PAGE_SIZE
  });
  twgErrors.push(...prResult.errors);

  const deployResult = await executeTeamworkGraphQuery<{
    jiraWorkItemLinkedExternalDeployments?: {
      edges?: Array<{
        node?: {
          id?: string;
          state?: string;
          lastUpdated?: string;
          environment?: { type?: string; displayName?: string };
        };
      }>;
    };
  }>(clients, QUERY_LINKED_DEPLOYMENTS, 'chp_getDeployments', {
    jiraWorkItemId: jiraWorkItemAri,
    first: DEFAULT_PAGE_SIZE
  });
  twgErrors.push(...deployResult.errors);

  const pullRequests: LinkedPullRequestInfo[] = (
    prResult.data?.jiraWorkItemLinkedExternalPullRequests?.edges ?? []
  )
    .map((e) => e.node)
    .filter((n): n is NonNullable<typeof n> => Boolean(n?.id))
    .map((n) => ({
      id: n.id!,
      title: n.title ?? 'Linked PR',
      url: n.url ?? null,
      authorId: n.author?.accountId ?? n.author?.name ?? null,
      mergedAt: n.updatedAt ?? n.createdAt ?? null,
      status: n.status ?? null
    }));

  const deployments: LinkedDeploymentInfo[] = (
    deployResult.data?.jiraWorkItemLinkedExternalDeployments?.edges ?? []
  )
    .map((e) => e.node)
    .filter((n): n is NonNullable<typeof n> => Boolean(n?.id))
    .map((n) => ({
      id: n.id!,
      environment: n.environment?.displayName ?? n.environment?.type ?? null,
      state: n.state ?? null,
      deployedAt: n.lastUpdated ?? null,
      deployerId: null
    }));

  const prAuthorId =
    pullRequests[0]?.authorId ??
    issue.fields?.assignee?.accountId ??
    issue.fields?.reporter?.accountId ??
    null;

  const prMergedAt = pullRequests[0]?.mergedAt ?? null;
  const prodDeployment =
    deployments.find((d) => (d.environment ?? '').toLowerCase().includes('prod')) ?? deployments[0];
  const resolvedDeployedAt = prodDeployment?.deployedAt ?? deployedAt;

  const [authorTeamsRes, approverTeamsRes] = await Promise.all([
    prAuthorId ? fetchUserTeams(prAuthorId, cloudId, clients) : Promise.resolve({ teams: [], errors: [] }),
    approverId ? fetchUserTeams(approverId, cloudId, clients) : Promise.resolve({ teams: [], errors: [] })
  ]);
  twgErrors.push(...authorTeamsRes.errors, ...approverTeamsRes.errors);

  const record: ChangeRecord = {
    issueKey: issue.key,
    projectKey,
    summary: issue.fields?.summary ?? `Jira issue ${issue.key}`,
    isEmergencyHotfix,
    prAuthorId,
    prMergedAt,
    approverId,
    approvedAt,
    deployerId,
    deployedAt: resolvedDeployedAt,
    prAuthorTeams: authorTeamsRes.teams,
    approverTeams: approverTeamsRes.teams,
    enforceCrossTeamSoD: labels.includes('strict-cross-team-sod'),
    hasTestEvidence,
    hasRollbackPlan,
    retroReviewedAt,
    retroSlaHours: 48
  };

  const hasTwgData = pullRequests.length > 0 || deployments.length > 0;
  return {
    record,
    pullRequests,
    deployments,
    telemetry: {
      source: hasTwgData ? 'JIRA_AND_TWG' : 'JIRA_REST_FALLBACK',
      twgPrCount: pullRequests.length,
      twgDeploymentCount: deployments.length,
      twgErrors,
      jiraFallbackUsed: !hasTwgData
    }
  };
}
