import { forwardRef, useEffect, useImperativeHandle, useState, type ReactNode } from 'react';

export interface SuggestionMenuItem {
  key: string;
  title: string;
  hint?: string;
  icon?: ReactNode;
}

export interface SuggestionMenuHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

interface Props {
  items: SuggestionMenuItem[];
  command: (item: SuggestionMenuItem) => void;
  empty: string;
  loading?: boolean;
}

/** Lista flotante para los menús "/" y "@" del editor (navegable con flechas y Enter). */
export const SuggestionMenu = forwardRef<SuggestionMenuHandle, Props>(function SuggestionMenu({ items, command, empty, loading }, ref) {
  const [selected, setSelected] = useState(0);
  useEffect(() => setSelected(0), [items]);

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (items.length === 0) return false;
      if (event.key === 'ArrowDown') { setSelected((value) => (value + 1) % items.length); return true; }
      if (event.key === 'ArrowUp') { setSelected((value) => (value + items.length - 1) % items.length); return true; }
      if (event.key === 'Enter' || event.key === 'Tab') { command(items[selected]); return true; }
      return false;
    },
  }), [items, selected, command]);

  return (
    <div className="max-h-72 w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl" role="listbox">
      {items.length === 0 ? (
        <p className="px-3 py-2 text-xs text-slate-400">{loading ? 'Buscando…' : empty}</p>
      ) : items.map((item, index) => (
        <button
          key={item.key}
          type="button"
          role="option"
          aria-selected={index === selected}
          onMouseEnter={() => setSelected(index)}
          onMouseDown={(event) => { event.preventDefault(); command(item); }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left ${index === selected ? 'bg-brand-50 text-brand-800' : 'text-slate-700'}`}
        >
          {item.icon && <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500">{item.icon}</span>}
          <span className="min-w-0">
            <span className="block truncate text-xs font-medium">{item.title}</span>
            {item.hint && <span className="block truncate text-[10px] text-slate-400">{item.hint}</span>}
          </span>
        </button>
      ))}
    </div>
  );
});
