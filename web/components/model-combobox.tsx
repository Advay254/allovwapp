import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { InfoTip } from './info-tip';

interface ModelComboboxProps {
  label: string;
  info?: string;
  value: string;
  onChange: (value: string) => void;
  models: string[];
  /** When the endpoint has no model list the person types a name. */
  listAvailable: boolean;
  loading?: boolean;
  disabled?: boolean;
  /** An extra first choice that stores an empty value, such as "Use the default model". */
  emptyChoice?: string;
  helper?: string;
}

/**
 * A searchable list of models. One tap picks one. On a phone the list opens as a full width sheet.
 * A saved model that is not in the list stays selected and is not erased.
 */
export function ModelCombobox(props: ModelComboboxProps) {
  const { label, info, value, onChange, models, listAvailable, loading, disabled } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const id = useId();

  const choices = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const found = models.filter((name) => name.toLowerCase().includes(needle));
    return props.emptyChoice && !needle ? ['', ...found] : found;
  }, [models, query, props.emptyChoice]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
    setQuery('');
  };
  const missing = value !== '' && models.length > 0 && !models.includes(value);
  const shown = value === '' && props.emptyChoice ? props.emptyChoice : value;

  if (!listAvailable) {
    return (
      <div>
        <div className="flex items-center">
          <label htmlFor={id} className="block text-sm font-medium text-ink">
            {label}
          </label>
          {info ? <InfoTip text={info} label={label} /> : null}
        </div>
        <input
          id={id}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="mt-1 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink disabled:bg-canvas disabled:text-muted"
        />
        {props.helper ? <p className="mt-1 text-sm text-muted">{props.helper}</p> : null}
      </div>
    );
  }

  return (
    <div ref={wrap} className="relative">
      <div className="flex items-center">
        <label htmlFor={id} className="block text-sm font-medium text-ink">
          {label}
        </label>
        {info ? <InfoTip text={info} label={label} /> : null}
      </div>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        autoComplete="off"
        disabled={disabled}
        value={open ? query : shown}
        placeholder={loading ? 'Loading models' : 'Search models'}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
          else if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
            setActive((n) => Math.min(n + 1, Math.max(choices.length - 1, 0)));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive((n) => Math.max(n - 1, 0));
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            const choice = choices[active];
            if (choice !== undefined) pick(choice);
            else if (query.trim()) pick(query.trim());
          }
        }}
        className="mt-1 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-muted disabled:bg-canvas disabled:text-muted"
      />
      {open ? (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className="fixed inset-x-0 bottom-0 z-40 max-h-[70vh] overflow-y-auto rounded-t-lg border border-line-strong bg-surface p-1 shadow-md sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:right-0 sm:top-full sm:mt-1 sm:max-h-64 sm:rounded-md"
        >
          {choices.length === 0 ? (
            <li className="px-3 py-3 text-sm text-muted">
              {query.trim() ? 'No model matches. Press Enter to use what you typed.' : 'No models.'}
            </li>
          ) : null}
          {choices.map((name, index) => (
            <li
              key={name || 'default'}
              id={`${id}-${index}`}
              role="option"
              aria-selected={name === value}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => pick(name)}
              className={`flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm text-ink ${index === active ? 'bg-soft-info' : ''}`}
            >
              {name || props.emptyChoice}
            </li>
          ))}
        </ul>
      ) : null}
      {missing ? (
        <p className="mt-1 text-sm text-muted">
          This model is saved but the endpoint does not list it. It stays selected.
        </p>
      ) : props.helper ? (
        <p className="mt-1 text-sm text-muted">{props.helper}</p>
      ) : null}
    </div>
  );
}
