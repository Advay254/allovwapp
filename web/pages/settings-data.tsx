import { useState } from 'react';
import type { PurgeTarget, Settings, SettingsView } from '@allov/shared';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { useToast } from '../components/toast';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Toggle } from '../components/toggle';
import { api } from '../lib/api';
import { retentionLines } from '../lib/retention';
import { useSession } from '../lib/session';
import { useCanConfirm } from '../lib/use-write-access';
import { Num, SectionCard } from './settings-section';

const TARGETS: Array<{ id: PurgeTarget; label: string }> = [
  { id: 'messages', label: 'Messages, chats and contacts' },
  { id: 'statuses', label: 'Statuses and their files' },
  { id: 'view_once', label: 'Saved view once files' },
  { id: 'webhook_events', label: 'Webhook events' },
];

export function DataCard({ view }: { view: SettingsView }) {
  const session = useSession();
  const workspaceId = session.data?.workspaces[0]?.id ?? 'none';
  const canConfirm = useCanConfirm();
  const [picked, setPicked] = useState<PurgeTarget[]>([]);
  const [confirming, setConfirming] = useState(false);
  const toast = useToast();
  return (
    <>
      <SectionCard
        title="Data kept"
        description="Temporary data is deleted by itself after the hours below. Accounts, sessions, keys, webhooks, audit entries and the hourly counters are not touched."
        view={view}
        build={(d) => ({ retention: d.retention })}
      >
        {(d, set, off) => {
          const r = d.retention;
          const put = (patch: Partial<Settings['retention']>) =>
            set({ ...d, retention: { ...r, ...patch } });
          return (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Num
                  label="Messages, chats, events (hours)"
                  info="How long messages, chats, webhook events and chat files are kept before they are deleted. There is no limit on how many."
                  value={r.temporaryHours}
                  min={1}
                  max={720}
                  onChange={(v) => put({ temporaryHours: v })}
                  disabled={off}
                />
                <Num
                  label="Statuses and files (hours)"
                  info="How long statuses and their saved pictures and videos are kept. View once files have their own time."
                  value={r.statusHours}
                  min={1}
                  max={720}
                  onChange={(v) => put({ statusHours: v })}
                  disabled={off}
                />
                <Num
                  label="Audit entries (days)"
                  info="How long the record of who changed what is kept. It is not deleted with the other data."
                  value={r.auditDays}
                  min={1}
                  max={3650}
                  onChange={(v) => put({ auditDays: v })}
                  disabled={off}
                />
              </div>
              <ul className="space-y-1 text-sm text-muted">
                {retentionLines(r, view.storageReady).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <Toggle
                label="Save view once messages"
                info="When on, a view once picture, video or voice note is saved the moment it arrives, so you can open it later. Needs storage."
                help="Every view once picture, video or voice note that arrives is saved in the bucket until the hours below pass. Needs storage in Settings."
                checked={r.captureViewOnce}
                disabled={off}
                onChange={(v) => put({ captureViewOnce: v })}
              />
              <div className="max-w-xs">
                <Num
                  label="Saved view once files (hours)"
                  info="How long saved view once files stay before they are deleted from storage."
                  value={r.viewOnceHours}
                  min={1}
                  max={720}
                  onChange={(v) => put({ viewOnceHours: v })}
                  disabled={off}
                />
              </div>
              <Toggle
                label="Remove a webhook payload once it was delivered"
                info="Deletes the message text from a webhook event after it was delivered. It saves space, but the event cannot be sent again."
                help="Keeps less message text on the server. A cleared event cannot be sent again."
                checked={r.clearWebhookPayloadOnSuccess}
                disabled={off}
                onChange={(v) => put({ clearWebhookPayloadOnSuccess: v })}
              />
            </>
          );
        }}
      </SectionCard>
      {canConfirm ? (
        <Card
          title="Delete data now"
          description="Removes the chosen temporary data at once, without waiting for the hours above."
        >
          <fieldset>
            <legend className="sr-only">What to delete</legend>
            {TARGETS.map((target) => (
              <label key={target.id} className="flex min-h-11 items-center gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={picked.includes(target.id)}
                  onChange={(e) =>
                    setPicked(
                      e.target.checked
                        ? [...picked, target.id]
                        : picked.filter((p) => p !== target.id),
                    )
                  }
                />
                {target.label}
              </label>
            ))}
          </fieldset>
          <Button
            variant="danger"
            className="mt-3"
            disabled={picked.length === 0}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete selected data
          </Button>
          <ConfirmDialog
            open={confirming}
            onClose={() => setConfirming(false)}
            title="Delete this data?"
            description="This cannot be undone."
            action="data.purge"
            targetId={workspaceId}
            confirmLabel="Delete"
            run={async (token) => {
              const result = await api.post<{ removed: Record<string, number> }>(
                '/data/purge',
                { targets: picked },
                { confirm: token },
              );
              toast.show(
                `Removed: ${Object.entries(result.removed)
                  .map(([k, v]) => `${v} ${k.replace('_', ' ')}`)
                  .join(', ')}.`,
                'success',
              );
              setPicked([]);
            }}
          />
        </Card>
      ) : null}
    </>
  );
}
