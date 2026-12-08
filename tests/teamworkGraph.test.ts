import { describe, expect, it, vi } from 'vitest';
import {
  executeTeamworkGraphQuery,
  fetchUserTeams,
  hydrateJiraChangeContext,
  type GraphClients
} from '../src/graph/teamworkGraph';

function mockResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    headers: {} as never,
    json: async () => body,
    text: async () => JSON.stringify(body),
    arrayBuffer: async () => new ArrayBuffer(0)
  };
}

describe('Teamwork Graph Curated Client & Jira REST Fallback', () => {
  it('detects GraphQL errors even when HTTP status is 200 OK (DataFetchingException trap)', async () => {
    const clients: GraphClients = {
      requestTeamworkGraph: vi.fn().mockResolvedValue(
        mockResponse(200, {
          data: { jiraWorkItemLinkedExternalPullRequests: { edges: [] } },
          errors: [{ message: 'DataFetchingException: unauthorized graph node' }]
        })
      ),
      requestJira: vi.fn(),
      sleep: async () => {}
    };

    const res = await executeTeamworkGraphQuery(clients, 'query chp_test { id }', 'chp_test', {});
    expect(res.errors).toEqual(['DataFetchingException: unauthorized graph node']);
  });

  it('retries HTTP 429 rate limits with exponential backoff before succeeding', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const requestTeamworkGraph = vi
      .fn()
      .mockResolvedValueOnce(mockResponse(429, {}))
      .mockResolvedValueOnce(mockResponse(503, {}))
      .mockResolvedValueOnce(mockResponse(200, { data: { ok: true } }));

    const clients: GraphClients = {
      requestTeamworkGraph,
      requestJira: vi.fn(),
      sleep
    };

    const res = await executeTeamworkGraphQuery(clients, 'query chp_test { ok }', 'chp_test', {});
    expect(res.data).toEqual({ ok: true });
    expect(res.errors).toEqual([]);
    expect(sleep).toHaveBeenNthCalledWith(1, 150);
    expect(sleep).toHaveBeenNthCalledWith(2, 300);
  });

  it('returns error gracefully when retries exhaust on 500', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const clients: GraphClients = {
      requestTeamworkGraph: vi.fn().mockResolvedValue(mockResponse(500, {})),
      requestJira: vi.fn(),
      sleep
    };

    const res = await executeTeamworkGraphQuery(clients, 'query chp_fail { id }', 'chp_fail', {});
    expect(res.data).toBeNull();
    expect(res.errors).toEqual(['TWG HTTP 500 on chp_fail']);
  });

  it('hydrates PR links, deployments, and user teams from Teamwork Graph when present', async () => {
    const requestJira = vi.fn().mockResolvedValue(
      mockResponse(200, {
        id: '10001',
        key: 'KAN-1',
        fields: {
          summary: 'Upgrade payment webhook TLS',
          labels: ['tested', 'rollback-ready'],
          assignee: { accountId: 'dev-alex' },
          description: { type: 'doc', content: [{ type: 'text', text: 'CI green and rollback plan ready.' }] },
          comment: { comments: [] }
        },
        changelog: {
          histories: [
            {
              created: '2026-12-07T10:00:00.000Z',
              author: { accountId: 'sec-priya' },
              items: [{ field: 'status', toString: 'In Review' }]
            }
          ]
        }
      })
    );

    const requestTeamworkGraph = vi.fn().mockImplementation(async (_q, _v, opName) => {
      if (opName === 'chp_getPrLinks') {
        return mockResponse(200, {
          data: {
            jiraWorkItemLinkedExternalPullRequests: {
              edges: [
                {
                  node: {
                    id: 'pr-1',
                    title: 'feat: webhook TLS',
                    url: 'https://github.com/org/repo/pull/1',
                    status: 'MERGED',
                    updatedAt: '2026-12-07T09:00:00.000Z',
                    author: { accountId: 'dev-alex' }
                  }
                }
              ]
            }
          }
        });
      }
      if (opName === 'chp_getDeployments') {
        return mockResponse(200, {
          data: {
            jiraWorkItemLinkedExternalDeployments: {
              edges: [
                {
                  node: {
                    id: 'dep-1',
                    state: 'SUCCESSFUL',
                    lastUpdated: '2026-12-07T12:00:00.000Z',
                    environment: { type: 'production', displayName: 'Production' }
                  }
                }
              ]
            }
          }
        });
      }
      return mockResponse(200, {
        data: {
          atlassianUserInTeams: {
            edges: [{ node: { id: 'team-1', displayName: _v.userId.includes('dev-alex') ? 'Payments' : 'Security' } }]
          }
        }
      });
    });

    const hydrated = await hydrateJiraChangeContext('KAN-1', 'cloud-123', {
      requestJira,
      requestTeamworkGraph,
      sleep: async () => {}
    });

    expect(hydrated).not.toBeNull();
    expect(hydrated?.telemetry.source).toBe('JIRA_AND_TWG');
    expect(hydrated?.record.prAuthorId).toBe('dev-alex');
    expect(hydrated?.record.approverId).toBe('sec-priya');
    expect(hydrated?.record.prAuthorTeams).toEqual(['Payments']);
    expect(hydrated?.record.approverTeams).toEqual(['Security']);
    expect(hydrated?.record.hasTestEvidence).toBe(true);
    expect(hydrated?.record.hasRollbackPlan).toBe(true);
  });

  it('falls back cleanly to Jira REST when Teamwork Graph returns empty or errors on blank judge sites', async () => {
    const requestJira = vi.fn().mockResolvedValue(
      mockResponse(200, {
        id: '10002',
        key: 'KAN-2',
        fields: {
          summary: 'Emergency checkout hotfix',
          labels: ['hotfix'],
          assignee: { accountId: 'oncall-1' },
          description: 'Emergency patch with test evidence and rollback steps',
          comment: { comments: [] }
        },
        changelog: {
          histories: [
            {
              created: '2026-12-07T18:00:00.000Z',
              author: { accountId: 'oncall-1' },
              items: [{ field: 'status', toString: 'Done' }]
            }
          ]
        }
      })
    );

    const requestTeamworkGraph = vi.fn().mockResolvedValue(
      mockResponse(200, {
        data: {},
        errors: [{ message: 'No Teamwork Graph edges on test site' }]
      })
    );

    const hydrated = await hydrateJiraChangeContext('KAN-2', undefined, {
      requestJira,
      requestTeamworkGraph,
      sleep: async () => {}
    });

    expect(hydrated).not.toBeNull();
    expect(hydrated?.telemetry.source).toBe('JIRA_REST_FALLBACK');
    expect(hydrated?.telemetry.jiraFallbackUsed).toBe(true);
    expect(hydrated?.record.isEmergencyHotfix).toBe(true);
    expect(hydrated?.record.hasTestEvidence).toBe(true);
    expect(hydrated?.record.hasRollbackPlan).toBe(true);
  });

  it('returns null when Jira issue returns 404', async () => {
    const hydrated = await hydrateJiraChangeContext('KAN-999', undefined, {
      requestJira: vi.fn().mockResolvedValue(mockResponse(404, {})),
      requestTeamworkGraph: vi.fn(),
      sleep: async () => {}
    });
    expect(hydrated).toBeNull();
  });

  it('returns empty team list when userId is empty', async () => {
    const res = await fetchUserTeams('', undefined, {
      requestJira: vi.fn(),
      requestTeamworkGraph: vi.fn()
    });
    expect(res).toEqual({ teams: [], errors: [] });
  });
});
