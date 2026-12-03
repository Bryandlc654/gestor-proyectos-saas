/**
 * Componentes de la línea de estilos "Limpio" (ver front/ESTILOS-UI.md).
 * Base neutra, un solo acento (brand), acción principal en tinta oscura, etiquetas pastel.
 */
import clsx from 'clsx';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25';

// ------------------------------------------------------------------------------------------------
// Botones
// ------------------------------------------------------------------------------------------------

type CleanButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger-ghost';
  size?: 'sm' | 'md';
  icon?: ReactNode;
};

export const cleanButtonClass = (variant: CleanButtonProps['variant'] = 'primary', size: CleanButtonProps['size'] = 'md') => clsx(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
  FOCUS,
  size === 'sm' ? 'h-8 px-3 text-xs' : 'h-9 px-4 text-sm',
  variant === 'primary' && 'bg-slate-900 text-white shadow-sm hover:bg-slate-800',
  variant === 'secondary' && 'border border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-50',
  variant === 'ghost' && 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  variant === 'danger-ghost' && 'text-slate-500 hover:bg-rose-50 hover:text-rose-600',
);

export function CleanButton({ variant = 'primary', size = 'md', icon, className, children, type = 'button', ...props }: CleanButtonProps) {
  return (
    <button type={type} className={clsx(cleanButtonClass(variant, size), className)} {...props}>
      {icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, tone = 'default', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: 'default' | 'danger' }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={clsx(
        'inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition disabled:opacity-40',
        FOCUS,
        tone === 'danger' ? 'hover:bg-rose-50 hover:text-rose-600' : 'hover:bg-slate-100 hover:text-slate-700',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------------------------------------------
// Navegación y selección
// ------------------------------------------------------------------------------------------------

export interface TabItem<K extends string> { key: K; label: string; count?: number }

export function UnderlineTabs<K extends string>({ items, value, onChange, className }: { items: Array<TabItem<K>>; value: K; onChange: (key: K) => void; className?: string }) {
  return (
    <div role="tablist" className={clsx('flex gap-6 overflow-x-auto border-b border-slate-100', className)}>
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={clsx(
              '-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 pb-3 pt-1 text-sm transition',
              FOCUS,
              active ? 'border-brand-600 font-medium text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            {item.label}
            {item.count !== undefined && (
              <span className={clsx('rounded-full px-1.5 py-px text-[11px] font-medium tabular-nums', active ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500')}>{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Segmented<K extends string>({ options, value, onChange, label, className }: { options: Array<{ key: K; label: string }>; value: K; onChange: (key: K) => void; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={clsx('inline-flex rounded-full bg-slate-100 p-1', className)}>
      {options.map((option) => {
        const active = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.key)}
            className={clsx('flex-1 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition', FOCUS, active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Lista de opciones de elección única con ✓ a la derecha (como "Aspect ratio"). */
export function CheckList<K extends string>({ options, value, onChange, label }: { options: Array<{ key: K; title: string; description?: string; icon?: ReactNode }>; value: K; onChange: (key: K) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="space-y-0.5 rounded-2xl border border-slate-200/70 bg-white p-1.5">
      {options.map((option) => {
        const active = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.key)}
            className={clsx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition', FOCUS, active ? 'bg-slate-100/80' : 'hover:bg-slate-50')}
          >
            {option.icon && <span className="shrink-0 text-slate-500">{option.icon}</span>}
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-slate-900">{option.title}</span>
              {option.description && <span className="block text-xs text-slate-500">{option.description}</span>}
            </span>
            <Check className={clsx('h-4 w-4 shrink-0 text-slate-900 transition', active ? 'opacity-100' : 'opacity-0')} strokeWidth={2.5} />
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Etiquetas y avatares
// ------------------------------------------------------------------------------------------------

export type PillTone = 'violet' | 'brand' | 'emerald' | 'amber' | 'rose' | 'slate' | 'sky';

export const PILL_TONES: Record<PillTone, string> = {
  violet: 'bg-violet-50 text-violet-700',
  brand: 'bg-brand-50 text-brand-700',
  emerald: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700',
  rose: 'bg-rose-50 text-rose-700',
  slate: 'bg-slate-100 text-slate-600',
  sky: 'bg-sky-50 text-sky-700',
};

export function Pill({ tone = 'slate', children, className }: { tone?: PillTone; children: ReactNode; className?: string }) {
  return <span className={clsx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium', PILL_TONES[tone], className)}>{children}</span>;
}

const AVATAR_TONES = ['bg-sky-100 text-sky-700', 'bg-violet-100 text-violet-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-700', 'bg-rose-100 text-rose-700', 'bg-teal-100 text-teal-700'];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return ((parts[0][0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] ?? ''))).toUpperCase();
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (
    <span aria-hidden="true" className={clsx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold', AVATAR_TONES[hash % AVATAR_TONES.length], size === 'sm' ? 'h-7 w-7 text-[10px]' : 'h-9 w-9 text-xs')}>
      {initials(name)}
    </span>
  );
}

// ------------------------------------------------------------------------------------------------
// Contenedores y campos
// ------------------------------------------------------------------------------------------------

export function CleanCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('rounded-2xl border border-slate-200/70 bg-white shadow-2xs', className)}>{children}</div>;
}

export function Panel({ icon, title, description, onClose, children, className }: { icon?: ReactNode; title: string; description?: string; onClose?: () => void; children: ReactNode; className?: string }) {
  return (
    <CleanCard className={className}>
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-start gap-3">
          {icon && <span className="mt-0.5 text-slate-500">{icon}</span>}
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
          </div>
        </div>
        {onClose && <IconButton label="Cerrar" onClick={onClose}><X className="h-4 w-4" /></IconButton>}
      </div>
      <div className="p-5">{children}</div>
    </CleanCard>
  );
}

export function FieldLabel({ children, htmlFor, hint }: { children: ReactNode; htmlFor?: string; hint?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between gap-2 text-xs font-medium text-slate-700">
      <span>{children}</span>
      {hint && <span className="font-normal text-slate-400">{hint}</span>}
    </label>
  );
}

export const CleanInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function CleanInput({ className, ...props }, ref) {
  return (
    <input
      ref={ref}
      {...props}
      className={clsx('h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15', className)}
    />
  );
});

export function SearchField({ value, onChange, placeholder, className }: { value: string; onChange: (value: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={clsx('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <CleanInput type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} className="pl-9 pr-8" />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Borrar búsqueda" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Select con aspecto de etiqueta pastel (para cambiar un estado o rol en línea). */
export function PillSelect({ tone, className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { tone: PillTone }) {
  return (
    <span className={clsx('relative inline-flex items-center rounded-full', PILL_TONES[tone], className)}>
      <select
        {...props}
        className={clsx('cursor-pointer appearance-none rounded-full border-0 bg-transparent py-0.5 pl-2.5 pr-6 text-xs font-medium text-inherit disabled:cursor-not-allowed disabled:opacity-60', FOCUS)}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 opacity-70" />
    </span>
  );
}
