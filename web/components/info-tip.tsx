import { useEffect, useId, useRef, useState } from 'react';

interface InfoTipProps {
  /** One or two plain sentences, under 200 characters. */
  text: string;
  /** Names the field for screen readers, for example "Endpoint". */
  label?: string;
}

/**
 * A small info button next to a label. Tap or click opens a short note. It closes on an outside
 * tap or Escape, and also opens on keyboard focus on a desktop.
 */
export function InfoTip({ text, label }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span ref={wrap} className="relative inline-flex align-middle">
      <button
        type="button"
        aria-label={label ? `About ${label}` : 'More information'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((value) => !value)}
        onFocus={(event) => {
          // A keyboard focus opens the note. A tap also focuses, and its click then toggles it.
          if (event.currentTarget.matches(':focus-visible')) setOpen(true);
        }}
        className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <svg
          viewBox="0 0 20 20"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="10" cy="10" r="7.25" />
          <path d="M10 9v4.5" strokeLinecap="round" />
          <circle cx="10" cy="6.4" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      </button>
      {open ? (
        <span
          id={id}
          role="note"
          className="absolute left-0 top-full z-30 -mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-md border border-line-strong bg-surface p-3 text-sm font-normal text-ink shadow-md"
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}
