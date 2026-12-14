import { useToast } from '../components/toast';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import type { Settings, SettingsPatch, SettingsView } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { TextField } from '../components/field';
import { ApiError, api } from '../lib/api';
import { useCanWrite } from '../lib/use-write-access';

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsView>('/settings') });
}

export const whole = (value: string, fallback: number): number => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
};

export function Num({
  label,
  helper,
  info,
  value,
  min,
  max,
  step,
  onChange,
  disabled,
}: {
  label: string;
  helper?: string;
  info?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  disabled: boolean;
}) {
  return (
    <TextField
      label={label}
      helper={helper}
      info={info}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step ?? 1}
      value={value}
      disabled={disabled}
      onChange={(event) =>
        onChange(
          step && step < 1 ? Number(event.target.value) || value : whole(event.target.value, value),
        )
      }
    />
  );
}

/** One settings card: a draft, a save button and a way back to the defaults. */
export function SectionCard({
  title,
  description,
  view,
  build,
  children,
}: {
  title: string;
  description: string;
  view: SettingsView;
  build: (draft: Settings) => SettingsPatch;
  children: (draft: Settings, set: (next: Settings) => void, disabled: boolean) => ReactNode;
}) {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const [draft, setDraft] = useState<Settings>(view.values);
  useEffect(() => setDraft(view.values), [view.values]);
  const toast = useToast();
  const save = useMutation({
    mutationFn: (patch: SettingsPatch) => api.patch<SettingsView>('/settings', patch),
    onSuccess: (next) => {
      queryClient.setQueryData(['settings'], next);
      toast.show('Settings saved.');
    },
  });
  return (
    <Card title={title} description={description}>
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(build(draft));
        }}
      >
        {children(draft, setDraft, !canWrite)}
        <div aria-live="polite">
          {save.error instanceof ApiError ? (
            <Banner tone="warning" title={save.error.message} />
          ) : null}
        </div>
        {canWrite ? (
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={save.isPending}>
              Save
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setDraft(view.values);
                save.reset();
              }}
            >
              Undo changes
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDraft({ ...draft, ...pick(view.defaults, build(view.defaults)) })}
            >
              Use the defaults
            </Button>
          </div>
        ) : null}
      </form>
    </Card>
  );
}

/** The sections a card controls, taken from another settings object. */
function pick(source: Settings, patch: SettingsPatch): Partial<Settings> {
  const out: Partial<Settings> = {};
  for (const key of Object.keys(patch) as Array<keyof Settings>) {
    if (key in source) (out as Record<string, unknown>)[key] = source[key];
  }
  return out;
}
