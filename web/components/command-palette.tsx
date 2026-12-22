import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog } from './dialog';

export interface PaletteItem {
  label: string;
  to: string;
  group: string;
  external?: boolean;
}

/** Ctrl+K or Cmd+K, or the Search button, opens a list of places to jump to. */
export function CommandPalette({ items }: { items: PaletteItem[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0);
  }, [open]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? items.filter((item) => `${item.group} ${item.label}`.toLowerCase().includes(q))
      : items;
  }, [items, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
    setIndex(0);
  };
  const go = (item: PaletteItem | undefined) => {
    if (!item) return;
    close();
    if (item.external) window.location.assign(item.to);
    else navigate(item.to);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex(Math.min(shown.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex(Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(shown[index]);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-line-strong px-3 text-sm text-muted hover:text-ink"
      >
        <Search className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">Search</span>
        <kbd className="hidden rounded border border-line px-1 font-mono text-xs sm:inline">
          Ctrl K
        </kbd>
      </button>
      <Dialog open={open} onClose={close} title="Go to">
        <label htmlFor="palette-input" className="sr-only">
          Search pages
        </label>
        <input
          id="palette-input"
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown[index] ? `palette-${index}` : undefined}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Type a page name"
          className="min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
        />
        <ul
          id="palette-list"
          role="listbox"
          aria-label="Pages"
          className="mt-3 max-h-72 overflow-y-auto"
        >
          {shown.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted">Nothing matches that.</li>
          ) : null}
          {shown.map((item, position) => (
            <li
              key={item.to}
              id={`palette-${position}`}
              role="option"
              aria-selected={position === index}
            >
              <button
                type="button"
                onClick={() => go(item)}
                className={`flex min-h-11 w-full items-center justify-between rounded-md px-3 text-left text-sm ${position === index ? 'bg-canvas font-medium' : ''}`}
              >
                <span>{item.label}</span>
                <span className="text-xs text-muted">{item.group}</span>
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}
