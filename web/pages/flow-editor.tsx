import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import type { FlowDetail, FlowSummary } from '@allov/shared';
import { ErrorBlock } from '../components/error-block';
import { CardSkeleton } from '../components/skeleton';
import { api } from '../lib/api';
import { useDocumentTitle } from '../lib/use-title';
import { EditorBody } from '../flows/flow-editor-body';

export function FlowEditorPage() {
  const { id = '' } = useParams();
  const flow = useQuery({
    queryKey: ['flow', id],
    queryFn: () => api.get<FlowDetail>(`/flows/${id}`),
    staleTime: Infinity,
    refetchOnMount: 'always',
  });
  const list = useQuery({
    queryKey: ['flows', 'active'],
    queryFn: () => api.get<{ items: FlowSummary[] }>('/flows'),
  });
  useDocumentTitle(flow.data?.name ?? 'Flow');
  if (flow.isPending) return <CardSkeleton />;
  if (flow.error || !flow.data)
    return <ErrorBlock error={flow.error} onRetry={() => void flow.refetch()} />;
  return (
    <EditorBody key={flow.data.id} initial={flow.data} flowSummaries={list.data?.items ?? []} />
  );
}
