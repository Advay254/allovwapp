import { SESSION_STATUSES, nextRuns } from '@allov/shared';
import { Button } from '../components/button';
import { KeyValueList, PlainSelect, TemplateField } from './flow-fields';
import { list, s, type BodyProps } from './inspector-shared';
const CRON_PRESETS: Array<[string, string]> = [
  ['*/5 * * * *', 'Every 5 minutes'],
  ['0 * * * *', 'Every hour'],
  ['0 9 * * *', 'Every day at 09:00'],
  ['0 9 * * 1-5', 'Weekdays at 09:00'],
  ['0 8 * * 1', 'Mondays at 08:00'],
  ['custom', 'Custom'],
];

export function TriggerBody({ node, ctx, onConfig }: BodyProps) {
  const c = node.config;
  switch (node.type) {
    case 'trigger.message':
      return (
        <>
          <PlainSelect
            label="Chats"
            info="Whether private chats, groups or both can start this flow."
            value={s(c['chatType']) || 'direct'}
            onChange={(v) => onConfig({ chatType: v })}
            options={[
              ['direct', 'Direct chats only'],
              ['group', 'Groups only'],
              ['any', 'Direct chats and groups'],
            ]}
            helper="Groups are ignored unless you choose them here."
          />
          <TemplateField
            label="Only these senders"
            info="Left empty, anyone can start the flow."
            value={list<string>(c['senders']).join(', ')}
            onChange={(v) =>
              onConfig({
                senders: v
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
            helper="Phone numbers with country code, separated by commas. Leave empty for everyone."
          />
          <PlainSelect
            label="Message text"
            info="What the message must say to start the flow."
            value={s(c['mode']) || 'any'}
            onChange={(v) => onConfig({ mode: v })}
            options={[
              ['any', 'Any message'],
              ['contains', 'Contains'],
              ['starts_with', 'Starts with'],
              ['equals', 'Equals'],
              ['wildcard', 'Matches a pattern'],
            ]}
          />
          {s(c['mode']) && s(c['mode']) !== 'any' ? (
            <TemplateField
              label="Text"
              info="The words to look for."
              value={s(c['value'])}
              onChange={(v) => onConfig({ value: v })}
              helper={
                c['mode'] === 'wildcard'
                  ? 'Use * for any text and ? for one character.'
                  : 'Case does not matter.'
              }
            />
          ) : null}
        </>
      );
    case 'trigger.webhook':
      return (
        <>
          <p className="text-sm text-muted">
            Another app sends a POST request to a secret address. The JSON it sends is available as
            trigger.body.
          </p>
          <div className="rounded-md border border-line bg-canvas p-3 text-sm">
            <p className="font-medium text-ink">Address</p>
            <p className="mt-1 break-all font-mono text-xs text-ink">
              {ctx.webhook.baseUrl}/hooks/flows/{ctx.webhook.flowId}/
              {ctx.webhook.revealed ??
                (ctx.webhook.hasToken ? '<secret kept>' : '<created when you publish>')}
            </p>
            {ctx.webhook.revealed ? (
              <p className="mt-2 font-medium text-warn">
                Copy this address now. The secret is shown only once.
              </p>
            ) : null}
          </div>
          {ctx.webhook.hasToken || ctx.webhook.published ? (
            <Button
              variant="secondary"
              loading={ctx.webhook.regenerating}
              onClick={ctx.webhook.onRegenerate}
            >
              Make a new secret address
            </Button>
          ) : null}
          <p className="text-sm text-muted">Making a new address stops the old one at once.</p>
        </>
      );
    case 'trigger.schedule': {
      const cron = s(c['cron']);
      const preset = CRON_PRESETS.some(([v]) => v === cron) ? cron : 'custom';
      const zone = s(c['timezone']) || 'UTC';
      const upcoming = nextRuns(cron, zone, 3);
      return (
        <>
          <PlainSelect
            label="How often"
            info="When the flow starts by itself."
            value={preset}
            onChange={(v) => v !== 'custom' && onConfig({ cron: v })}
            options={CRON_PRESETS}
          />
          <TemplateField
            label="Schedule (minute hour day month weekday)"
            info="Five values, for example 0 9 * * 1 for Mondays at nine."
            value={cron}
            onChange={(v) => onConfig({ cron: v })}
            helper="For example 30 7 * * 1-5 is 07:30 on weekdays."
          />
          <TemplateField
            label="Time zone"
            info="The clock the schedule follows."
            value={zone}
            onChange={(v) => onConfig({ timezone: v })}
            helper="For example Africa/Nairobi or UTC."
          />
          <div className="text-sm text-muted" aria-live="polite">
            {upcoming.length ? (
              <>
                <p className="font-medium text-ink">Next runs</p>
                <ul>
                  {upcoming.map((d) => (
                    <li key={d.toISOString()}>
                      {d.toLocaleString(undefined, {
                        timeZone: zone,
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>No upcoming run found. Check the schedule and time zone.</p>
            )}
          </div>
        </>
      );
    }
    case 'trigger.session_status':
      return (
        <fieldset>
          <legend className="text-sm font-medium text-ink">Start when a session becomes</legend>
          {SESSION_STATUSES.map((st) => (
            <label key={st} className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={list<string>(c['statuses']).includes(st)}
                onChange={(e) =>
                  onConfig({
                    statuses: e.target.checked
                      ? [...list<string>(c['statuses']), st]
                      : list<string>(c['statuses']).filter((x) => x !== st),
                  })
                }
              />
              {st.replace('_', ' ')}
            </label>
          ))}
        </fieldset>
      );
    case 'trigger.status_received':
      return (
        <TemplateField
          label="Only these contacts"
          info="Left empty, every contact counts."
          value={list<string>(c['senders']).join(', ')}
          onChange={(v) =>
            onConfig({
              senders: v
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean),
            })
          }
          helper="Phone numbers with country code. Leave empty for every contact."
        />
      );
    case 'trigger.error':
      return (
        <p className="text-sm text-muted">
          Starts when another flow fails and names this flow as its error flow. It receives the
          failed flow, the step and the error as trigger.workflow, trigger.node and trigger.error. A
          flow started this way never reports its own failure, so reports cannot loop.
        </p>
      );
    case 'trigger.called':
      return (
        <KeyValueList
          label="Inputs this flow expects"
          keyLabel="Name"
          valueLabel="Note"
          items={list<{ name: string; type: string }>(c['inputs']).map((i) => ({
            key: i.name,
            value: i.type,
          }))}
          onChange={(rows) =>
            onConfig({
              inputs: rows.map((r) => ({ name: r.key, type: r.value || 'text', required: true })),
            })
          }
        />
      );
    default:
      return null;
  }
}
