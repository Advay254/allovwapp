import { useCallback, useState } from 'react';
import { ApiError, api } from './api';

interface Result {
  ok: boolean;
  message: string;
  listAvailable: boolean;
  models: string[];
}

export interface AiModelsState {
  models: string[];
  listAvailable: boolean;
  loading: boolean;
  /** A plain line to show under the field, or null before the first load. */
  message: { ok: boolean; text: string } | null;
  load: (baseUrl: string, apiKey?: string) => Promise<void>;
}

/** Loads the model names of the endpoint. The typed key is sent once and never kept here. */
export function useAiModels(): AiModelsState {
  const [models, setModels] = useState<string[]>([]);
  const [listAvailable, setListAvailable] = useState(true);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<AiModelsState['message']>(null);

  const load = useCallback(async (baseUrl: string, apiKey?: string) => {
    if (!baseUrl.trim()) return;
    setLoading(true);
    try {
      const result = await api.post<Result>('/settings/ai/models', {
        baseUrl: baseUrl.trim(),
        ...(apiKey ? { apiKey } : {}),
      });
      setModels(result.models);
      setListAvailable(result.listAvailable);
      setMessage({ ok: result.ok, text: result.message });
    } catch (err) {
      setModels([]);
      setListAvailable(false);
      setMessage({
        ok: false,
        text: err instanceof ApiError ? err.message : 'The model list could not be loaded.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  return { models, listAvailable, loading, message, load };
}
