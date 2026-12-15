import { NumberStepper } from '../components/number-stepper';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AUTOMATION_COMMANDS, type Automation, type GatewaySession } from '@allov/shared';
import { Banner } from '../components/banner';
import { useToast } from '../components/toast';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { ErrorBlock } from '../components/error-block';
import { TextField } from '../components/field';
import { CardSkeleton } from '../components/skeleton';
import { Toggle } from '../components/toggle';
import { ApiError, api } from '../lib/api';
import { useCanWrite } from '../lib/use-write-access';

const toNumbers = (text: string): string[] => [
  ...new Set(
    text
      .split(/[\s,]+/)
      .map((part) => part.replace(/\D/g, ''))
      .filter((part) => part.length >= 7 && part.length <= 15),
  ),
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-t border-line pt-4 first:border-t-0 first:pt-0">
      <legend className="font-display text-base font-semibold text-ink">{title}</legend>
      <div className="mt-2 space-y-2">{children}</div>
    </fieldset>
  );
}

export function AutomationPanel({ session }: { session: GatewaySession }) {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const key = ['automation', session.id];
  const saved = useQuery({
    queryKey: key,
    queryFn: () => api.get<Automation>(`/sessions/${session.id}/automation`),
  });
  const [draft, setDraft] = useState<Automation | null>(null);
  const [allow, setAllow] = useState('');
  const [block, setBlock] = useState('');
  const keepDraft = useRef(false);
  useEffect(() => {
    if (keepDraft.current) keepDraft.current = false;
    else if (saved.data) {
      setDraft(saved.data);
      setAllow(saved.data.autoStatus.allow.join('\n'));
      setBlock(saved.data.autoStatus.block.join('\n'));
    }
  }, [saved.data]);

  const toast = useToast();
  const save = useMutation({
    mutationFn: (value: Automation) =>
      api.put<Automation>(`/sessions/${session.id}/automation`, value),
    onSuccess: (value) => {
      queryClient.setQueryData(key, value);
      toast.show('Automation saved', 'success');
    },
  });

  if (saved.isPending || !draft)
    return saved.isError ? (
      <ErrorBlock error={saved.error} onRetry={() => void saved.refetch()} />
    ) : (
      <CardSkeleton rows={4} />
    );
  const set = <K extends keyof Automation>(section: K, patch: Partial<Automation[K]>) => {
    setDraft({ ...draft, [section]: { ...draft[section], ...patch } });
    // A switch saves itself. Other unsaved fields stay as typed until Save.
    const stored = saved.data;
    if (!stored || !Object.values(patch).every((v) => typeof v === 'boolean')) return;
    api
      .put<Automation>(`/sessions/${session.id}/automation`, {
        ...stored,
        [section]: { ...stored[section], ...patch },
      })
      .then((value) => {
        keepDraft.current = true;
        queryClient.setQueryData(key, value);
        toast.show('Saved.', 'success');
      })
      .catch(() => {
        setDraft(draft);
        toast.show('That was not saved.', 'danger');
      });
  };
  const off = !canWrite;

  return (
    <Card
      title="Automation"
      description="Everything here is off until you turn it on. These settings belong to this session only."
    >
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({
            ...draft,
            autoStatus: { ...draft.autoStatus, allow: toNumbers(allow), block: toNumbers(block) },
          });
        }}
        noValidate
      >
        <Section title="Human takeover">
          <Toggle
            label="Pause a chat when you reply from your phone"
            info="On, automation stays quiet in a chat you are answering yourself."
            help="While you handle a chat yourself, its messages are stored but not sent to your webhooks."
            checked={draft.takeover.enabled}
            disabled={off}
            onChange={(value) => set('takeover', { enabled: value })}
          />
          <NumberStepper
            label="Pause for (minutes)"
            info="How long automation waits after your own reply."
            min={5}
            max={1440}
            value={draft.takeover.pauseMinutes}
            disabled={off || !draft.takeover.enabled}
            onChange={(n) => set('takeover', { pauseMinutes: n })}
          />
        </Section>
        <Section title="Message batching">
          <Toggle
            label="Join quick messages from one person"
            info="On, several short messages are handled as one."
            help="Several short texts in a row reach your webhook as one event, so a bot answers once."
            checked={draft.batching.enabled}
            disabled={off}
            onChange={(value) => set('batching', { enabled: value })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberStepper
              label="Wait after the last message (seconds)"
              info="The quiet time before the joined message is handled."
              min={2}
              max={15}
              value={draft.batching.quietSeconds}
              disabled={off || !draft.batching.enabled}
              onChange={(n) => set('batching', { quietSeconds: n })}
            />
            <NumberStepper
              label="Never hold longer than (seconds)"
              info="The longest a message waits, even if more keep arriving."
              min={5}
              max={30}
              value={draft.batching.maxHoldSeconds}
              disabled={off || !draft.batching.enabled}
              onChange={(n) => set('batching', { maxHoldSeconds: n })}
            />
          </div>
        </Section>
        <Section title="Statuses">
          <Toggle
            label="View statuses automatically"
            info="On, contacts see that you viewed their status."
            help="Contacts see that you watched their status."
            checked={draft.autoStatus.view}
            disabled={off}
            onChange={(value) => set('autoStatus', { view: value })}
          />
          <Toggle
            label="React to statuses you view"
            info="On, a reaction is sent to each status viewed."
            checked={draft.autoStatus.react}
            disabled={off || !draft.autoStatus.view}
            onChange={(value) => set('autoStatus', { react: value })}
          />
          <TextField
            label="Reaction"
            info="The emoji sent as the reaction."
            value={draft.autoStatus.reaction}
            maxLength={8}
            disabled={off || !draft.autoStatus.react}
            onChange={(event) => set('autoStatus', { reaction: event.target.value })}
            className="max-w-xs"
          />
          <div>
            <label className="block text-sm font-medium text-ink" htmlFor={`allow-${session.id}`}>
              Only these numbers (optional)
            </label>
            <textarea
              id={`allow-${session.id}`}
              rows={2}
              value={allow}
              disabled={off}
              onChange={(event) => setAllow(event.target.value)}
              className="mt-1 w-full rounded-md border border-line-strong bg-surface p-3 font-mono text-sm"
            />
            <p className="mt-1 text-sm text-muted">
              One number per line, digits with the country code. Empty means everyone.
            </p>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink" htmlFor={`block-${session.id}`}>
              Never these numbers
            </label>
            <textarea
              id={`block-${session.id}`}
              rows={2}
              value={block}
              disabled={off}
              onChange={(event) => setBlock(event.target.value)}
              className="mt-1 w-full rounded-md border border-line-strong bg-surface p-3 font-mono text-sm"
            />
          </div>
        </Section>
        <Section title="Commands from your own chat">
          <Toggle
            label="Accept commands you type in your own chat"
            info="On, messages you send yourself can start flows."
            help="Write the marker and a command in the chat with yourself, for example the marker followed by pause."
            checked={draft.selfCommands.enabled}
            disabled={off}
            onChange={(value) => set('selfCommands', { enabled: value })}
          />
          <TextField
            label="Marker"
            info="A command must begin with this."
            value={draft.selfCommands.marker}
            minLength={2}
            maxLength={12}
            disabled={off || !draft.selfCommands.enabled}
            onChange={(event) => set('selfCommands', { marker: event.target.value })}
            className="max-w-xs"
          />
          <div className="flex flex-wrap gap-x-5">
            {AUTOMATION_COMMANDS.map((name) => (
              <label key={name} className="flex min-h-11 items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  disabled={off || !draft.selfCommands.enabled}
                  checked={draft.selfCommands.allowed.includes(name)}
                  onChange={(event) =>
                    set('selfCommands', {
                      allowed: event.target.checked
                        ? [...draft.selfCommands.allowed, name]
                        : draft.selfCommands.allowed.filter((n) => n !== name),
                    })
                  }
                />
                {name}
              </label>
            ))}
          </div>
        </Section>
        <Section title="Presence">
          <Toggle
            label="Always show as online"
            info="On, others see this number as online. Your phone may stop notifying you."
            checked={draft.presence.alwaysOnline}
            disabled={off}
            onChange={(value) => set('presence', { alwaysOnline: value })}
          />
          <Toggle
            label="Mark incoming messages as read"
            info="On, senders see that their message was read."
            help="Senders see blue ticks a few seconds after a message arrives."
            checked={draft.presence.readReceipts}
            disabled={off}
            onChange={(value) => set('presence', { readReceipts: value })}
          />
        </Section>
        <Section title="Calls">
          <Toggle
            label="Decline incoming calls"
            info="On, calls to this number are rejected."
            checked={draft.calls.autoReject}
            disabled={off}
            onChange={(value) => set('calls', { autoReject: value })}
          />
          <TextField
            label="Message to send after declining (optional)"
            info="Sent to the caller after the call is rejected."
            value={draft.calls.replyText}
            maxLength={500}
            disabled={off || !draft.calls.autoReject}
            onChange={(event) => set('calls', { replyText: event.target.value })}
          />
        </Section>
        <div aria-live="polite">
          {save.error instanceof ApiError ? (
            <Banner tone="warning" title={save.error.message} />
          ) : null}
        </div>
        {canWrite ? (
          <Button type="submit" loading={save.isPending}>
            Save automation
          </Button>
        ) : null}
      </form>
    </Card>
  );
}
