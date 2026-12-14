import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Settings, SettingsView } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { TextField } from '../components/field';
import { api } from '../lib/api';
import { SectionCard } from './settings-section';

export function StorageCard({ view }: { view: SettingsView }) {
  const queryClient = useQueryClient();
  const [secret, setSecret] = useState('');
  const test = useMutation({
    mutationFn: () => api.post<{ ok: boolean; message: string }>('/settings/storage/test'),
  });
  const clear = useMutation({
    mutationFn: () => api.patch<SettingsView>('/settings', { storageSecretAccessKey: '' }),
    onSuccess: (next) => queryClient.setQueryData(['settings'], next),
  });
  return (
    <SectionCard
      title="Storage"
      description="An S3 compatible bucket (Cloudflare R2, Backblaze B2, MinIO, AWS) that keeps chat, status and view once files and your uploads, never the database. Without it status files are not kept, and a failed send with an uploaded file cannot be retried."
      view={view}
      build={(d) => ({ storage: d.storage, ...(secret ? { storageSecretAccessKey: secret } : {}) })}
    >
      {(d, set, off) => {
        const s = d.storage;
        const put = (patch: Partial<Settings['storage']>) =>
          set({ ...d, storage: { ...s, ...patch } });
        return (
          <>
            <TextField
              label="Endpoint"
              placeholder="https://<account>.r2.cloudflarestorage.com"
              value={s.endpoint}
              disabled={off}
              onChange={(e) => put({ endpoint: e.target.value })}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Bucket"
                info="The name of the storage bucket for files."
                value={s.bucket}
                disabled={off}
                onChange={(e) => put({ bucket: e.target.value })}
              />
              <TextField
                label="Region"
                info="The region your storage provider gives. Some use auto."
                value={s.region}
                disabled={off}
                onChange={(e) => put({ region: e.target.value })}
              />
              <TextField
                label="Access key id"
                info="From your storage provider. It names the key."
                value={s.accessKeyId}
                disabled={off}
                autoComplete="off"
                onChange={(e) => put({ accessKeyId: e.target.value })}
              />
              <TextField
                label="Secret access key"
                info="Stored encrypted and never shown again."
                type="password"
                autoComplete="new-password"
                value={secret}
                disabled={off}
                placeholder={view.storageSecretSet ? 'Saved. Type to replace.' : ''}
                helper="Stored encrypted and never shown again."
                onChange={(e) => setSecret(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" loading={test.isPending} onClick={() => test.mutate()}>
                Test the bucket
              </Button>
              {view.storageSecretSet && !off ? (
                <Button
                  variant="secondary"
                  loading={clear.isPending}
                  onClick={() => clear.mutate()}
                >
                  Remove the saved secret
                </Button>
              ) : null}
            </div>
            <div aria-live="polite">
              {test.data ? (
                <Banner tone={test.data.ok ? 'success' : 'danger'} title={test.data.message} />
              ) : null}
            </div>
          </>
        );
      }}
    </SectionCard>
  );
}
