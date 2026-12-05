import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CleanButton, CleanCard, Pill, Segmented } from '../../components/clean';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { useToast } from '../../components/feedback';
import { apiPostRoot } from '../../lib/api';
import { notificationCategoryLabel, notificationHref, type NotificationItem } from '../../lib/notifications';

interface NotificationPageResponse {
  success: boolean;
  notifications: NotificationItem[];
  total: number;
  unread: number;
  categories: string[];
  page: number;
  per_page: number;
}

type Filter = 'all' | 'unread';

/** "Hoy", "Ayer" o la fecha, para agrupar el historial por día. */
function dayLabel(value: string): string {
  const date = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  const today = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(date)) / 86_400_000);
  if (diffDays === 0) return 'Hoy';
  if (diffDays === 1) return 'Ayer';
  return date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function timeLabel(value: string): string {
  const date = new Date(value.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['notifications', 'page', filter, category, page],
    queryFn: () => apiPostRoot<NotificationPageResponse>('/api/notifications.php', { action: 'page', filter, category, page }),
    placeholderData: keepPreviousData,
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['notifications'] });

  const markRead = useMutation({
    mutationFn: (notificationId: number) => apiPostRoot<{ success: boolean }>('/api/notifications.php', { action: 'mark_read', notification_id: notificationId }),
    onSuccess: refresh,
  });

  const markAll = useMutation({
    mutationFn: () => apiPostRoot<{ success: boolean }>('/api/notifications.php', { action: 'mark_all_read' }),
    onSuccess: () => {
      refresh();
      toast('Todas las notificaciones están marcadas como leídas.');
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudieron marcar las notificaciones.', 'error'),
  });

  const data = query.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.per_page)) : 1;

  const open = (notification: NotificationItem) => {
    if (!notification.is_read) markRead.mutate(notification.id);
    const href = notificationHref(notification.url);
    if (href !== null) navigate(href);
  };

  const groups: Array<{ label: string; items: NotificationItem[] }> = [];
  for (const notification of data?.notifications ?? []) {
    const label = dayLabel(notification.created_at);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(notification);
    else groups.push({ label, items: [notification] });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Notificaciones</h1>
          <p className="mt-1 text-sm text-slate-500">
            {data ? (data.unread > 0 ? `${data.unread} sin leer` : 'Estás al día') : 'Todo el historial de avisos de tu cuenta.'}
          </p>
        </div>
        {(data?.unread ?? 0) > 0 && (
          <CleanButton variant="secondary" size="sm" icon={<CheckCheck className="h-3.5 w-3.5" />} disabled={markAll.isPending} onClick={() => markAll.mutate()}>
            Marcar todas como leídas
          </CleanButton>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented<Filter>
          label="Filtrar notificaciones"
          options={[{ key: 'all', label: 'Todas' }, { key: 'unread', label: 'Sin leer' }]}
          value={filter}
          onChange={(value) => { setFilter(value); setPage(1); }}
        />
        {(data?.categories.length ?? 0) > 1 && (
          <Select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }} aria-label="Filtrar por categoría" className="h-9 w-auto min-w-[170px] rounded-full text-xs">
            <option value="">Todas las categorías</option>
            {data?.categories.map((item) => <option key={item} value={item}>{notificationCategoryLabel(item)}</option>)}
          </Select>
        )}
      </div>

      {query.isLoading && <div className="space-y-3">{Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-16" />)}</div>}
      {query.isError && <ErrorState message={query.error instanceof Error ? query.error.message : 'No se pudieron cargar las notificaciones.'} />}

      {data && data.notifications.length === 0 && (
        <CleanCard className="px-6 py-16 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Bell className="h-5 w-5" /></span>
          <p className="mt-3 text-sm font-medium text-slate-900">{filter === 'unread' ? 'No tienes notificaciones sin leer' : 'No hay notificaciones'}</p>
          <p className="mt-1 text-xs text-slate-500">Aquí verás las tareas asignadas, menciones, aprobaciones y demás avisos.</p>
        </CleanCard>
      )}

      {data && groups.map((group) => (
        <section key={group.label} className="space-y-2">
          <h2 className="px-1 text-xs font-medium capitalize text-slate-500">{group.label}</h2>
          <CleanCard className="overflow-hidden">
            <ul className="divide-y divide-slate-100">
              {group.items.map((notification) => {
                const href = notificationHref(notification.url);
                return (
                  <li key={notification.id} className={`group flex items-start gap-3 px-5 py-3.5 transition hover:bg-slate-50/70 ${notification.is_read ? '' : 'bg-brand-50/30'}`}>
                    <span className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${notification.is_read ? 'bg-slate-200' : 'bg-brand-500'}`} aria-label={notification.is_read ? 'Leída' : 'Sin leer'} />
                    <button type="button" onClick={() => open(notification)} className={`min-w-0 flex-1 text-left ${href === null ? 'cursor-default' : ''}`}>
                      <span className={`block text-sm ${notification.is_read ? 'font-medium text-slate-600' : 'font-semibold text-slate-900'}`}>{notification.title}</span>
                      {notification.message && <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{notification.message}</span>}
                      <span className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <Pill className="px-2 py-px text-[10px]">{notificationCategoryLabel(notification.type.split('.')[0] ?? '')}</Pill>
                        <span className="tabular-nums">{timeLabel(notification.created_at)}</span>
                      </span>
                    </button>
                    {!notification.is_read && (
                      <button type="button" onClick={() => markRead.mutate(notification.id)} disabled={markRead.isPending} className="flex-shrink-0 rounded-full p-1.5 text-slate-400 transition hover:bg-white hover:text-emerald-600 disabled:opacity-50" title="Marcar como leída" aria-label="Marcar como leída">
                        <Check className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </CleanCard>
        </section>
      ))}

      {data && totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
          <span className="tabular-nums">{data.total} notificaciones · página {data.page} de {totalPages}</span>
          <div className="flex items-center gap-1.5">
            <CleanButton variant="ghost" size="sm" icon={<ChevronLeft className="h-3.5 w-3.5" />} disabled={page <= 1 || query.isFetching} onClick={() => setPage((current) => Math.max(1, current - 1))}>Anterior</CleanButton>
            <CleanButton variant="ghost" size="sm" disabled={page >= totalPages || query.isFetching} onClick={() => setPage((current) => current + 1)}>Siguiente <ChevronRight className="h-3.5 w-3.5" /></CleanButton>
          </div>
        </div>
      )}
    </div>
  );
}
