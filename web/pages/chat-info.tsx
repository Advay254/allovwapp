import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/button';
import { useToast } from '../components/toast';
import { Toggle } from '../components/toggle';
import { api } from '../lib/api';
import { ScheduledItems, useScheduled } from './scheduled-list';

interface Props {
  sessionId: string;
  chatId: string;
  title: string;
  isGroup: boolean;
  canWrite: boolean;
  paused: boolean;
  onPause: (paused: boolean) => void;
  mediaCount: number;
  memberCount: number | null | undefined;
  onClose: () => void;
}

/** Contact details and "Send later" for one chat. */
export function ChatInfo({
  sessionId,
  chatId,
  title,
  isGroup,
  canWrite,
  onClose,
  paused,
  onPause,
  mediaCount,
  memberCount,
}: Props) {
  const toast = useToast();
  const client = useQueryClient();
  const [text, setText] = useState('');
  const [at, setAt] = useState('');
  const [file, setFile] = useState<{ data: string; name: string; mimetype: string } | null>(null);
  const [picks, setPicks] = useState(0);
  const pick = (chosen: File | undefined) => {
    setFile(null);
    if (!chosen) return;
    if (chosen.size > 5 * 1024 * 1024) {
      toast.show('A scheduled file can be up to 5 MB.', 'danger');
      setPicks((n) => n + 1);
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      setFile({
        data: String(reader.result).split(',')[1] ?? '',
        name: chosen.name,
        mimetype: chosen.type || 'application/octet-stream',
      });
    reader.readAsDataURL(chosen);
  };
  const key = ['scheduled'];
  const list = useScheduled(chatId);
  const fail = (e: unknown) =>
    toast.show(e instanceof Error ? e.message : 'That did not work.', 'danger');
  const add = useMutation({
    mutationFn: () =>
      api.post(`/sessions/${sessionId}/messages/schedule`, {
        to: chatId,
        text,
        ...(file ? { file } : {}),
        runAt: new Date(at).toISOString(),
      }),
    onSuccess: () => {
      setText('');
      setAt('');
      setFile(null);
      setPicks((n) => n + 1);
      void client.invalidateQueries({ queryKey: key });
      toast.show('Scheduled.', 'success');
    },
    onError: fail,
  });
  const user = chatId.split('@')[0];
  const number = chatId.endsWith('@s.whatsapp.net') ? `+${user}` : null;
  const field = 'w-full rounded-md border border-line-strong bg-surface p-3 text-base text-ink';

  return (
    <aside
      aria-label="Contact info"
      className="absolute inset-0 z-20 overflow-y-auto bg-surface p-4 lg:left-auto lg:w-80 lg:border-l lg:border-line"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close contact info"
        className="inline-flex h-11 w-11 items-center justify-center rounded-md"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
      <div className="text-center">
        <p className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#dcf8c6] text-3xl font-semibold text-[#075e54]">
          {title.slice(0, 1).toUpperCase()}
        </p>
        <h2 className="mt-2 font-display text-lg font-semibold text-ink [overflow-wrap:anywhere]">
          {title}
        </h2>
        <p className="text-sm text-muted">
          {isGroup ? 'Group' : (number ?? 'Number hidden by WhatsApp')}
        </p>
      </div>
      <h3 className="mt-6 font-semibold text-ink">Send later</h3>
      {canWrite ? (
        <div className="mt-2 space-y-2">
          <textarea
            aria-label="Message to send later"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={field}
          />
          <input
            key={picks}
            type="file"
            aria-label="Photo or file to send later"
            onChange={(e) => pick(e.target.files?.[0])}
            className={field}
          />
          <p className="text-xs text-muted">
            Optional, up to 5 MB. The message becomes the caption. Audio is sent without it.
          </p>
          <input
            type="datetime-local"
            aria-label="When to send"
            value={at}
            onChange={(e) => setAt(e.target.value)}
            className={field}
          />
          <p className="text-xs text-muted">
            Your time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}). Up to 30 days
            ahead.
          </p>
          <Button
            loading={add.isPending}
            disabled={(!text.trim() && !file) || !at}
            onClick={() => add.mutate()}
          >
            Schedule
          </Button>
        </div>
      ) : null}
      <div className="mt-4">
        <ScheduledItems
          items={(list.data?.items ?? []).filter(
            (i) => i.state !== 'sent' && i.state !== 'cancelled',
          )}
        />
      </div>
      <h3 className="mt-6 font-semibold text-ink">Automation</h3>
      {canWrite ? (
        <Toggle label="Pause automation for this chat" checked={paused} onChange={onPause} />
      ) : (
        <p className="text-sm text-muted">{paused ? 'Paused' : 'Running'}</p>
      )}
      <h3 className="mt-4 font-semibold text-ink">Media in this chat</h3>
      <p className="text-sm text-muted">{mediaCount} in the messages loaded so far.</p>
      {memberCount ? <p className="mt-4 text-sm text-ink">{memberCount} members</p> : null}
    </aside>
  );
}
