import React from 'react';
import { invoke } from '@forge/bridge';
import { Lozenge } from '@forge/react';
import type { ComplianceVerdict } from '../../types';

export async function invokeResolver<T>(
  functionKey: string,
  payload?: Record<string, unknown>
): Promise<T> {
  const response = await invoke<T>(functionKey, payload);
  return response as T;
}

export function VerdictLozenge({ verdict }: { verdict: ComplianceVerdict | string }) {
  if (verdict === 'VERIFIED') {
    return (
      <Lozenge appearance="success" isBold>
        VERIFIED
      </Lozenge>
    );
  }
  if (verdict === 'PENDING_RETRO') {
    return (
      <Lozenge appearance="inprogress" isBold>
        PENDING RETRO
      </Lozenge>
    );
  }
  return (
    <Lozenge appearance="removed" isBold>
      VIOLATION
    </Lozenge>
  );
}

export function truncateHash(hash: string): string {
  if (hash === 'GENESIS') return 'GENESIS';
  if (hash.length <= 14) return hash;
  return `${hash.slice(0, 12)}...`;
}
