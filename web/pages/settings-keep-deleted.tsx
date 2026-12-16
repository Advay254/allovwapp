import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { Toggle } from '../components/toggle';
import { api } from '../lib/api';

/** Turning this off asks first, and says how many kept messages will be removed now. */
export function KeepDeletedToggle({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const count = useQuery({
    queryKey: ['deleted-count'],
    queryFn: () => api.get<{ count: number }>('/messages/deleted/count'),
    enabled: asking,
  });
  const confirm = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await api.post('/messages/deleted/purge', {});
      onChange(false);
      void queryClient.invalidateQueries({ queryKey: ['deleted-count'] });
      setAsking(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Toggle
        label="Keep deleted messages"
        info="When someone deletes a message for everyone, it stays in the chat marked as deleted, with its file, until the normal expiry."
        help="This keeps content that a sender chose to delete. You are responsible for how it is used and for the privacy rules that apply to you."
        checked={checked}
        disabled={disabled}
        onChange={(value) => (value ? onChange(true) : setAsking(true))}
      />
      <Dialog open={asking} onClose={() => setAsking(false)} title="Stop keeping deleted messages?">
        <div className="space-y-4">
          <p className="text-sm text-ink">
            {count.isPending
              ? 'Counting kept messages…'
              : `${count.data?.count ?? 0} kept deleted ${count.data?.count === 1 ? 'message' : 'messages'} and their files will be removed from chats now. This cannot be undone.`}
          </p>
          {failed ? (
            <Banner tone="danger" title="Could not remove them">
              Nothing was changed. Try again.
            </Banner>
          ) : null}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button loading={busy} disabled={count.isPending} onClick={() => void confirm()}>
              Remove and turn off
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
