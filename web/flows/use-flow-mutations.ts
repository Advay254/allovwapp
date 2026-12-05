import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import type { FlowDetail } from '@allov/shared';
import { api } from '../lib/api';

interface Args {
  flow: FlowDetail;
  setFlow: Dispatch<SetStateAction<FlowDetail>>;
  flush: () => Promise<void>;
  setRevealed: (address: string | null) => void;
  archiveOpen: boolean;
  setArchiveOpen: (open: boolean) => void;
}

/** Publish, unpublish, archive and the secret webhook address of a flow, with the lists they change. */
export function useFlowMutations({
  flow,
  setFlow,
  flush,
  setRevealed,
  archiveOpen,
  setArchiveOpen,
}: Args) {
  const queryClient = useQueryClient();
  const publish = useMutation({
    mutationFn: async () => {
      await flush();
      return api.post<{ flow: FlowDetail; webhookToken: string | null }>(
        `/flows/${flow.id}/publish`,
        {},
      );
    },
    onSuccess: ({ flow: next, webhookToken }) => {
      setFlow((old) => ({ ...old, ...next, graph: old.graph }));
      if (webhookToken)
        setRevealed(`${window.location.origin}/hooks/flows/${next.id}/${webhookToken}`);
      void queryClient.invalidateQueries({ queryKey: ['flows'] });
    },
  });
  const unpublish = useMutation({
    mutationFn: () => api.post<FlowDetail>(`/flows/${flow.id}/unpublish`, {}),
    onSuccess: (next) => {
      setFlow((old) => ({ ...old, ...next, graph: old.graph }));
      void queryClient.invalidateQueries({ queryKey: ['flows'] });
    },
  });
  const dependents = useQuery({
    queryKey: ['flow-dependents', flow.id],
    queryFn: () =>
      api.get<{
        errorReports: Array<{ id: string; name: string }>;
        callers: Array<{ id: string; name: string }>;
      }>(`/flows/${flow.id}/dependents`),
    enabled: archiveOpen,
  });
  const archive = useMutation({
    mutationFn: () =>
      flow.archived
        ? api.post<FlowDetail>(`/flows/${flow.id}/unarchive`, {})
        : api.post<FlowDetail>(`/flows/${flow.id}/archive`, { unpublish: true }),
    onSuccess: (next) => {
      setFlow((old) => ({ ...old, ...next, graph: old.graph }));
      setArchiveOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['flows'] });
    },
  });
  const regenerate = useMutation({
    mutationFn: () =>
      api.post<{ token: string; path: string }>(`/flows/${flow.id}/webhook-token`, {}),
    onSuccess: (r) => {
      setRevealed(`${window.location.origin}${r.path}`);
      setFlow((old) => ({ ...old, hasWebhookToken: true }));
    },
  });
  return { publish, unpublish, dependents, archive, regenerate };
}
