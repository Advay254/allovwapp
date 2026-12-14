import { FLOW_UTILITIES, GROUP_OPERATIONS } from '@allov/shared';
import { PlainSelect, TemplateField } from './flow-fields';
import { s, type BodyProps } from './inspector-shared';

/** Settings of the Group and Tool steps. */
export function ToolActionBody({ node, ctx, onConfig }: BodyProps) {
  const c = node.config;
  const sessionOptions: Array<[string, string]> = [
    ['', 'The session that started the flow'],
    ...ctx.sessions.map((x): [string, string] => [x.id, x.name]),
  ];
  if (node.type === 'action.tool') {
    const tool = FLOW_UTILITIES.find((t) => t.id === s(c['tool'])) ?? FLOW_UTILITIES[0];
    if (!tool) return null;
    return (
      <>
        <PlainSelect
          label="Tool"
          info="The ready-made job this step does."
          value={tool.id}
          onChange={(v) => onConfig({ tool: v, option: '' })}
          options={FLOW_UTILITIES.map((t): [string, string] => [t.id, t.label])}
          helper={tool.help}
        />
        <TemplateField
          label={tool.inputLabel}
          info="What the tool works on. It can use data from earlier steps."
          value={s(c['query'])}
          onChange={(v) => onConfig({ query: v })}
          helper={tool.inputHelp}
        />
        {tool.options && tool.optionLabel ? (
          <PlainSelect
            label={tool.optionLabel}
            info="A variation of what the tool gives back."
            value={s(c['option'])}
            onChange={(v) => onConfig({ option: v })}
            options={tool.options}
          />
        ) : null}
        <p className="text-sm text-muted">
          Use the answer in a Send message step: for text, {'{{nodes["Tool"].output.text}}'}. For a
          picture or file, choose the type and put {'{{nodes["Tool"].output.url}}'} as the address.
          Check {'{{nodes["Tool"].output.found}}'} with an If step first when it may find nothing.
        </p>
      </>
    );
  }
  const op = s(c['operation']) || 'tag_all';
  const members = ['add', 'remove', 'promote', 'demote'].includes(op);
  const mention = op === 'tag_all' || op === 'tag_admins';
  return (
    <>
      <PlainSelect
        label="What to do"
        info="The change made to the group. The linked number usually has to be an admin."
        value={op}
        onChange={(v) => onConfig({ operation: v })}
        options={GROUP_OPERATIONS.map(([id, label]): [string, string] => [id, label])}
      />
      <TemplateField
        label="Group address (optional)"
        info="Left empty, the group the message came from is used."
        value={s(c['groupId'])}
        onChange={(v) => onConfig({ groupId: v })}
        helper="Empty means the group the message came from. A group address ends with @g.us."
      />
      <PlainSelect
        label="Session"
        info="The linked number this uses. Left empty, it uses the one the flow started from."
        value={s(c['sessionId'])}
        onChange={(v) => onConfig({ sessionId: v })}
        options={sessionOptions}
      />
      {mention ? (
        <TemplateField
          multiline
          label="Message above the mentions"
          info="Text sent together with the mentions."
          value={s(c['text'])}
          onChange={(v) => onConfig({ text: v })}
        />
      ) : null}
      {members ? (
        <>
          <PlainSelect
            label="Member"
            info="Who the action applies to."
            value={s(c['target']) || 'quoted'}
            onChange={(v) => onConfig({ target: v })}
            options={[
              ['quoted', 'The author of the message that was replied to'],
              ['custom', 'Numbers I choose'],
            ]}
          />
          {c['target'] === 'custom' ? (
            <TemplateField
              label="Numbers"
              info="Phone numbers with country code, separated by commas."
              value={s(c['members'])}
              onChange={(v) => onConfig({ members: v })}
              helper="Digits with the country code, separated by commas or spaces."
            />
          ) : null}
        </>
      ) : null}
      <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={c['requireAdmin'] !== false}
          onChange={(e) => onConfig({ requireAdmin: e.target.checked })}
        />
        Only a group admin can trigger this
      </label>
      <p className="text-sm text-muted">
        The linked number must be an admin of the group for WhatsApp to accept member and lock
        changes. Keep the admin check on for flows that members can start.
      </p>
    </>
  );
}
