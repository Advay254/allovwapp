import { Plus, Trash2 } from 'lucide-react';
import { type ConditionGroup } from '@allov/shared';
import { KeyValueList, PlainSelect, SmallButton, TemplateField } from './flow-fields';
import { list, s, type BodyProps } from './inspector-shared';
import { ConditionBuilder } from './flow-conditions';
import { newId } from './flow-state';

export function LogicBody({ node, onConfig }: BodyProps) {
  const c = node.config;
  switch (node.type) {
    case 'logic.if':
    case 'logic.filter':
      return (
        <ConditionBuilder
          group={c['root'] as ConditionGroup}
          onChange={(root) => onConfig({ root })}
        />
      );
    case 'logic.switch': {
      const cases = list<{ id: string; label: string; operator: string; value: string }>(
        c['cases'],
      );
      return (
        <>
          <TemplateField
            label="Value to switch on"
            info="The data that decides which path is taken."
            value={s(c['value'])}
            onChange={(v) => onConfig({ value: v })}
          />
          {cases.map((x, i) => (
            <div key={x.id} className="space-y-2 rounded-md border border-line bg-canvas p-3">
              <TemplateField
                label="Case name"
                info="The label on this path."
                value={x.label}
                onChange={(label) =>
                  onConfig({ cases: cases.map((y, j) => (j === i ? { ...y, label } : y)) })
                }
              />
              <PlainSelect
                label="When the value"
                info="How the value is matched for this path."
                value={x.operator}
                onChange={(operator) =>
                  onConfig({ cases: cases.map((y, j) => (j === i ? { ...y, operator } : y)) })
                }
                options={[
                  ['equals', 'equals'],
                  ['contains', 'contains'],
                  ['starts_with', 'starts with'],
                  ['matches', 'matches pattern'],
                  ['in_list', 'is in list'],
                ]}
              />
              <TemplateField
                label="Compare with"
                info="What the value is matched against."
                value={x.value}
                onChange={(value) =>
                  onConfig({ cases: cases.map((y, j) => (j === i ? { ...y, value } : y)) })
                }
              />
              <SmallButton
                danger
                onClick={() => onConfig({ cases: cases.filter((_, j) => j !== i) })}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove case
              </SmallButton>
            </div>
          ))}
          <SmallButton
            onClick={() =>
              onConfig({
                cases: [
                  ...cases,
                  {
                    id: newId('c'),
                    label: `Case ${cases.length + 1}`,
                    operator: 'equals',
                    value: '',
                  },
                ],
              })
            }
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add case
          </SmallButton>
          <p className="text-sm text-muted">
            Cases are checked in order. A value that matches none follows Default.
          </p>
        </>
      );
    }
    case 'logic.merge':
      return (
        <p className="text-sm text-muted">
          Joins paths back into one. It runs once, after the paths that were followed have finished.
        </p>
      );
    case 'logic.stop':
      return (
        <>
          <PlainSelect
            label="Ends with"
            info="Whether the run counts as a success or a failure."
            value={s(c['outcome']) || 'success'}
            onChange={(v) => onConfig({ outcome: v })}
            options={[
              ['success', 'Success'],
              ['failure', 'A failure message'],
            ]}
          />
          <TemplateField
            label={c['outcome'] === 'failure' ? 'Failure message' : 'Note (optional)'}
            info="Kept in the run history."
            value={s(c['message'])}
            onChange={(v) => onConfig({ message: v })}
          />
          <KeyValueList
            label="Values to return to a calling flow"
            items={list<{ key: string; value: string }>(c['returns'])}
            onChange={(returns) => onConfig({ returns })}
          />
        </>
      );
    default:
      return null;
  }
}
