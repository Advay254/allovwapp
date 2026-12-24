import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { TOOL_COMMANDS, type Automation, type GatewaySessionList } from '@allov/shared';
import { Button } from '../components/button';
import { TextField } from '../components/field';
import { Card } from '../components/card';
import { PageHeader } from '../components/page-header';
import { SelectField } from '../components/select-field';
import { useToast } from '../components/toast';
import { Toggle } from '../components/toggle';
import { api } from '../lib/api';

export function ToolsPage() {
  const toast = useToast();
  const client = useQueryClient();
  const [chosen, setChosen] = useState('');
  const [thena, setThena] = useState('');
  const saveKey = () =>
    api
      .patch('/settings', { thenaApiKey: thena })
      .then(() => {
        setThena('');
        toast.show('Key saved', 'success');
      })
      .catch(() => toast.show('That was not saved', 'danger'));
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
  });
  const id = chosen || sessions.data?.items[0]?.id || '';
  const key = ['automation', id];
  const automation = useQuery({
    queryKey: key,
    enabled: id !== '',
    queryFn: () => api.get<Automation>(`/sessions/${id}/automation`),
  });
  const save = useMutation({
    mutationFn: (value: Automation) => api.put<Automation>(`/sessions/${id}/automation`, value),
    onSuccess: (value) => {
      client.setQueryData(key, value);
      toast.show('Saved', 'success');
    },
    onError: () => toast.show('That was not saved', 'danger'),
  });
  const value = automation.data;
  const tools = value?.tools ?? { on: [], others: false };
  const put = (patch: Partial<typeof tools>) => {
    if (value) save.mutate({ ...value, tools: { ...tools, ...patch } });
  };
  const marker = value?.selfCommands.marker ?? '!!';
  return (
    <>
      <PageHeader
        title="Tools"
        helper={`Switch a tool on, then send its command in any chat. ${marker}help lists the ones that are on.`}
      />
      <div className="space-y-6">
        <SelectField
          label="Session"
          value={id}
          onChange={(e) => setChosen(e.target.value)}
          className="max-w-xs"
          options={(sessions.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))}
        />
        <section aria-label="Tools" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {TOOL_COMMANDS.map((t) => {
            const enabled = tools.on.includes(t.tool);
            return (
              <div
                key={t.tool}
                className={`rounded-lg border-t-4 bg-surface p-4 shadow-card ${enabled ? 'border-link' : 'border-transparent'}`}
              >
                <Toggle
                  label={t.label}
                  help={`${marker}${t.cmd} ${t.example}. ${t.description}`}
                  checked={enabled}
                  disabled={!value || save.isPending}
                  onChange={(on) =>
                    put({ on: on ? [...tools.on, t.tool] : tools.on.filter((n) => n !== t.tool) })
                  }
                />
              </div>
            );
          })}
        </section>
        <Card title="Who can use them">
          <Toggle
            label="Other people can use tools"
            help="Off, only messages you send run a tool."
            checked={tools.others}
            disabled={!value || save.isPending}
            onChange={(others) => put({ others })}
          />
        </Card>
        <Card
          title="AI images key"
          description="Your Thena API key. It is stored encrypted and never shown again."
        >
          <TextField
            label="Thena API key"
            type="password"
            autoComplete="off"
            value={thena}
            onChange={(e) => setThena(e.target.value)}
          />
          <Button disabled={!thena.trim()} onClick={() => void saveKey()}>
            Save key
          </Button>
        </Card>
      </div>
    </>
  );
}
