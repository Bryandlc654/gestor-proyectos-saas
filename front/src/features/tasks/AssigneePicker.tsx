import { Check, Search } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { initials } from '../../lib/format';

export interface AssigneePerson { id: number; name: string }

/** Lee la lista "3,7,12" que guardan los borradores y el campo oculto. */
export function parseAssigneeIds(value: string | null | undefined): number[] {
  return (value ?? '').split(',').map((part) => Number(part.trim())).filter((id) => Number.isInteger(id) && id > 0);
}

/** Ids de los responsables de una tarea; si la API solo trae el principal, usa ese. */
export function taskAssigneeIds(task: { assignees?: AssigneePerson[]; assignedUserId?: number | null }): number[] {
  if (task.assignees && task.assignees.length > 0) return task.assignees.map((person) => person.id);
  return task.assignedUserId ? [task.assignedUserId] : [];
}

const TONES = ['bg-brand-50 text-brand-700', 'bg-emerald-50 text-emerald-700', 'bg-amber-50 text-amber-700', 'bg-violet-50 text-violet-700', 'bg-rose-50 text-rose-700', 'bg-sky-50 text-sky-700'];
function tone(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TONES[hash % TONES.length];
}

/**
 * Selector de varios responsables para formularios no controlados: envía `assigned_user_ids`
 * ("3,7,12", el primero es el principal) en un campo oculto.
 */
export function AssigneePicker({
  people,
  defaultValue = [],
  name = 'assigned_user_ids',
  onChange,
  max = 10,
}: {
  people: AssigneePerson[];
  defaultValue?: number[];
  name?: string;
  onChange?: (ids: number[]) => void;
  max?: number;
}) {
  const [selected, setSelected] = useState<number[]>(() => defaultValue.filter((id, index, list) => list.indexOf(id) === index));
  const [query, setQuery] = useState('');
  const hiddenRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  const term = query.trim().toLowerCase();
  const visible = term === '' ? people : people.filter((person) => person.name.toLowerCase().includes(term));
  const full = selected.length >= max;

  const toggle = (id: number) => {
    const next = selected.includes(id) ? selected.filter((value) => value !== id) : full ? selected : [...selected, id];
    // El campo oculto se actualiza antes de que el onChange del formulario lea FormData (borradores).
    if (hiddenRef.current) hiddenRef.current.value = next.join(',');
    setSelected(next);
    onChange?.(next);
  };

  return (
    <div className="space-y-2">
      <input ref={hiddenRef} type="hidden" name={name} value={selected.join(',')} readOnly />
      {people.length > 8 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => { event.stopPropagation(); setQuery(event.target.value); }}
            placeholder="Buscar persona…"
            aria-label="Buscar responsable"
            className="h-8 w-full rounded-lg border border-slate-200 pl-8 pr-2.5 text-xs focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15"
          />
        </div>
      )}
      {people.length === 0 ? (
        <p className="text-xs text-slate-500">No hay miembros en este proyecto.</p>
      ) : (
        <div role="group" aria-label="Responsables" className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
          {visible.map((person) => {
            const active = selected.includes(person.id);
            const position = selected.indexOf(person.id);
            return (
              <label
                key={person.id}
                title={active && position === 0 ? `${person.name} (principal)` : person.name}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border pl-1 pr-3 text-xs font-medium transition focus-within:ring-2 focus-within:ring-brand-500/25 ${active ? 'border-brand-200 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'} ${!active && full ? 'cursor-not-allowed opacity-50' : ''}`}
              >
                <input type="checkbox" className="sr-only" checked={active} disabled={!active && full} onChange={() => toggle(person.id)} />
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${active ? 'bg-brand-600 text-white' : tone(person.name)}`}>
                  {active ? <Check className="h-3 w-3" /> : initials(person.name)}
                </span>
                {person.name}
              </label>
            );
          })}
          {visible.length === 0 && <p className="py-1 text-xs text-slate-500">Nadie coincide con «{query}».</p>}
        </div>
      )}
      <p className="text-xs text-slate-500">
        {selected.length === 0
          ? 'Sin asignar'
          : `${selected.length} ${selected.length === 1 ? 'responsable' : 'responsables'} · principal: ${byId.get(selected[0])?.name ?? '—'}`}
        {full && ` · máximo ${max}`}
      </p>
    </div>
  );
}

/** Avatares superpuestos de los responsables, con el resto agrupado en "+N". */
export function AssigneeAvatars({ people, max = 3, size = 'sm', showName = false }: { people: AssigneePerson[]; max?: number; size?: 'xs' | 'sm'; showName?: boolean }) {
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  const label = people.map((person) => person.name).join(', ');
  const dot = size === 'xs' ? 'h-4 w-4 text-[7px]' : 'h-5 w-5 text-[8px]';
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5" title={label}>
      <span className="flex shrink-0 -space-x-1.5" aria-label={`Responsables: ${label}`}>
        {shown.map((person) => (
          <span key={person.id} className={`flex items-center justify-center rounded-full font-semibold ring-2 ring-white ${dot} ${tone(person.name)}`}>{initials(person.name)}</span>
        ))}
        {rest > 0 && <span className={`flex items-center justify-center rounded-full bg-slate-100 font-semibold text-slate-600 ring-2 ring-white ${dot}`}>+{rest}</span>}
      </span>
      {showName && <span className="truncate">{people.length === 1 ? people[0].name : `${people[0].name} +${people.length - 1}`}</span>}
    </span>
  );
}
