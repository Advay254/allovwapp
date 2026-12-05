import { Plus } from 'lucide-react';
import { useState } from 'react';
import { FLOW_NODE_TYPES, FLOW_SPECS, type FlowNodeType } from '@allov/shared';
import { DRAG_TYPE } from './flow-canvas';

const GROUPS = ['Triggers', 'Logic', 'Actions'] as const;

interface Props {
  onAdd: (type: FlowNodeType) => void;
  hasTrigger: boolean;
  searchRef: React.RefObject<HTMLInputElement>;
}

/** Steps to add. Drag onto the canvas, or tap a step to add it after the selected one. */
export function FlowPalette({ onAdd, hasTrigger, searchRef }: Props) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  return (
    <nav aria-label="Steps" className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      <div>
        <label htmlFor="step-search" className="sr-only">
          Search steps
        </label>
        <input
          id="step-search"
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search steps (press /)"
          className="min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
        />
      </div>
      {GROUPS.map((group) => {
        const types = FLOW_NODE_TYPES.filter(
          (t) =>
            FLOW_SPECS[t].group === group &&
            (!q || `${FLOW_SPECS[t].label} ${FLOW_SPECS[t].help}`.toLowerCase().includes(q)),
        );
        if (types.length === 0) return null;
        return (
          <section key={group} aria-label={group}>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
              {group}
            </h2>
            <ul className="space-y-1">
              {types.map((type) => {
                const spec = FLOW_SPECS[type];
                const blocked = group === 'Triggers' && hasTrigger;
                return (
                  <li key={type}>
                    <button
                      type="button"
                      draggable={!blocked}
                      disabled={blocked}
                      title={
                        blocked
                          ? 'A flow has one trigger. Delete the current one to use another.'
                          : spec.help
                      }
                      onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, type)}
                      onClick={() => onAdd(type)}
                      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 text-left text-sm text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {spec.label}
                      <Plus className="h-4 w-4 text-muted" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
