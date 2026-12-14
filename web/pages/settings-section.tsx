import { useToast } from '../components/toast';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Settings, SettingsPatch, SettingsView } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { NumberStepper } from '../components/number-stepper';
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
  return <NumberStepper {...{ label, helper, info, value, min, max, step, disabled, onChange }} />;
}

/** The changed switches as a patch, or null when anything other than a switch changed. */
function switchPatch(before: unknown, after: unknown): Record<string, unknown> | null {
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(b)) {
    if (Object.is(a[key], b[key])) continue;
    if (typeof b[key] === 'boolean') out[key] = b[key];
    else if (b[key] && typeof b[key] === 'object' && !Array.isArray(b[key])) {
      if (JSON.stringify(a[key]) === JSON.stringify(b[key])) continue;
      const inner = switchPatch(a[key], b[key]);
      if (!inner) return null;
      out[key] = inner;
    } else return null;
  }
  return Object.keys(out).length ? out : null;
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
  // After a switch saves itself, other unsaved fields in this card must stay as typed.
  const keepDraft = useRef(false);
  useEffect(() => {
    if (keepDraft.current) keepDraft.current = false;
    else setDraft(view.values);
  }, [view.values]);
  const toast = useToast();
  const save = useMutation({
    mutationFn: (patch: SettingsPatch) => api.patch<SettingsView>('/settings', patch),
    onSuccess: (next) => {
      queryClient.setQueryData(['settings'], next);
      toast.show('Settings saved.');
    },
  });
  const change = (next: Settings) => {
    const patch = switchPatch(draft, next);
    setDraft(next);
    if (!patch) return;
    api
      .patch<SettingsView>('/settings', patch)
      .then((saved) => {
        keepDraft.current = true;
        queryClient.setQueryData(['settings'], saved);
        toast.show('Saved.');
      })
      .catch(() => {
        setDraft(draft);
        toast.show('That was not saved. The switch is back where it was.', 'danger');
      });
  };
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
        {children(draft, change, !canWrite)}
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
