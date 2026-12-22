import { useId } from 'react';
import { InfoTip } from './info-tip';

interface ToggleProps {
  label: string;
  help?: string;
  /** A short note shown behind an info button. */
  info?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}

/** A labelled switch. It is a real checkbox, so keyboard and screen readers work as expected. */
export function Toggle({ label, help, info, checked, onChange, disabled }: ToggleProps) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-start gap-3 py-1">
      {/* The box sits in a 44 pixel tap area. This label has no text, the text label is next to it. */}
      <label className="-ml-3 -my-1 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
        <input
          id={id}
          type="checkbox"
          role="switch"
          className="h-5 w-5 shrink-0"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          aria-describedby={help ? `${id}-help` : undefined}
        />
      </label>
      <label htmlFor={id} className="min-w-0 self-center text-sm text-ink">
        <span className="font-medium">{label}</span>
        {help ? (
          <span id={`${id}-help`} className="block text-muted">
            {help}
          </span>
        ) : null}
      </label>
      {info ? <InfoTip text={info} label={label} /> : null}
    </div>
  );
}
