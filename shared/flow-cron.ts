/** Five field cron: minute hour day-of-month month day-of-week. Evaluated in a named time zone. */
export interface ParsedCron {
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  dow: Set<number>;
  domAny: boolean;
  dowAny: boolean;
}

function field(text: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of text.split(',')) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) return null;
    let lo = min;
    let hi = max;
    if (m[1] !== '*') {
      const [a, b] = (m[1] as string).split('-');
      lo = Number(a);
      hi = b === undefined ? (m[2] ? max : lo) : Number(b);
    }
    if (lo < min || hi > max || lo > hi) return null;
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out.size ? out : null;
}

export function parseCron(expression: string): ParsedCron | null {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [mi, ho, dom, mo, dow] = parts as [string, string, string, string, string];
  const minute = field(mi, 0, 59);
  const hour = field(ho, 0, 23);
  const days = field(dom, 1, 31);
  const month = field(mo, 1, 12);
  const week = field(dow, 0, 7);
  if (!minute || !hour || !days || !month || !week) return null;
  if (week.has(7)) week.add(0);
  return {
    minute,
    hour,
    dom: days,
    month,
    dow: week,
    domAny: dom === '*',
    dowAny: dow === '*',
  };
}

export function validTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function parts(
  date: Date,
  zone: string,
): { minute: number; hour: number; day: number; month: number; dow: number } {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      weekday: 'short',
    });
    formatters.set(zone, f);
  }
  const map: Record<string, string> = {};
  for (const p of f.formatToParts(date)) map[p.type] = p.value;
  const dows = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return {
    minute: Number(map['minute']),
    hour: Number(map['hour']) % 24,
    day: Number(map['day']),
    month: Number(map['month']),
    dow: dows.indexOf(map['weekday'] ?? ''),
  };
}

export function cronMatches(cron: ParsedCron, date: Date, zone: string): boolean {
  const p = parts(date, zone);
  if (!cron.minute.has(p.minute) || !cron.hour.has(p.hour) || !cron.month.has(p.month))
    return false;
  const domOk = cron.dom.has(p.day);
  const dowOk = cron.dow.has(p.dow);
  if (cron.domAny && cron.dowAny) return true;
  if (cron.domAny) return dowOk;
  if (cron.dowAny) return domOk;
  return domOk || dowOk;
}

/** The next times a schedule fires, for the editor to show. Looks ahead 45 days at most. */
export function nextRuns(
  expression: string,
  zone: string,
  count: number,
  from = new Date(),
): Date[] {
  const cron = parseCron(expression);
  if (!cron || !validTimeZone(zone)) return [];
  const out: Date[] = [];
  const t = new Date(Math.floor(from.getTime() / 60_000) * 60_000 + 60_000);
  for (let i = 0; i < 45 * 1440 && out.length < count; i += 1) {
    if (cronMatches(cron, t, zone)) out.push(new Date(t));
    t.setTime(t.getTime() + 60_000);
  }
  return out;
}
