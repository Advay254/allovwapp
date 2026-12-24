import type { Overview } from '@allov/shared';

/** Folded paper facets that sit in the corner of the page header. */
export function Facets() {
  return (
    <svg
      viewBox="0 0 200 120"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
      className="absolute inset-y-0 right-0 h-full w-2/3 opacity-90"
    >
      <path d="M60 120 130 40l70 80z" fill="#fff" opacity=".07" />
      <path d="M110 120 170 20l30 40v60z" fill="#fff" opacity=".1" />
      <path d="M116 50 188 14l-30 62-12-16z" fill="#fff" />
      <path d="m116 50 30 10 42-46z" fill="#cfdcff" />
      <path d="m146 60 1 22 11-6z" fill="#8fabf5" />
    </svg>
  );
}

/** Two-hour columns: sent rises from the middle line, received hangs below it. */
export function Flow({ series }: { series: Overview['series'] }) {
  const slots = Array.from({ length: Math.ceil(series.length / 2) }, (_, i) => {
    const pair = series.slice(i * 2, i * 2 + 2);
    return {
      at: pair[0]?.hour ?? '',
      sent: pair.reduce((n, p) => n + p.sent, 0),
      received: pair.reduce((n, p) => n + p.received, 0),
    };
  });
  const max = Math.max(1, ...slots.flatMap((s) => [s.sent, s.received]));
  const height = (n: number) => ({ height: `${(n / max) * 100}%` });
  return (
    <ol aria-label="Messages sent and received, in two-hour steps" className="flex gap-1.5">
      {slots.map((slot, i) => (
        <li
          key={slot.at}
          title={`${new Date(slot.at).getHours()}:00, ${slot.sent} sent, ${slot.received} received`}
          className="flex-1"
        >
          <span className="sr-only">
            {new Date(slot.at).getHours()}:00, {slot.sent} sent, {slot.received} received
          </span>
          <span aria-hidden="true" className="flex h-20 items-end justify-center">
            <span
              style={height(slot.sent)}
              className="w-full max-w-4 rounded-t-full bg-gradient-to-b from-blue-500 to-deep shadow-md shadow-blue-900/20"
            />
          </span>
          <span aria-hidden="true" className="mt-0.5 flex h-20 items-start justify-center">
            <span
              style={height(slot.received)}
              className="w-full max-w-4 rounded-b-full bg-gradient-to-b from-sky-300 to-sky-100 shadow-md shadow-sky-900/10"
            />
          </span>
          <span aria-hidden="true" className="mt-1 block text-center text-[10px] text-muted">
            {i % 2 === 0 ? new Date(slot.at).getHours() : '\u00a0'}
          </span>
        </li>
      ))}
    </ol>
  );
}
