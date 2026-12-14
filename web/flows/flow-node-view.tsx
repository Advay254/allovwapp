import { Handle, NodeToolbar, Position, type NodeProps } from '@xyflow/react';
import {
  Ban,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock,
  Copy,
  LoaderCircle,
  Pencil,
  Trash2,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { FLOW_SPECS, handlesOf, isTrigger, type FlowNode } from '@allov/shared';

export type RunMark =
  | 'succeeded'
  | 'failed'
  | 'skipped'
  | 'continued'
  | 'running'
  | 'waiting'
  | 'retrying';

export interface MarkInfo {
  mark: RunMark;
  /** Extra words, such as the retry count or the reason. */
  label?: string;
  /** How many times a failed step was tried. */
  attempts?: number;
}

export interface NodeData extends Record<string, unknown> {
  node: FlowNode;
  mark: MarkInfo | null;
  problems: number;
  note: string | null;
  /** The small bar beside the selected step. */
  actions: { edit: () => void; duplicate: () => void; remove: () => void } | null;
}

const MARKS: Record<
  RunMark,
  { label: string; Icon: typeof CircleCheck; color: string; spin?: boolean }
> = {
  succeeded: { label: 'Succeeded', Icon: CircleCheck, color: 'text-ok' },
  failed: { label: 'Failed', Icon: CircleAlert, color: 'text-danger' },
  continued: { label: 'Failed, error path followed', Icon: TriangleAlert, color: 'text-warn' },
  skipped: { label: 'Not run', Icon: Ban, color: 'text-muted' },
  running: { label: 'Running', Icon: LoaderCircle, color: 'text-accent', spin: true },
  retrying: { label: 'Retrying', Icon: LoaderCircle, color: 'text-accent', spin: true },
  waiting: { label: 'Waiting', Icon: Clock, color: 'text-warn' },
};

/** Left stripe: purple for logic, blue for actions. Triggers have a rounded start and a bolt. */
export function FlowNodeView({ data, selected }: NodeProps) {
  const { node, mark, problems, note, actions } = data as NodeData;
  const spec = FLOW_SPECS[node.type];
  const trigger = isTrigger(node.type);
  const handles = handlesOf(node);
  const stripe = trigger
    ? 'border-l-brand'
    : node.type.startsWith('logic.')
      ? 'border-l-[#7c3aed]'
      : 'border-l-accent';
  const m = mark ? MARKS[mark.mark] : null;
  const live = mark?.mark === 'running' || mark?.mark === 'retrying';
  return (
    <div
      className={`w-60 border border-line-strong border-l-4 bg-surface shadow-card ${stripe} ${trigger ? 'rounded-l-[28px] rounded-r-md' : 'rounded-md'} ${selected ? 'outline outline-2 outline-offset-2 outline-ink' : ''} ${mark?.mark === 'skipped' ? 'opacity-60' : ''} ${live ? 'bg-soft-info outline outline-2 outline-accent motion-safe:animate-pulse' : ''} ${mark?.mark === 'failed' ? 'border-danger outline outline-2 outline-danger' : ''}${mark?.mark === 'skipped' ? ' border-dashed' : ''}`}
    >
      {actions ? (
        <NodeToolbar isVisible={selected} position={Position.Top} offset={12}>
          <div className="flex gap-1 rounded-md border border-line-strong bg-surface p-1 shadow-pop">
            {[
              { label: 'Edit', Icon: Pencil, run: actions.edit, show: true },
              { label: 'Duplicate', Icon: Copy, run: actions.duplicate, show: !trigger },
              { label: 'Delete', Icon: Trash2, run: actions.remove, show: !trigger },
            ]
              .filter((item) => item.show)
              .map(({ label, Icon, run }) => (
                <button
                  key={label}
                  type="button"
                  onClick={run}
                  className="nodrag nopan inline-flex min-h-11 items-center gap-1 rounded-sm px-2 text-sm text-ink hover:bg-canvas"
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </button>
              ))}
          </div>
        </NodeToolbar>
      ) : null}
      {trigger ? null : (
        <Handle
          type="target"
          position={Position.Top}
          aria-label="Input"
          className="!h-3 !w-3 !border-2 !border-surface !bg-ink"
        />
      )}
      <div className="flex items-start gap-2 px-3 py-2">
        {trigger ? (
          <Zap className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-semibold text-ink">{node.name}</p>
          <p className="truncate text-xs text-muted">
            {spec.label}: {spec.summary(node.config)}
          </p>
          {note ? <p className="mt-1 truncate text-xs italic text-muted">{note}</p> : null}
          {mark?.mark === 'failed' ? (
            <p
              role="alert"
              className="mt-1 rounded-md bg-soft-danger px-2 py-1 text-xs text-danger"
            >
              Failed here{mark.label ? `: ${mark.label}` : ''}.
              {mark.attempts && mark.attempts > 1 ? ` Tried ${mark.attempts} times.` : ''}
            </p>
          ) : null}
        </div>
        {m ? (
          <span className={`flex shrink-0 items-center gap-1 text-xs font-medium ${m.color}`}>
            <m.Icon className={`h-4 w-4 ${m.spin ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span
              className={
                mark?.mark === 'succeeded' || mark?.mark === 'skipped'
                  ? 'sr-only'
                  : 'sr-only sm:not-sr-only'
              }
            >
              {mark?.label ?? m.label}
            </span>
          </span>
        ) : problems > 0 ? (
          <span
            className="flex shrink-0 items-center gap-1 text-xs font-medium text-danger"
            title={`${problems} problem(s)`}
          >
            <CircleDashed className="h-4 w-4" aria-hidden="true" />
            {problems}
          </span>
        ) : null}
      </div>
      {handles.length > 0 ? (
        <div className="flex justify-around border-t border-line px-1 pb-4 pt-1">
          {handles.map((h) => (
            <span
              key={h.id}
              className={`text-[11px] font-medium ${h.id === 'error' ? 'text-danger' : 'text-muted'}`}
            >
              {h.label}
            </span>
          ))}
        </div>
      ) : null}
      {handles.map((h, i) => (
        <Handle
          key={h.id}
          id={h.id}
          type="source"
          position={Position.Bottom}
          aria-label={h.label || 'Output'}
          style={{ left: `${((i + 0.5) / handles.length) * 100}%` }}
          className={`!h-3 !w-3 !border-2 !border-surface ${h.id === 'error' ? '!bg-danger' : '!bg-ink'}`}
        />
      ))}
    </div>
  );
}
