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
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="mt-1 h-5 w-5 shrink-0"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={help ? `${id}-help` : undefined}
      />
      <label htmlFor={id} className="min-w-0 text-sm text-ink">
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
