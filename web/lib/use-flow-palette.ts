import { useQuery } from '@tanstack/react-query';
import type { FlowSummary } from '@allov/shared';
import type { PaletteItem } from '../components/command-palette';
import { api } from './api';
import { runtimeConfig } from './config';

/** Every flow that is not archived, as entries for the command palette. */
export function useFlowPaletteItems(): PaletteItem[] {
  const { prefix } = runtimeConfig();
  const flows = useQuery({
    queryKey: ['flows', 'palette'],
    queryFn: () => api.get<{ items: FlowSummary[] }>('/flows?state=all'),
    staleTime: 60_000,
  });
  return (flows.data?.items ?? [])
    .filter((f) => !f.archived)
    .slice(0, 100)
    .map((f) => ({ label: `Flow: ${f.name}`, to: `${prefix}/flows/${f.id}`, group: 'Flows' }));
}
