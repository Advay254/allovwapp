import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { SettingsView } from '@allov/shared';
import { ModelCombobox } from '../components/model-combobox';
import { api } from '../lib/api';
import { useAiModels } from '../lib/use-ai-models';
import { KeyValueList, NumberField, PlainSelect, TemplateField } from './flow-fields';
import { list, n, s, type BodyProps } from './inspector-shared';

/** The model of an AI step. Empty means the default model from Settings. */
function AiModelField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsView>('/settings'),
  });
  const catalog = useAiModels();
  const address = settings.data?.values.ai.baseUrl ?? '';
  const { load } = catalog;
  useEffect(() => {
    if (address) void load(address);
  }, [address, load]);
  return (
    <ModelCombobox
      label="Model"
      info="Which model answers. Use the default model to follow Settings, or pick one for this step only."
      value={value}
      onChange={onChange}
      models={catalog.models}
      listAvailable={catalog.listAvailable}
      loading={catalog.loading}
      emptyChoice="Use the default model"
      helper={catalog.message && !catalog.message.ok ? catalog.message.text : undefined}
    />
  );
}

export function MoreActionBody({ node, ctx, onConfig }: BodyProps) {
  const c = node.config;
  switch (node.type) {
    case 'action.ai':
      return (
        <>
          {!ctx.aiConfigured ? (
            <p className="rounded-md bg-soft-warn p-3 text-sm text-ink">
              No AI endpoint is set up yet. Add one in Settings, AI.
            </p>
          ) : null}
          <TemplateField
            multiline
            label="Instructions"
            info="Tells the AI how to behave and what to answer with."
            value={s(c['systemPrompt'])}
            onChange={(v) => onConfig({ systemPrompt: v })}
            helper="Who the assistant is and how it should answer."
            rows={4}
          />
          <TemplateField
            multiline
            label="Question"
            info="What the AI is asked. It can use data from earlier steps."
            value={s(c['userPrompt'])}
            onChange={(v) => onConfig({ userPrompt: v })}
          />
          <AiModelField value={s(c['model'])} onChange={(v) => onConfig({ model: v })} />
          <NumberField
            label="Earlier messages to include"
            value={n(c['historyCount'])}
            min={0}
            max={100}
            onChange={(v) => onConfig({ historyCount: v })}
            helper="The latest messages of this chat, oldest first."
          />
          <NumberField
            label="Creativity (0 to 2)"
            value={n(c['temperature'], 0.7)}
            min={0}
            max={2}
            onChange={(v) => onConfig({ temperature: v })}
          />
          <NumberField
            label="Longest answer (tokens)"
            value={n(c['maxTokens'], 400)}
            min={1}
            max={4000}
            onChange={(v) => onConfig({ maxTokens: v })}
          />
          <NumberField
            label="Time limit (seconds)"
            value={n(c['timeoutSeconds'], 30)}
            min={5}
            max={120}
            onChange={(v) => onConfig({ timeoutSeconds: v })}
          />
          <PlainSelect
            label="If the AI fails"
            info="What happens when the AI does not answer."
            value={s(c['onError']) || 'fail'}
            onChange={(v) => onConfig({ onError: v })}
            options={[
              ['fail', 'Fail this step'],
              ['continue_empty', 'Continue with empty text'],
            ]}
          />
          <p className="text-sm text-muted">
            The answer is not sent on its own. Add a Send message step that uses it.
          </p>
        </>
      );
    case 'action.memory': {
      const op = s(c['operation']) || 'set';
      return (
        <>
          <PlainSelect
            label="Action"
            info="Whether this step stores, reads or removes a remembered value."
            value={op}
            onChange={(v) => onConfig({ operation: v })}
            options={[
              ['set', 'Remember a value'],
              ['get', 'Read a value'],
              ['delete', 'Forget a value'],
            ]}
          />
          <TemplateField
            label="Key"
            info="The name a value is remembered under."
            value={s(c['key'])}
            onChange={(v) => onConfig({ key: v })}
            helper="Letters, digits, dots, hyphens, underscores and colons."
          />
          {op === 'set' ? (
            <TemplateField
              multiline
              label="Value"
              info="The content to keep. It can use data from earlier steps."
              value={s(c['value'])}
              onChange={(v) => onConfig({ value: v })}
            />
          ) : null}
          {op === 'get' ? (
            <TemplateField
              label="If nothing is remembered"
              info="The answer used when nothing was stored under this name."
              value={s(c['defaultValue'])}
              onChange={(v) => onConfig({ defaultValue: v })}
            />
          ) : null}
          <PlainSelect
            label="Remember for"
            info="After this time the value is forgotten."
            value={s(c['scope']) || 'chat'}
            onChange={(v) => onConfig({ scope: v })}
            options={[
              ['chat', 'This chat'],
              ['session', 'This session'],
              ['workspace', 'The whole workspace'],
            ]}
          />
          {op === 'set' ? (
            <NumberField
              label="Keep for (hours)"
              value={n(c['expiryHours'], 24)}
              min={1}
              max={8760}
              onChange={(v) => onConfig({ expiryHours: v })}
              helper="Never more than the limit in Settings."
            />
          ) : null}
          <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={c['shared'] === true}
              onChange={(e) => onConfig({ shared: e.target.checked })}
            />
            Share with other flows
          </label>
        </>
      );
    }
    case 'action.run_flow': {
      const inputs = list<{ name: string; value: string }>(c['inputs']);
      return (
        <>
          <PlainSelect
            label="Flow to run"
            info="The other flow that is started from this step."
            value={s(c['flowId'])}
            onChange={(v) => onConfig({ flowId: v })}
            options={[
              ['', 'Choose a flow'],
              ...ctx.callable.map((x): [string, string] => [x.id, x.name]),
            ]}
            helper="Only published flows that start with Called by another flow are listed."
          />
          <KeyValueList
            label="Inputs"
            items={inputs.map((i) => ({ key: i.name, value: i.value }))}
            onChange={(rows) =>
              onConfig({ inputs: rows.map((r) => ({ name: r.key, value: r.value })) })
            }
          />
          <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={c['wait'] !== false}
              onChange={(e) => onConfig({ wait: e.target.checked })}
            />
            Wait for it to finish
          </label>
        </>
      );
    }
    default:
      return null;
  }
}
