import { Plus, Trash2 } from 'lucide-react';
import {
  NO_RIGHT_OPERATORS,
  OPERATORS,
  isGroup,
  type Condition,
  type ConditionGroup,
} from '@allov/shared';
import { PlainSelect, SmallButton, TemplateField } from './flow-fields';

function ConditionRow({
  c,
  onChange,
  onRemove,
}: {
  c: Condition;
  onChange: (c: Condition) => void;
  onRemove: () => void;
}) {
  const noRight = NO_RIGHT_OPERATORS.includes(c.operator);
  return (
    <div className="space-y-2 rounded-md border border-line bg-canvas p-3">
      <TemplateField
        label="Value to check"
        info="The data this condition reads, usually picked from an earlier step."
        value={c.left}
        onChange={(left) => onChange({ ...c, left })}
        placeholder="{{trigger.text}}"
      />
      <PlainSelect
        label="Check"
        info="How the value is compared."
        value={c.operator}
        onChange={(operator) => onChange({ ...c, operator })}
        options={OPERATORS.map(([v, l]) => [v, l])}
      />
      {noRight ? null : (
        <TemplateField
          label={c.operator === 'between' ? 'From' : 'Compare with'}
          info="What the value is compared against."
          value={c.right ?? ''}
          onChange={(right) => onChange({ ...c, right })}
          helper={
            c.operator === 'in_list'
              ? 'Separate values with commas.'
              : c.operator === 'matches'
                ? 'Use * for any text and ? for one character.'
                : undefined
          }
        />
      )}
      {c.operator === 'between' ? (
        <TemplateField
          label="To"
          info="The upper end of the range."
          value={c.right2 ?? ''}
          onChange={(right2) => onChange({ ...c, right2 })}
        />
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={c.not === true}
            onChange={(e) => onChange({ ...c, not: e.target.checked })}
          />
          Reverse the result (NOT)
        </label>
        <SmallButton danger onClick={onRemove}>
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
        </SmallButton>
      </div>
    </div>
  );
}

export function ConditionBuilder({
  group,
  onChange,
  depth = 0,
}: {
  group: ConditionGroup;
  onChange: (g: ConditionGroup) => void;
  depth?: number;
}) {
  const setItem = (i: number, item: Condition | ConditionGroup) =>
    onChange({ ...group, items: group.items.map((x, j) => (j === i ? item : x)) });
  return (
    <div className={`space-y-3 ${depth > 0 ? 'rounded-md border border-line-strong p-3' : ''}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-ink">Match</span>
        {(['and', 'or'] as const).map((op) => (
          <button
            key={op}
            type="button"
            aria-pressed={group.op === op}
            onClick={() => onChange({ ...group, op })}
            className={`min-h-11 rounded-md border px-3 font-medium ${group.op === op ? 'border-ink bg-ink text-surface' : 'border-line-strong bg-surface text-ink'}`}
          >
            {op === 'and' ? 'ALL' : 'ANY'}
          </button>
        ))}
        <span className="text-muted">of these</span>
      </div>
      {group.items.map((item, i) =>
        isGroup(item) ? (
          <div key={i}>
            <ConditionBuilder group={item} depth={depth + 1} onChange={(g) => setItem(i, g)} />
            <SmallButton
              danger
              onClick={() => onChange({ ...group, items: group.items.filter((_, j) => j !== i) })}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove group
            </SmallButton>
          </div>
        ) : (
          <ConditionRow
            key={i}
            c={item}
            onChange={(c) => setItem(i, c)}
            onRemove={() => onChange({ ...group, items: group.items.filter((_, j) => j !== i) })}
          />
        ),
      )}
      <div className="flex flex-wrap gap-2">
        <SmallButton
          onClick={() =>
            onChange({
              ...group,
              items: [
                ...group.items,
                { left: '{{trigger.text}}', operator: 'contains', right: '' },
              ],
            })
          }
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> Add condition
        </SmallButton>
        {depth < 2 ? (
          <SmallButton
            onClick={() =>
              onChange({
                ...group,
                items: [
                  ...group.items,
                  {
                    op: 'and',
                    items: [{ left: '{{trigger.text}}', operator: 'contains', right: '' }],
                  },
                ],
              })
            }
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add group
          </SmallButton>
        ) : null}
      </div>
      {depth === 0 ? (
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={group.not === true}
            onChange={(e) => onChange({ ...group, not: e.target.checked })}
          />
          Reverse the whole result (NOT)
        </label>
      ) : null}
    </div>
  );
}
