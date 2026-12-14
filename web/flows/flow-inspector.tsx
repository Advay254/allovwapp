import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { FLOW_SPECS, isTrigger, nameProblem, type FlowNode } from '@allov/shared';
import { Button } from '../components/button';
import { PlainSelect, TemplateField } from './flow-fields';
import { ActionBody } from './inspector-actions';
import { MoreActionBody } from './inspector-actions-more';
import { ToolActionBody } from './inspector-actions-tools';
import { LogicBody } from './inspector-logic';
import { s, type Cfg, type InspectorContext } from './inspector-shared';
import { TriggerBody } from './inspector-triggers';

interface Props {
  node: FlowNode;
  ctx: InspectorContext;
  onConfig: (patch: Cfg) => void;
  onNode: (patch: Partial<FlowNode>) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
}

/** A group of settings that starts closed. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="border-t border-line">
      <summary className="flex min-h-11 cursor-pointer items-center font-display text-sm font-semibold text-ink">
        {title}
      </summary>
      <div className="space-y-3 pb-2">{children}</div>
    </details>
  );
}

function Body(props: Pick<Props, 'node' | 'ctx' | 'onConfig'>) {
  const type = props.node.type;
  if (type.startsWith('trigger.')) return <TriggerBody {...props} />;
  if (type.startsWith('logic.')) return <LogicBody {...props} />;
  if (['action.ai', 'action.memory', 'action.run_flow'].includes(type))
    return <MoreActionBody {...props} />;
  if (['action.group', 'action.tool'].includes(type)) return <ToolActionBody {...props} />;
  return <ActionBody {...props} />;
}

/** The right-hand panel: name, the step's settings, error handling and notes. */
export function FlowInspector({ node, ctx, onConfig, onNode, onRename, onDelete }: Props) {
  const spec = FLOW_SPECS[node.type];
  const [name, setName] = useState(node.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const trigger = isTrigger(node.type);
  const commitName = () => {
    const problem = nameProblem(name);
    if (problem) return setNameError(problem);
    setNameError(null);
    if (name.trim() !== node.name) onRename(name.trim());
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{spec.help}</p>
      <div>
        <label htmlFor="step-name" className="block text-sm font-medium text-ink">
          Step name
        </label>
        <input
          id="step-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => e.key === 'Enter' && commitName()}
          className="mt-1 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
          aria-invalid={nameError ? true : undefined}
        />
        {nameError ? (
          <p className="mt-1 text-sm font-medium text-danger">{nameError}</p>
        ) : (
          <p className="mt-1 text-sm text-muted">
            Renaming updates every place that uses this step's data.
          </p>
        )}
      </div>
      <Body node={node} ctx={ctx} onConfig={onConfig} />
      {trigger ? null : (
        <Section title="Error handling">
          <PlainSelect
            label="Retries"
            info="How many times a failed step is tried again before it counts as failed."
            value={String(node.retries ?? 0)}
            onChange={(v) => onNode({ retries: Number(v) })}
            options={[0, 1, 2, 3, 4, 5].map((x): [string, string] => [
              String(x),
              x === 0 ? 'Off' : `${x} ${x === 1 ? 'retry' : 'retries'}`,
            ])}
            helper="Only problems that may pass, such as a busy server, are retried."
          />
          {(node.retries ?? 0) > 0 ? (
            <PlainSelect
              label="Wait between retries"
              info="How long the flow pauses before trying the step again."
              value={String(node.retryWaitSeconds ?? 2)}
              onChange={(v) => onNode({ retryWaitSeconds: Number(v) })}
              options={[1, 2, 3, 4, 5].map((x): [string, string] => [String(x), `${x} seconds`])}
            />
          ) : null}
          <label className="flex min-h-11 items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={node.errorBranch === true}
              onChange={(e) => onNode({ errorBranch: e.target.checked })}
            />
            <span>
              <span className="font-medium">Use an error branch</span>
              <span className="block text-muted">
                If this step still fails, follow the red On error line and let the run finish. With
                it off, a failure ends the run.
              </span>
            </span>
          </label>
        </Section>
      )}
      <Section title="Notes">
        <TemplateField
          multiline
          label="Note for your team"
          info="Only people in this workspace see it. It changes nothing in the flow."
          value={s(node.config['_note'])}
          onChange={(v) => onConfig({ _note: v })}
          rows={2}
          placeholder="Add a short note for your team"
        />
      </Section>
      {trigger ? null : (
        <Button variant="danger" icon={Trash2} onClick={onDelete}>
          Delete step
        </Button>
      )}
    </div>
  );
}

export type { InspectorContext };
