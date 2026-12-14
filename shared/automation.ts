import { Type, type Static } from '@sinclair/typebox';

/** Per session automation. Everything is off by default. There are no numeric caps. */

const Numbers = Type.Array(Type.String({ pattern: '^[0-9]{7,15}$' }), { maxItems: 500 });

export const AUTOMATION_COMMANDS = ['help', 'status', 'pause', 'resume', 'paused'] as const;

export const AutomationSchema = Type.Object(
  {
    takeover: Type.Object(
      {
        enabled: Type.Boolean(),
        pauseMinutes: Type.Integer({ minimum: 5, maximum: 1440 }),
      },
      { additionalProperties: false },
    ),
    batching: Type.Object(
      {
        enabled: Type.Boolean(),
        quietSeconds: Type.Integer({ minimum: 2, maximum: 15 }),
        maxHoldSeconds: Type.Integer({ minimum: 5, maximum: 30 }),
      },
      { additionalProperties: false },
    ),
    autoStatus: Type.Object(
      {
        view: Type.Boolean(),
        react: Type.Boolean(),
        reaction: Type.String({ minLength: 1, maxLength: 8 }),
        allow: Numbers,
        block: Numbers,
      },
      { additionalProperties: false },
    ),
    selfCommands: Type.Object(
      {
        enabled: Type.Boolean(),
        marker: Type.String({ minLength: 2, maxLength: 12 }),
        allowed: Type.Array(Type.Union(AUTOMATION_COMMANDS.map((c) => Type.Literal(c)))),
      },
      { additionalProperties: false },
    ),
    tools: Type.Optional(
      Type.Object(
        { on: Type.Array(Type.String(), { maxItems: 30 }), others: Type.Boolean() },
        { additionalProperties: false },
      ),
    ),
    presence: Type.Object(
      { alwaysOnline: Type.Boolean(), readReceipts: Type.Boolean() },
      { additionalProperties: false },
    ),
    calls: Type.Object(
      { autoReject: Type.Boolean(), replyText: Type.String({ maxLength: 500 }) },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);
export type Automation = Static<typeof AutomationSchema>;

export const AUTOMATION_DEFAULTS: Automation = {
  takeover: { enabled: false, pauseMinutes: 120 },
  batching: { enabled: false, quietSeconds: 4, maxHoldSeconds: 12 },
  autoStatus: { view: false, react: false, reaction: '\u{1F44D}', allow: [], block: [] },
  selfCommands: {
    enabled: false,
    marker: '!!',
    allowed: ['help', 'status', 'pause', 'resume', 'paused'],
  },
  tools: { on: [], others: false },
  presence: { alwaysOnline: false, readReceipts: false },
  calls: { autoReject: false, replyText: '' },
};

/** Fills gaps in a stored value with defaults, one section at a time. */
export function withAutomationDefaults(stored: unknown): Automation {
  const given = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(AUTOMATION_DEFAULTS)) {
    const part = given[key];
    out[key] = { ...fallback, ...(part && typeof part === 'object' ? part : {}) };
  }
  return out as unknown as Automation;
}
