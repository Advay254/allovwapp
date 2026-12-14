import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MEDIA_LIMITS, type Settings, type SettingsView } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { TextField } from '../components/field';
import { Toggle } from '../components/toggle';
import { api } from '../lib/api';
import { SectionCard } from './settings-section';

export function ToolsCard({ view }: { view: SettingsView }) {
  const queryClient = useQueryClient();
  const [key, setKey] = useState('');
  const test = useMutation({
    mutationFn: () => api.post<{ ok: boolean; message: string }>('/settings/tools/download-test'),
  });
  const clear = useMutation({
    mutationFn: () => api.patch<SettingsView>('/settings', { cobaltApiKey: '' }),
    onSuccess: (next) => queryClient.setQueryData(['settings'], next),
  });
  return (
    <SectionCard
      title="Tools"
      description="File limits, sticker conversion and the download server. Cobalt is a free program that fetches a video or audio file from a social media link. You run it yourself, or use one you trust."
      view={view}
      build={(d) => ({ tools: d.tools, ...(key ? { cobaltApiKey: key } : {}) })}
    >
      {(d, set, off) => {
        const tools = d.tools;
        const put = (patch: Partial<Settings['tools']>) =>
          set({ ...d, tools: { ...tools, ...patch } });
        const number = (
          label: string,
          name: 'largestFileMb' | 'maxConversions' | 'conversionSeconds',
          min: number,
          max: number,
          info: string,
          helper: string,
        ) => (
          <TextField
            label={label}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            value={String(tools[name] || '')}
            disabled={off}
            helper={helper}
            info={info}
            onChange={(e) => put({ [name]: Number(e.target.value) })}
          />
        );
        return (
          <>
            {number(
              'Largest file',
              'largestFileMb',
              MEDIA_LIMITS.minMb,
              MEDIA_LIMITS.ceilingMb,
              'Bigger files are refused when sent and are not saved when received.',
              `In megabytes. ${MEDIA_LIMITS.ceilingMb} is the highest allowed, the safe limit for WhatsApp media.`,
            )}
            {number(
              'Conversions at once',
              'maxConversions',
              1,
              4,
              'How many sticker videos are converted at the same time. More uses more memory.',
              'From 1 to 4.',
            )}
            {number(
              'Longest conversion',
              'conversionSeconds',
              10,
              120,
              'A conversion that takes longer is stopped.',
              'In seconds, from 10 to 120.',
            )}
            <Toggle
              label="Video effects (smooth and slow motion)"
              info="Lets flows rework short videos. This uses a lot of processing power."
              checked={tools.videoEffects}
              disabled={off}
              onChange={(value) => put({ videoEffects: value })}
            />
            <Toggle
              label="Use community download servers if mine is empty or fails"
              info="The link being downloaded is sent to servers run by other people."
              checked={tools.communityDownloads}
              disabled={off}
              onChange={(value) => put({ communityDownloads: value })}
            />
            <TextField
              label="Download server address"
              placeholder="https://cobalt.example.com/"
              value={tools.cobaltUrl}
              disabled={off}
              info="The links you download are sent to this server."
              onChange={(e) => put({ cobaltUrl: e.target.value })}
            />
            <TextField
              label="Download server key"
              type="password"
              autoComplete="new-password"
              value={key}
              disabled={off}
              placeholder={view.downloadKeySet ? 'Saved. Type to replace.' : ''}
              helper="Only if the server asks for one. Stored encrypted and never shown again."
              info="Sent to the download server with every request."
              onChange={(e) => setKey(e.target.value)}
            />
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" loading={test.isPending} onClick={() => test.mutate()}>
                Test the saved server
              </Button>
              {view.downloadKeySet && !off ? (
                <Button
                  variant="secondary"
                  loading={clear.isPending}
                  onClick={() => clear.mutate()}
                >
                  Remove the key
                </Button>
              ) : null}
            </div>
            {test.data ? (
              <Banner tone={test.data.ok ? 'info' : 'warning'} title={test.data.message} />
            ) : null}
          </>
        );
      }}
    </SectionCard>
  );
}
