export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string | null;
  url: string | null;
  read_at: string | null;
  is_read: boolean;
  created_at: string;
  /** Fecha ya formateada (solo en el historial paginado) */
  created_at_label?: string;
}

/**
 * Ruta del router para el enlace de una notificación. El router usa basename "/app", así que la ruta
 * NO debe empezar por "/app" (navigate("/app/x") acabaría en "/app/app/x", la página 404).
 */
export function notificationHref(url: string | null): string | null {
  if (url === null || url === '') return null;

  const cleaned = url.replace(/^\/+/, '').replace(/^app(?:\/|$)/, '');
  if (cleaned === '') return '/';
  const project = cleaned.match(/^project\/(\d+)(.*)$/);
  if (project) return `/projects/${project[1]}${project[2] ?? ''}`;
  if (/^invoices?(?:[/?#]|$)/.test(cleaned)) return '/billing';
  if (/^tasks(?:[/?#]|$)/.test(cleaned)) return '/tasks';
  if (/^crm(?:[/?#]|$)/.test(cleaned)) return '/crm';
  if (/^cash(?:[/?#]|$)/.test(cleaned)) return '/cash';
  if (/^reports(?:[/?#]|$)/.test(cleaned)) return '/reports';
  if (/^support(?:[/?#]|$)/.test(cleaned)) return '/support';
  if (/^settings(?:[/?#]|$)/.test(cleaned)) return '/settings';
  return `/${cleaned}`;
}

/** Nombre de cada categoría (prefijo del tipo: "task" en task.assigned) */
export const NOTIFICATION_CATEGORIES: Record<string, string> = {
  task: 'Tareas',
  project: 'Proyectos',
  comment: 'Comentarios',
  ticket: 'Tickets',
  chat: 'Chat',
  approval: 'Aprobaciones',
  invoice: 'Facturación',
  finance: 'Finanzas',
  cash: 'Caja',
  crm: 'CRM',
  brief: 'Briefs',
  nps: 'Encuestas NPS',
  team: 'Equipo',
  support: 'Soporte',
  retainer: 'Contratos recurrentes',
};

export function notificationCategoryLabel(category: string): string {
  return NOTIFICATION_CATEGORIES[category] ?? category.charAt(0).toUpperCase() + category.slice(1);
}
