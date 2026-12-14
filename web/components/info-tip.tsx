import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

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
  const [place, setPlace] = useState({ left: 12, top: 12, arrow: 24, above: false });
  const note = useRef<HTMLSpanElement>(null);

  // Keep the note inside the screen with a 12 px margin, below the button or above it.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const anchor = wrap.current?.getBoundingClientRect();
      const box = note.current;
      if (!anchor || !box) return;
      const width = box.offsetWidth;
      const centre = anchor.left + anchor.width / 2;
      const left = Math.max(12, Math.min(centre - width / 2, window.innerWidth - width - 12));
      const height = box.offsetHeight;
      const above = anchor.bottom + height + 12 > window.innerHeight && anchor.top > height + 12;
      const top = above ? anchor.top - height - 6 : anchor.bottom + 6;
      setPlace({ left, top, arrow: Math.max(16, Math.min(centre - left, width - 16)), above });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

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
          ref={note}
          id={id}
          role="note"
          style={{ left: place.left, top: place.top }}
          className="fixed z-50 w-64 max-w-[calc(100vw-24px)] rounded-3xl bg-[#e3efff] p-4 text-sm font-normal text-[#0b2147] shadow-lg"
        >
          <span
            aria-hidden="true"
            style={{ left: place.arrow - 6 }}
            className={`absolute h-3 w-3 rotate-45 bg-[#e3efff] ${place.above ? '-bottom-1' : '-top-1'}`}
          />
          <span className="relative block max-h-[40vh] overflow-y-auto">{text}</span>
        </span>
      ) : null}
    </span>
  );
}
