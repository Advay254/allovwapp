import { useId } from 'react';

export interface TrafficPoint {
  hour: string;
  sent: number;
  received: number;
}

const HEIGHT = 120;
const BAR = 10;
const GAP = 4;

/** Hourly sent and received as paired bars. The numbers are also in a table for screen readers. */
export function TrafficChart({ points }: { points: TrafficPoint[] }) {
  const titleId = useId();
  const max = Math.max(1, ...points.map((p) => Math.max(p.sent, p.received)));
  const width = points.length * (BAR * 2 + GAP);
  return (
    <figure>
      <div className="overflow-x-auto">
        <svg
          role="img"
          aria-labelledby={titleId}
          viewBox={`0 0 ${Math.max(width, 1)} ${HEIGHT + 4}`}
          className="h-36 min-w-[20rem] w-full"
          preserveAspectRatio="none"
        >
          <title id={titleId}>Messages sent and received per hour</title>
          {points.map((point, index) => {
            const x = index * (BAR * 2 + GAP);
            const sent = (point.sent / max) * HEIGHT;
            const received = (point.received / max) * HEIGHT;
            return (
              <g key={point.hour}>
                <rect
                  x={x}
                  y={HEIGHT - sent}
                  width={BAR}
                  height={sent}
                  rx="2"
                  fill="var(--allov-green-deep)"
                />
                <rect
                  x={x + BAR}
                  y={HEIGHT - received}
                  width={BAR}
                  height={received}
                  rx="2"
                  fill="var(--allov-blue)"
                />
              </g>
            );
          })}
          <line
            x1="0"
            x2={Math.max(width, 1)}
            y1={HEIGHT + 1}
            y2={HEIGHT + 1}
            stroke="var(--allov-border-strong)"
          />
        </svg>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-5 text-sm text-muted">
        <span className="inline-flex items-center gap-2">
          <span
            className="h-3 w-3 rounded-sm"
            style={{ background: 'var(--allov-green-deep)' }}
            aria-hidden="true"
          />
          Sent
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            className="h-3 w-3 rounded-sm"
            style={{ background: 'var(--allov-blue)' }}
            aria-hidden="true"
          />
          Received
        </span>
        <span>Tallest bar: {max}</span>
      </figcaption>
      <table className="sr-only">
        <caption>Messages per hour</caption>
        <thead>
          <tr>
            <th>Hour</th>
            <th>Sent</th>
            <th>Received</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.hour}>
              <td>{point.hour}</td>
              <td>{point.sent}</td>
              <td>{point.received}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Fills the hours with no traffic so the chart has an even time axis. */
export function fillHours(rows: TrafficPoint[], hours: number, now = Date.now()): TrafficPoint[] {
  const byHour = new Map(rows.map((row) => [new Date(row.hour).getTime(), row]));
  const end = Math.floor(now / 3_600_000) * 3_600_000;
  const out: TrafficPoint[] = [];
  for (let i = hours - 1; i >= 0; i -= 1) {
    const at = end - i * 3_600_000;
    out.push(byHour.get(at) ?? { hour: new Date(at).toISOString(), sent: 0, received: 0 });
  }
  return out;
}
