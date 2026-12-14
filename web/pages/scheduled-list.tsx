import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/button';
import { useToast } from '../components/toast';
import { api } from '../lib/api';

export interface Scheduled {
  id: string;
  chatId: string;
  text: string;
  runAt: string;
  state: string;
  failure: string | null;
  fileName?: string | null;
}

export function useScheduled(chatId?: string) {
  return useQuery({
    queryKey: ['scheduled', chatId ?? 'all'],
    queryFn: () =>
      api.get<{ items: Scheduled[] }>(
        chatId ? `/scheduled?chatId=${encodeURIComponent(chatId)}` : '/scheduled',
      ),
    refetchInterval: 15_000,
  });
}

export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const localInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const field = 'w-full rounded-md border border-line-strong bg-surface p-3 text-base text-ink';

/** One scheduled message: change or cancel a waiting one, send a missed or failed one again. */
function Row({ item, showChat }: { item: Scheduled; showChat: boolean }) {
  const toast = useToast();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.text);
  const [at, setAt] = useState('');
  const done = () => {
    setEditing(false);
    void client.invalidateQueries({ queryKey: ['scheduled'] });
  };
  const fail = (e: unknown) =>
    toast.show(e instanceof Error ? e.message : 'That did not work.', 'danger');
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/scheduled/${item.id}`, { text, runAt: new Date(at).toISOString() }),
    onSuccess: done,
    onError: fail,
  });
  const cancel = useMutation({
    mutationFn: () => api.del(`/scheduled/${item.id}`),
    onSuccess: done,
    onError: fail,
  });
  const waiting = item.state === 'scheduled';
  const retry = item.state === 'missed' || item.state === 'failed';

  return (
    <li className="space-y-2 py-3 text-sm">
      {showChat ? <p className="font-medium text-ink">{item.chatId.split('@')[0]}</p> : null}
      {editing ? (
        <>
          <textarea
            aria-label="Message"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={field}
          />
          <input
            type="datetime-local"
            aria-label="When to send"
            value={at}
            onChange={(e) => setAt(e.target.value)}
            className={field}
          />
          <div className="flex gap-2">
            <Button
              loading={save.isPending}
              disabled={(!text.trim() && !item.fileName) || !at}
              onClick={() => save.mutate()}
            >
              Save
            </Button>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Back
            </Button>
          </div>
        </>
      ) : (
        <>
          {item.fileName ? (
            <p className="font-medium text-ink [overflow-wrap:anywhere]">File: {item.fileName}</p>
          ) : null}
          <p className="text-ink [overflow-wrap:anywhere]">{item.text}</p>
          <p className="text-muted">
            {waiting ? `Sends ${when(item.runAt)}` : `${item.state} ${when(item.runAt)}`}
            {item.failure ? `. ${item.failure}` : ''}
          </p>
          {waiting || retry ? (
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setText(item.text);
                  setAt(waiting ? localInput(item.runAt) : '');
                  setEditing(true);
                }}
              >
                {waiting ? 'Edit' : 'Send again'}
              </Button>
              {waiting ? (
                <Button
                  variant="secondary"
                  loading={cancel.isPending}
                  onClick={() => cancel.mutate()}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </li>
  );
}

export function ScheduledItems({
  items,
  showChat = false,
}: {
  items: Scheduled[];
  showChat?: boolean;
}) {
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <Row key={item.id} item={item} showChat={showChat} />
      ))}
    </ul>
  );
}

/** The waiting messages of one chat, shown at the end of the thread. */
export function PendingBubbles({ chatId }: { chatId: string }) {
  const items = (useScheduled(chatId).data?.items ?? []).filter((i) => i.state === 'scheduled');
  if (items.length === 0) return null;
  return (
    <ul aria-label="Scheduled messages" className="max-h-32 overflow-y-auto bg-[#ece5dd] px-3 pb-2">
      {items.map((i) => (
        <li
          key={i.id}
          className="mb-1 ml-auto w-fit max-w-[85%] rounded-lg border border-dashed border-[#075e54] bg-[#dcf8c6] px-3 py-1.5 text-sm text-ink"
        >
          <p className="[overflow-wrap:anywhere]">
            {i.fileName ? `File: ${i.fileName}. ` : ''}
            {i.text}
          </p>
          <p className="flex items-center justify-end gap-1 text-xs text-muted">
            <Clock className="h-3 w-3" aria-hidden="true" />
            {when(i.runAt)}
          </p>
        </li>
      ))}
    </ul>
  );
}
