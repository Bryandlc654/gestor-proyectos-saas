/** Utilidades de menciones compartidas por el editor y la vista de lectura. */
export type MentionKind = 'user' | 'project' | 'task' | 'wiki' | 'company' | 'deal';

export interface MentionItem { id: string; kind: MentionKind; label: string; hint: string }

export const MENTION_KIND_LABEL: Record<MentionKind, string> = {
  user: 'Persona',
  project: 'Proyecto',
  task: 'Tarea',
  wiki: 'Wiki',
  company: 'Empresa',
  deal: 'Negocio',
};

/** Ruta interna (sin /app) a la que lleva una mención, o null si no tiene página (personas). */
export function mentionPath(id: string): string | null {
  const [kind, rawId, extra] = id.split(':');
  switch (kind) {
    case 'project': return `/projects/${rawId}`;
    case 'task': return extra ? `/projects/${extra}?task=${rawId}` : null;
    case 'wiki': return `/wiki/${rawId}`;
    case 'company': return `/crm/companies/${rawId}`;
    case 'deal': return '/crm';
    default: return null;
  }
}
