import { Plus, Trash2 } from 'lucide-react';
import { InfoTip } from '../components/info-tip';
import { createContext, useContext, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DataItem } from './flow-data';

/** The data a field may read. Set once by the inspector for the selected step. */
export const DataContext = createContext<DataItem[]>([]);

interface TemplateFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  helper?: string;
  info?: string;
  placeholder?: string;
  rows?: number;
}

/** A text field. Typing { opens a list of data from earlier steps. */
export function TemplateField({
  label,
  value,
  onChange,
  multiline,
  helper,
  info,
  placeholder,
  rows = 3,
}: TemplateFieldProps) {
  const id = useId();
  const items = useContext(DataContext);
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const shown = useMemo(
    () =>
      items
        .filter((i) => `${i.group} ${i.label}`.toLowerCase().includes(filter.toLowerCase()))
        .slice(0, 30),
    [items, filter],
  );

  const onInput = (next: string, caret: number | null) => {
    onChange(next);
    const before = next.slice(0, caret ?? next.length);
    const m = /\{\{?([^{}]*)$/.exec(before);
    setOpen(Boolean(m) && items.length > 0);
    setFilter(m?.[1]?.trim() ?? '');
  };

  const insert = (item: DataItem) => {
    const el = ref.current;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/\{\{?[^{}]*$/, '');
    const next = `${before}${item.insert}${value.slice(caret)}`;
    onChange(next);
    setOpen(false);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = before.length + item.insert.length;
      el?.setSelectionRange(pos, pos);
    });
  };

  const box =
    'mt-1 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-muted';
  const common = {
    id,
    value,
    placeholder,
    onChange: (e: { target: { value: string; selectionStart: number | null } }) =>
      onInput(e.target.value, e.target.selectionStart),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    },
    onBlur: () => setTimeout(() => setOpen(false), 150),
  };
  return (
    <div className="relative">
      <div className="flex items-center gap-1">
        <label htmlFor={id} className="block text-sm font-medium text-ink">
          {label}
        </label>
        {info ? <InfoTip text={info} label={label} /> : null}
      </div>
      {multiline ? (
        <textarea
          ref={(el) => void (ref.current = el)}
          rows={rows}
          className={`${box} py-2`}
          {...common}
        />
      ) : (
        <input
          ref={(el) => void (ref.current = el)}
          type="text"
          className={`${box} min-h-11`}
          {...common}
        />
      )}
      {helper ? <p className="mt-1 text-sm text-muted">{helper}</p> : null}
      {open ? (
        <ul
          role="listbox"
          aria-label="Data you can insert"
          className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-md border border-line bg-surface p-1 shadow-pop"
        >
          {shown.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted">Nothing matches.</li>
          ) : null}
          {shown.map((item) => (
            <li key={item.insert} role="option" aria-selected="false">
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-sm px-3 text-left text-sm hover:bg-canvas"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(item)}
              >
                <span className="font-mono text-ink">{item.label}</span>
                <span className="truncate text-xs text-muted">{item.group}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  helper,
  info,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  info?: string;
  helper?: string;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-center gap-1">
        <label htmlFor={id} className="block text-sm font-medium text-ink">
          {label}
        </label>
        {info ? <InfoTip text={info} label={label} /> : null}
      </div>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
        className="mt-1 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
      />
      {helper ? <p className="mt-1 text-sm text-muted">{helper}</p> : null}
    </div>
  );
}

export function PlainSelect({
  label,
  value,
  onChange,
  options,
  helper,
  info,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<[string, string]>;
  info?: string;
  helper?: string;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-center gap-1">
        <label htmlFor={id} className="block text-sm font-medium text-ink">
          {label}
        </label>
        {info ? <InfoTip text={info} label={label} /> : null}
      </div>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {helper ? <p className="mt-1 text-sm text-muted">{helper}</p> : null}
    </div>
  );
}

export function SmallButton({
  children,
  onClick,
  label,
  danger,
}: {
  children: ReactNode;
  onClick: () => void;
  label?: string;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm font-medium ${danger ? 'border-transparent text-danger hover:bg-soft-danger' : 'border-line-strong bg-surface text-ink hover:bg-canvas'}`}
    >
      {children}
    </button>
  );
}

export function KeyValueList({
  label,
  items,
  onChange,
  keyLabel = 'Name',
  valueLabel = 'Value',
}: {
  label: string;
  items: Array<{ key: string; value: string }>;
  onChange: (v: Array<{ key: string; value: string }>) => void;
  keyLabel?: string;
  valueLabel?: string;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-ink">{label}</legend>
      {items.map((item, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <TemplateField
            label={keyLabel}
            info="The name sent with this entry."
            value={item.key}
            onChange={(key) => onChange(items.map((x, j) => (j === i ? { ...x, key } : x)))}
          />
          <TemplateField
            label={valueLabel}
            info="The content of this entry. It can use data from earlier steps."
            value={item.value}
            onChange={(value) => onChange(items.map((x, j) => (j === i ? { ...x, value } : x)))}
          />
          <SmallButton
            danger
            label={`Remove ${label} row ${i + 1}`}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </SmallButton>
        </div>
      ))}
      <SmallButton onClick={() => onChange([...items, { key: '', value: '' }])}>
        <Plus className="h-4 w-4" aria-hidden="true" /> Add
      </SmallButton>
    </fieldset>
  );
}
