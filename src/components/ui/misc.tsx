import type { ReactNode } from 'react';
import { formatMoney } from '@/domain';
import { cn, hueFor, initials } from '@/lib/utils';

export function Avatar({
  id,
  name,
  size = 36,
  muted,
  className,
}: {
  id: string;
  name: string;
  size?: number;
  muted?: boolean;
  className?: string;
}) {
  const hue = hueFor(id);
  return (
    <span
      aria-hidden
      className={cn('inline-grid shrink-0 place-items-center rounded-full font-semibold select-none', muted && 'opacity-45 grayscale', className)}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(11, size * 0.38),
        background: `hsl(${hue} 70% 88%)`,
        color: `hsl(${hue} 55% 26%)`,
      }}
    >
      {initials(name)}
    </span>
  );
}

export function Money({
  amount,
  currency,
  signed,
  tone,
  className,
}: {
  amount: number;
  currency: string;
  signed?: boolean;
  tone?: 'auto' | 'none';
  className?: string;
}) {
  const color = tone === 'auto' ? (amount > 0 ? 'text-owed' : amount < 0 ? 'text-owes' : 'text-muted') : '';
  return <span className={cn('tabular', color, className)}>{formatMoney(amount, currency, { signed })}</span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-xl bg-surface-2', className)} />;
}

export function EmptyState({
  icon,
  title,
  body,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-10 text-center', className)}>
      <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-surface-2 text-muted">{icon}</div>
      <h3 className="text-lg font-bold">{title}</h3>
      <p className="mt-1 max-w-sm text-muted">{body}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  onChange: (v: T) => void;
  options: ReadonlyArray<{ value: T; label: ReactNode; title?: string }>;
  label: string;
  className?: string;
}

export function Segmented<T extends string>({ value, onChange, options, label, className }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex rounded-xl bg-surface-2 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex-1 rounded-[9px] px-3 py-1.5 text-sm font-semibold transition',
            value === o.value ? 'bg-surface text-text shadow-sm' : 'text-muted hover:text-text',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({
  selected,
  onClick,
  children,
  className,
  disabled,
  title,
}: {
  selected?: boolean;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium whitespace-nowrap transition',
        selected ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface text-text hover:bg-surface-2',
        disabled && 'opacity-50',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="label">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="mt-1 text-sm text-owes">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-sm text-faint">{hint}</p>
      ) : null}
    </div>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'owed' | 'owes' | 'warn' | 'brand'; className?: string }) {
  const tones = {
    neutral: 'bg-surface-2 text-muted',
    owed: 'bg-owed-soft text-owed',
    owes: 'bg-owes-soft text-owes',
    warn: 'bg-warn-soft text-warn',
    brand: 'bg-brand/12 text-brand',
  };
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  );
}
