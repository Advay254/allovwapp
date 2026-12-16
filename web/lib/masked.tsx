import type { ReactNode } from 'react';

/** The placeholder the server sends to guests in place of real values. */
export const MASK = '\u2022\u2022\u2022\u2022\u2022\u2022';

/** Shows a value. A masked placeholder is blurred, so a guest sees that something is hidden. */
export function Masked({ children }: { children: ReactNode }) {
  if (children !== MASK) return <>{children}</>;
  return (
    <span className="select-none blur-sm" title="Hidden in guest view" aria-label="Hidden value">
      {MASK}
    </span>
  );
}
