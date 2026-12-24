import { LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes, ComponentType } from 'react';

type Variant = 'primary' | 'secondary' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
}

const VARIANTS: Record<Variant, string> = {
  // Primary actions are solid ink.
  primary: 'bg-link text-white shadow-[4px_4px_10px_rgba(20,45,120,0.22),-3px_-3px_8px_rgba(255,255,255,0.72)] hover:bg-deep hover:shadow-[6px_6px_13px_rgba(20,45,120,0.24),-3px_-3px_8px_rgba(255,255,255,0.7)]',
  secondary: 'border border-white/70 bg-canvas text-ink shadow-[var(--neu-raised-sm)] hover:shadow-[var(--neu-inset)]',
  danger: 'border border-danger/30 bg-canvas text-danger shadow-[var(--neu-raised-sm)] hover:bg-soft-danger',
};

export function Button({
  variant = 'primary',
  loading = false,
  icon: Icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {loading ? (
        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : Icon ? (
        <Icon className="h-4 w-4" aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
}
