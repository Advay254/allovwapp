export interface HistoryEvent {
  at: Date;
  fromStatus: string | null;
  toStatus: string;
}

const MIN_DROPS = 4;
const MAX_SPREAD_SECONDS = 120;

function describeSeconds(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)} seconds`;
  const minutes = seconds / 60;
  if (minutes < 90) return `${Math.round(minutes)} minutes`;
  return `${Math.round((minutes / 60) * 10) / 10} hours`;
}

/**
 * A drop is a change from connected to anything else. When the last drops are evenly spaced,
 * the gaps between them differ by no more than 2 minutes, which usually means a timer or an
 * idle timeout somewhere on the path. The sentence is computed from stored events only.
 * Returns null when the drops do not form that pattern.
 */
export function describeDropPattern(events: HistoryEvent[]): string | null {
  const drops = events
    .filter((event) => event.fromStatus === 'connected' && event.toStatus !== 'connected')
    .map((event) => event.at.getTime())
    .sort((a, b) => a - b)
    .slice(-5);
  if (drops.length < MIN_DROPS) return null;
  const gaps: number[] = [];
  for (let i = 1; i < drops.length; i += 1) {
    gaps.push(((drops[i] ?? 0) - (drops[i - 1] ?? 0)) / 1000);
  }
  const spread = Math.max(...gaps) - Math.min(...gaps);
  if (spread > MAX_SPREAD_SECONDS) return null;
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  return `The last ${drops.length} drops happened about ${describeSeconds(mean)} apart, each gap within 2 minutes of the others. Drops this evenly spaced often point to a timeout somewhere between this service and WhatsApp, such as the host or a network device.`;
}
