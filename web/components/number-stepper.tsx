import { Minus, Plus } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { InfoTip } from './info-tip';

interface Props {
  label: string;
  helper?: string | undefined;
  info?: string | undefined;
  value: number;
  min: number;
  max: number;
  step?: number | undefined;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/** A number field with minus and plus buttons. Typed values are corrected when the field is left. */
export function NumberStepper(props: Props) {
  const { label, helper, info, value, min, max, step = 1, disabled, onChange } = props;
  const id = useId();
  const [text, setText] = useState(String(value));
  const [note, setNote] = useState('');
  useEffect(() => setText(String(value)), [value]);

  const commit = (raw: number) => {
    const given = Number.isFinite(raw) ? raw : value;
    const whole = step < 1 ? given : Math.round(given);
    const next = Math.min(max, Math.max(min, Number(whole.toFixed(4))));
    setNote(next === given ? '' : `Changed to ${next}, the nearest allowed value.`);
    setText(String(next));
    if (next !== value) onChange(next);
  };
  const button =
    'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-line-strong text-ink disabled:opacity-40';

  return (
    <div>
      <span className="flex items-center gap-1">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {info ? <InfoTip text={info} label={label} /> : null}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={button}
          aria-label={`Decrease ${label}`}
          disabled={disabled || value <= min}
          onClick={() => commit(value - step)}
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={text}
          disabled={disabled}
          onChange={(event) => {
            setText(event.target.value);
            const typed = Number(event.target.value);
            if (event.target.value !== '' && typed >= min && typed <= max) onChange(typed);
          }}
          onBlur={() => commit(text === '' ? Number.NaN : Number(text))}
          className="h-11 w-28 rounded-md border border-line-strong bg-surface px-3 text-center text-ink"
        />
        <button
          type="button"
          className={button}
          aria-label={`Increase ${label}`}
          disabled={disabled || value >= max}
          onClick={() => commit(value + step)}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-1 text-xs text-muted" aria-live="polite">
        {note || `${helper ? `${helper} ` : ''}From ${min} to ${max}.`}
      </p>
    </div>
  );
}
