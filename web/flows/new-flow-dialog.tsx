import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { FlowDetail } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { TextField } from '../components/field';
import { ApiError, api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { FLOW_TEMPLATES } from './flow-templates';

export function NewFlowDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { prefix } = runtimeConfig();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('away-message');
  const create = useMutation({
    mutationFn: () =>
      api.post<FlowDetail>('/flows', {
        name: name.trim(),
        graph: FLOW_TEMPLATES.find((t) => t.id === template)?.graph,
      }),
    onSuccess: (flow) => {
      void queryClient.invalidateQueries({ queryKey: ['flows'] });
      navigate(`${prefix}/flows/${flow.id}`);
    },
  });
  return (
    <Dialog open={open} onClose={onClose} title="New flow">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
        noValidate
      >
        <TextField
          label="Name"
          value={name}
          autoFocus
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="Price enquiry reply"
        />
        <fieldset>
          <legend className="text-sm font-medium text-ink">Start from</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {FLOW_TEMPLATES.map((t) => (
              <label
                key={t.id}
                className={`flex min-h-11 cursor-pointer gap-3 rounded-md border p-3 text-sm ${template === t.id ? 'border-ink bg-canvas' : 'border-line'}`}
              >
                <input
                  type="radio"
                  name="template"
                  className="mt-1 h-4 w-4"
                  checked={template === t.id}
                  onChange={() => setTemplate(t.id)}
                />
                <span>
                  <span className="block font-medium text-ink">{t.name}</span>
                  <span className="block text-muted">{t.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {create.error instanceof ApiError ? (
          <Banner tone="warning" title={create.error.message} />
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending} disabled={!name.trim()}>
            Create flow
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
