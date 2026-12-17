import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, Stat } from '../components/card';
import { Banner } from '../components/banner';
import { InfoTip } from '../components/info-tip';
import { SelectField } from '../components/select-field';
import { Toggle } from '../components/toggle';
import { api } from '../lib/api';
import { useSession } from '../lib/session';

interface Safety {
  sentToday: number;
  dailyCap: number;
  hourlyCap: number;
  minuteCap: number;
  gapMinMs: number;
  gapMaxMs: number;
  slowedDown: boolean;
  paused: boolean;
  warmup: { day: number; days: number; cap: number } | null;
  note: string;
}

/** The "Number safety" card of one session: real counts, the current pace and the switches. */
export function SafetyCard({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const role = useSession().data?.workspaces[0]?.role;
  const manage = role === 'owner' || role === 'admin';
  const safety = useQuery({
    queryKey: ['gw-safety', sessionId],
    queryFn: () => api.get<Safety>(`/sessions/${sessionId}/safety`),
    refetchInterval: 15000,
  });
  const keep = useQuery({
    queryKey: ['gw-keep-deleted', sessionId],
    queryFn: () => api.get<{ value: string }>(`/sessions/${sessionId}/keep-deleted`),
    enabled: manage,
  });
  const warmup = useMutation({
    mutationFn: (enabled: boolean) => api.put(`/sessions/${sessionId}/warmup`, { enabled }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['gw-safety', sessionId] }),
  });
  const keepChoice = useMutation({
    mutationFn: (value: string) => api.put(`/sessions/${sessionId}/keep-deleted`, { value }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ['gw-keep-deleted', sessionId] }),
  });
  const s = safety.data;
  if (!s) return null;
  const secs = (ms: number) => `${Math.round(ms / 100) / 10}`;
  return (
    <Card
      title="Number safety"
      description="Real counts from this session. They update every few seconds."
    >
      {s.paused ? (
        <div className="mb-4">
          <Banner tone="danger" title="Sending is paused">
            Most recent sends failed. Messages wait and nothing is dropped. Sending resumes by
            itself once the failures leave the look-back window.
          </Banner>
        </div>
      ) : null}
      {s.slowedDown ? (
        <div className="mb-4">
          <Banner tone="warning" title="Sending is slowed down">
            Many recent sends failed, so the wait between messages is doubled and the caps are
            halved. It returns to normal by itself once sends succeed again.
          </Banner>
        </div>
      ) : null}
      <dl className="grid gap-4 sm:grid-cols-3">
        <Stat label="Sent in 24 hours">
          {s.sentToday} of {s.dailyCap}
        </Stat>
        <Stat label="Hourly and minute caps">
          {s.hourlyCap} and {s.minuteCap}
        </Stat>
        <Stat label="Wait between sends">
          {secs(s.gapMinMs)} to {secs(s.gapMaxMs)} s
        </Stat>
        <Stat label="Warm-up">
          {s.warmup ? `Day ${s.warmup.day + 1} of ${s.warmup.days}, cap ${s.warmup.cap}` : 'Off'}
        </Stat>
        <Stat label="Slowdown">{s.slowedDown ? 'Active' : 'Not active'}</Stat>
      </dl>
      {manage ? (
        <div className="mt-5 space-y-4">
          <Toggle
            label="Warm-up for this number"
            info="A new number starts with a low daily cap that rises each day to the normal cap."
            checked={s.warmup !== null}
            disabled={warmup.isPending}
            onChange={(v) => warmup.mutate(v)}
          />
          <div className="flex items-end gap-2">
            <SelectField
              label="Keep deleted messages"
              value={keep.data?.value ?? 'inherit'}
              onChange={(e) => keepChoice.mutate(e.target.value)}
              options={[
                { value: 'inherit', label: 'Use the workspace setting' },
                { value: 'on', label: 'Keep them' },
                { value: 'off', label: 'Remove them' },
              ]}
            />
            <InfoTip text="Overrides the workspace setting for this session only. Turning it off does not remove messages that were already kept." />
          </div>
        </div>
      ) : null}
      <p className="mt-4 text-sm text-muted">{s.note}</p>
    </Card>
  );
}
