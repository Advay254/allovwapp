import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, MessageSquare, Plus, Smartphone, Wrench, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { TOOL_COMMANDS, type Automation, type GatewaySessionList } from '@allov/shared';
import { Card } from '../components/card';
import { useToast } from '../components/toast';
import { Toggle } from '../components/toggle';
import { api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { useScheduled, when } from './scheduled-list';

const ACTIONS: [string, string, LucideIcon][] = [
  ['New flow', 'flows', Plus],
  ['Chats', 'chats', MessageSquare],
  ['Tools', 'tools', Wrench],
  ['Scheduled', 'scheduled', Clock],
  ['Sessions', 'sessions', Smartphone],
];

/** Switches for the first session. The Tools page has every tool and every session. */
function QuickTools({ prefix }: { prefix: string }) {
  const toast = useToast();
  const client = useQueryClient();
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
  });
  const first = sessions.data?.items?.[0];
  const key = ['automation', first?.id];
  const automation = useQuery({
    queryKey: key,
    enabled: Boolean(first),
    queryFn: () => api.get<Automation>(`/sessions/${first?.id}/automation`),
  });
  const save = useMutation({
    mutationFn: (value: Automation) =>
      api.put<Automation>(`/sessions/${first?.id}/automation`, value),
    onSuccess: (value) => client.setQueryData(key, value),
    onError: () => toast.show('That was not saved.', 'danger'),
  });
  const value = automation.data;
  const tools = value?.tools ?? { on: [], others: false };
  return (
    <Card title="Quick tools" description={first ? `For ${first.name}.` : 'Link a session first.'}>
      {value
        ? TOOL_COMMANDS.slice(0, 5).map((t) => (
            <Toggle
              key={t.tool}
              label={t.label}
              checked={tools.on.includes(t.tool)}
              disabled={save.isPending}
              onChange={(on) =>
                save.mutate({
                  ...value,
                  tools: {
                    ...tools,
                    on: on ? [...tools.on, t.tool] : tools.on.filter((n) => n !== t.tool),
                  },
                })
              }
            />
          ))
        : null}
      <Link to={`${prefix}/tools`} className="inline-flex min-h-11 items-center text-sm text-link">
        All tools
      </Link>
    </Card>
  );
}

export function DashboardCards() {
  const { prefix } = runtimeConfig();
  const waiting = (useScheduled().data?.items ?? []).filter((i) => i.state === 'scheduled');
  return (
    <>
      <nav aria-label="Quick actions" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {ACTIONS.map(([label, to, Icon]) => (
          <Link
            key={to}
            to={`${prefix}/${to}`}
            className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-lg border border-line bg-surface text-sm font-medium text-ink shadow-card"
          >
            <Icon className="h-5 w-5 text-link" aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>
      <div className="grid gap-6 lg:grid-cols-2">
        <QuickTools prefix={prefix} />
        <Card title="Coming up" description="The next scheduled messages.">
          {waiting.length === 0 ? (
            <p className="text-sm text-muted">Nothing is scheduled.</p>
          ) : (
            <ul className="divide-y divide-line">
              {waiting.slice(0, 5).map((i) => (
                <li key={i.id} className="py-2 text-sm">
                  <p className="truncate text-ink">{i.text || i.fileName}</p>
                  <p className="text-muted">{when(i.runAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
