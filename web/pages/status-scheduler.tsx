import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { GatewaySessionList } from '@allov/shared';
import { Button } from '../components/button';
import { TextField } from '../components/field';
import { SelectField } from '../components/select-field';
import { useToast } from '../components/toast';
import { api } from '../lib/api';
import { absoluteTime } from '../lib/format';

interface Plan {
  id: string;
  type: string;
  text: string;
  runAt: string;
  total: number;
  done: number;
  state: string;
  failure: string | null;
}

const COLOURS = ['#1a3a9c', '#0b5d4b', '#8a3418', '#4b2fbf', '#14213d'];
const MAX_BYTES = 16 * 1024 * 1024;
const REPEAT_MS = 86_400_000 + 5 * 60_000;

const base64Of = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });

export function StatusScheduler({ sessions }: { sessions: GatewaySessionList['items'] }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [sessionId, setSessionId] = useState('');
  const [type, setType] = useState('text');
  const [text, setText] = useState('');
  const [background, setBackground] = useState(COLOURS[0]!);
  const [file, setFile] = useState<File | null>(null);
  const [when, setWhen] = useState('');
  const [times, setTimes] = useState('1');
  const chosen = sessionId || sessions[0]?.id || '';
  const count = Math.max(1, Math.min(30, Number(times) || 1));
  const last = when ? new Date(new Date(when).getTime() + (count - 1) * REPEAT_MS) : null;

  const plans = useQuery({
    queryKey: ['status-schedules'],
    queryFn: () => api.get<{ items: Plan[] }>('/status-schedules'),
    refetchInterval: 30_000,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['status-schedules'] });
  const failed = (err: unknown) =>
    toast.show(err instanceof Error ? err.message : 'That did not work.', 'danger');
  const create = useMutation({
    mutationFn: async () => {
      if (type !== 'text' && !file) throw new Error('Choose a file first.');
      if (file && file.size > MAX_BYTES) throw new Error('The file must be 16 MB or smaller.');
      return api.post(`/sessions/${chosen}/statuses/schedule`, {
        type,
        text,
        background,
        runAt: new Date(when).toISOString(),
        times: count,
        ...(type !== 'text' && file
          ? { file: { data: await base64Of(file), mimetype: file.type } }
          : {}),
      });
    },
    onSuccess: async () => {
      setText('');
      setFile(null);
      await refresh();
      toast.show('Status scheduled.', 'success');
    },
    onError: failed,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api.del(`/status-schedules/${id}`),
    onSuccess: refresh,
    onError: failed,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={submit}
        className="space-y-4 rounded-2xl border border-line bg-surface p-4 shadow-card"
      >
        {sessions.length > 1 ? (
          <SelectField
            label="Post from"
            value={chosen}
            onChange={(e) => setSessionId(e.target.value)}
            options={sessions.map((s) => ({ value: s.id, label: s.name }))}
          />
        ) : null}
        <SelectField
          label="Kind"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setFile(null);
          }}
          options={[
            { value: 'text', label: 'Text' },
            { value: 'image', label: 'Picture' },
            { value: 'video', label: 'Video (MP4)' },
          ]}
        />
        {type !== 'text' ? (
          <label className="block text-sm font-medium text-ink">
            File, up to 16 MB
            <input
              key={type}
              type="file"
              accept={type === 'image' ? 'image/jpeg,image/png,image/webp' : 'video/mp4'}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm"
            />
          </label>
        ) : null}
        <TextField
          label={type === 'text' ? 'Status text' : 'Caption (optional)'}
          value={text}
          maxLength={700}
          onChange={(e) => setText(e.target.value)}
        />
        {type === 'text' ? (
          <div role="group" aria-label="Background colour" className="flex gap-3">
            {COLOURS.map((colour) => (
              <button
                key={colour}
                type="button"
                aria-label={`Colour ${colour}`}
                aria-pressed={background === colour}
                onClick={() => setBackground(colour)}
                style={{ backgroundColor: colour }}
                className={`h-11 w-11 rounded-full border-2 border-white shadow-card ${background === colour ? 'ring-2 ring-link ring-offset-2' : ''}`}
              />
            ))}
          </div>
        ) : null}
        <TextField
          label="First post"
          type="datetime-local"
          required
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
        <TextField
          label="How many times in total"
          type="number"
          min={1}
          max={30}
          value={times}
          onChange={(e) => setTimes(e.target.value)}
          helper={
            count > 1 && last
              ? `Each repeat goes up 5 minutes after the last one expires. The final post is ${absoluteTime(last.toISOString())}.`
              : 'Choose more than 1 to repeat it. Everything must fall within 30 days.'
          }
        />
        <p className="text-xs text-muted">Shown to the contacts saved on that phone.</p>
        <Button type="submit" loading={create.isPending} disabled={!chosen || !when}>
          Schedule status
        </Button>
      </form>
      <ul className="space-y-3">
        {(plans.data?.items ?? []).map((plan) => (
          <li
            key={plan.id}
            className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-ink">
                {plan.text || `${plan.type} status`}
              </p>
              <p className="text-sm text-muted">
                {plan.state === 'scheduled' ? `Next ${absoluteTime(plan.runAt)}` : plan.state} ·{' '}
                {plan.done} of {plan.total} used
              </p>
              {plan.failure ? <p className="text-sm text-danger">{plan.failure}</p> : null}
            </div>
            <Button
              variant="secondary"
              loading={cancel.isPending && cancel.variables === plan.id}
              onClick={() => cancel.mutate(plan.id)}
            >
              {plan.state === 'scheduled' ? 'Cancel' : 'Remove'}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
