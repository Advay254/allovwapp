import { useId, type SelectHTMLAttributes } from 'react';
import { InfoTip } from './info-tip';

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  helper?: string;
  info?: string;
  options: Array<{ value: string; label: string }>;
}

export function SelectField({
  label,
  helper,
  info,
  options,
  className = '',
  ...rest
}: SelectFieldProps) {
  const id = useId();
  const helperId = `${id}-helper`;
  return (
    <div className={className}>
      <div className="flex items-center">
        <label htmlFor={id} className="block text-sm font-medium text-ink">
          {label}
        </label>
        {info ? <InfoTip text={info} label={label} /> : null}
      </div>
      <select
        id={id}
        aria-describedby={helper ? helperId : undefined}
        className="mt-1 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink disabled:bg-canvas disabled:text-muted"
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {helper ? (
        <p id={helperId} className="mt-1 text-sm text-muted">
          {helper}
        </p>
      ) : null}
    </div>
  );
}
