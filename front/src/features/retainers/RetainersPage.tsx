import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ChevronDown, Pause, Pencil, Play, Plus, RefreshCw, Repeat, Square, Trash2, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useConfirm, useToast } from '../../components/feedback';
import { Card, EmptyState, ErrorState, Input, Select, Skeleton } from '../../components/ui';
import { apiGet, apiPost } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import type { Retainer, RetainersData, RetainerTask } from '../../types';
import { errorMessage, FieldLabel, ModalActions, ModalShell } from '../projects/project/shared';

const STATUS: Record<Retainer['status'], { label: string; className: string }> = {
  active: { label: 'Activo', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200/70' },
  paused: { label: 'En pausa', className: 'bg-amber-50 text-amber-700 ring-amber-200/70' },
  ended: { label: 'Finalizado', className: 'bg-slate-100 text-slate-500 ring-slate-200/70' },
};

const INVOICE_STATUS: Record<string, string> = { pendiente: 'text-amber-600', pagada: 'text-emerald-600', anulada: 'text-slate-400 line-through' };
const textareaClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15';

function formatDay(value: string | null): string {
  if (!value) return '—';
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function RetainersPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Retainer | 'new' | null>(null);
  const query = useQuery({ queryKey: ['retainers'], queryFn: () => apiGet<RetainersData>('retainers.php') });

  const run = useMutation({
    mutationFn: () => apiPost<{ message: string }>('retainers.php', { action: 'run' }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['retainers'] }); toast(result.message); },
    onError: (error) => { void queryClient.invalidateQueries({ queryKey: ['retainers'] }); toast(errorMessage(error, 'No se pudieron generar los periodos.'), 'error'); },
  });

  if (query.isLoading) return <Skeleton className="h-96" />;
  if (query.error || !query.data) return <ErrorState message={errorMessage(query.error, 'No se pudieron cargar los contratos.')} />;
  const data = query.data;
  const active = data.retainers.filter((retainer) => retainer.status === 'active');
  const upcoming = active.filter((retainer) => retainer.nextRunDate).sort((a, b) => (a.nextRunDate ?? '').localeCompare(b.nextRunDate ?? ''))[0];
  const mrrEntries = Object.entries(data.mrr);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900"><Repeat className="h-5 w-5 text-brand-600" />Contratos recurrentes</h1>
          <p className="mt-0.5 text-xs text-slate-500">Fees mensuales, trimestrales o anuales: cada periodo genera su factura y, si quieres, las tareas del mes.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={run.isPending} onClick={() => run.mutate()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60" title="Genera ahora los periodos vencidos (normalmente ocurre solo cada día)"><RefreshCw className={`h-3.5 w-3.5 ${run.isPending ? 'animate-spin' : ''}`} />Generar pendientes</button>
          <button type="button" onClick={() => setEditing('new')} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-brand-500/25 hover:bg-brand-700"><Plus className="h-3.5 w-3.5" />Nuevo contrato</button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-[11px] font-medium text-slate-500">Ingreso mensual recurrente (MRR)</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">{mrrEntries.length === 0 ? '—' : mrrEntries.map(([currency, amount]) => formatMoney(amount, currency)).join(' · ')}</p>
          <p className="text-[11px] text-slate-400">Trimestrales y anuales prorrateados por mes</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium text-slate-500">Contratos activos</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">{active.length}</p>
          <p className="text-[11px] text-slate-400">{data.retainers.length - active.length} en pausa o finalizados</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium text-slate-500">Próxima facturación</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">{upcoming ? formatDay(upcoming.nextRunDate) : '—'}</p>
          <p className="truncate text-[11px] text-slate-400">{upcoming ? `${upcoming.name} · ${formatMoney(upcoming.amount, upcoming.currency)}` : 'Sin contratos activos'}</p>
        </Card>
      </div>

      {data.retainers.length === 0 ? (
        <EmptyState title="Aún no tienes contratos recurrentes" description="Crea un contrato para tus clientes de fee mensual (redes sociales, SEO, mantenimiento…) y Vértice emitirá la factura de cada periodo automáticamente." />
      ) : (
        <div className="space-y-3">
          {data.retainers.map((retainer) => <RetainerCard key={retainer.id} retainer={retainer} data={data} onEdit={() => setEditing(retainer)} />)}
        </div>
      )}

      {editing && <RetainerForm data={data} retainer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RetainerCard({ retainer, data, onEdit }: { retainer: Retainer; data: RetainersData; onEdit: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const status = STATUS[retainer.status];

  const action = useMutation({
    mutationFn: (body: Record<string, string | number>) => apiPost<{ message: string }>('retainers.php', { retainer_id: retainer.id, ...body }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['retainers'] }); toast(result.message); },
    onError: (error) => toast(errorMessage(error, 'No se pudo actualizar el contrato.'), 'error'),
  });

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <button type="button" onClick={() => setOpen((value) => !value)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
          <ChevronDown className={`mt-1 h-4 w-4 flex-shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-semibold text-slate-900">{retainer.name}</p>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${status.className}`}>{status.label}</span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {[retainer.clientName, data.frequencies[retainer.frequency], retainer.project?.name, retainer.autoTasks ? `${retainer.tasks.length} tarea(s) por periodo` : null].filter(Boolean).join(' · ')}
            </p>
          </div>
        </button>
        <div className="flex items-center gap-4 pl-7 sm:pl-0">
          <div className="text-right">
            <p className="text-sm font-semibold text-slate-900">{formatMoney(retainer.amount, retainer.currency)}</p>
            <p className="text-[11px] text-slate-400">{retainer.status === 'active' && retainer.nextRunDate ? `Próxima: ${formatDay(retainer.nextRunDate)}` : retainer.status === 'paused' ? 'Sin facturar mientras está en pausa' : 'Sin próximas facturas'}</p>
          </div>
          <div className="flex items-center gap-0.5">
            <button type="button" onClick={onEdit} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Editar"><Pencil className="h-3.5 w-3.5" /></button>
            {retainer.status === 'active' && <button type="button" onClick={() => action.mutate({ action: 'status', status: 'paused' })} className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600" title="Pausar (no se facturan los periodos en pausa)"><Pause className="h-3.5 w-3.5" /></button>}
            {retainer.status !== 'active' && <button type="button" onClick={() => action.mutate({ action: 'status', status: 'active' })} className="rounded-lg p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600" title="Reactivar"><Play className="h-3.5 w-3.5" /></button>}
            {retainer.status !== 'ended' && <button type="button" onClick={async () => { if (await confirm({ title: 'Finalizar contrato', description: 'No se generarán más facturas ni tareas.', confirmLabel: 'Finalizar' })) action.mutate({ action: 'status', status: 'ended' }); }} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Finalizar"><Square className="h-3.5 w-3.5" /></button>}
            <button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar contrato', description: 'Se borrará el contrato y su historial de periodos. Las facturas ya emitidas se conservan en Facturación.', confirmLabel: 'Eliminar', tone: 'danger' })) action.mutate({ action: 'delete' }); }} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Eliminar"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      </div>

      {open && (
        <div className="grid gap-4 border-t border-slate-100 p-4 text-xs lg:grid-cols-2">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Condiciones</p>
            <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-slate-600">
              <dt className="text-slate-400">Vigencia</dt><dd>{formatDay(retainer.startDate)} → {retainer.endDate ? formatDay(retainer.endDate) : 'indefinido'}</dd>
              <dt className="text-slate-400">Día de cobro</dt><dd>{retainer.billingDay} de cada {retainer.frequency === 'monthly' ? 'mes' : retainer.frequency === 'quarterly' ? 'trimestre' : 'año'}</dd>
              <dt className="text-slate-400">Pago</dt><dd>a {retainer.dueDays} días</dd>
              <dt className="text-slate-400">Automático</dt><dd>{[retainer.autoInvoice && 'factura', retainer.autoTasks && 'tareas'].filter(Boolean).join(' y ')}</dd>
              {retainer.nextPeriodLabel && retainer.status === 'active' && <><dt className="text-slate-400">Próximo periodo</dt><dd>{retainer.nextPeriodLabel}</dd></>}
            </dl>
            {retainer.scope && <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-slate-600"><span className="mb-1 block text-[11px] font-semibold text-slate-400">Alcance incluido</span>{retainer.scope}</p>}
            {retainer.autoTasks && retainer.tasks.length > 0 && (
              <ul className="space-y-1">
                {retainer.tasks.map((task, index) => <li key={index} className="flex items-center gap-2 text-slate-600"><CalendarClock className="h-3 w-3 text-slate-400" />{task.title}<span className="text-slate-400">· día +{task.dueOffsetDays}</span></li>)}
              </ul>
            )}
          </div>
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Periodos generados</p>
            {retainer.periods.length === 0 ? <p className="text-slate-400">Todavía no se ha generado ningún periodo.</p> : (
              <table className="w-full">
                <tbody className="divide-y divide-slate-100">
                  {retainer.periods.map((period) => (
                    <tr key={period.id}>
                      <td className="py-1.5 text-slate-600">{formatDay(period.periodStart)} – {formatDay(period.periodEnd)}</td>
                      <td className="py-1.5">{period.invoice ? <Link to="/billing" className={`font-semibold hover:underline ${INVOICE_STATUS[period.invoice.status] ?? ''}`}>{period.invoice.number}</Link> : <span className="text-slate-400">sin factura</span>}</td>
                      <td className="py-1.5 text-right text-slate-600">{period.invoice ? formatMoney(period.invoice.amount, period.invoice.currency) : ''}</td>
                      <td className="py-1.5 text-right text-[10px] text-slate-400">{period.tasksCreated > 0 ? `${period.tasksCreated} tareas` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

const EMPTY_TASK: RetainerTask = { title: '', description: null, priority: 'media', dueOffsetDays: 0, assignedUserId: null };

function RetainerForm({ data, retainer, onClose }: { data: RetainersData; retainer: Retainer | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const locked = retainer !== null && retainer.periodsGenerated > 0;
  const [form, setForm] = useState({
    name: retainer?.name ?? '',
    client_name: retainer?.clientName ?? '',
    crm_company_id: retainer?.company ? String(retainer.company.id) : '',
    project_id: retainer?.project ? String(retainer.project.id) : '',
    amount: retainer ? String(retainer.amount) : '',
    currency: retainer?.currency ?? 'USD',
    frequency: retainer?.frequency ?? 'monthly',
    billing_day: String(retainer?.billingDay ?? 1),
    start_date: retainer?.startDate ?? data.today,
    end_date: retainer?.endDate ?? '',
    due_days: String(retainer?.dueDays ?? 15),
    auto_invoice: retainer?.autoInvoice ?? true,
    auto_tasks: retainer?.autoTasks ?? false,
    scope: retainer?.scope ?? '',
  });
  const [tasks, setTasks] = useState<RetainerTask[]>(retainer?.tasks.length ? retainer.tasks : [{ ...EMPTY_TASK }]);
  const set = (key: keyof typeof form) => (value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));

  // Aviso: con inicio en el pasado se emitirán ya las facturas de los periodos vencidos.
  const backlog = useMemo(() => {
    if (locked || !form.start_date || form.start_date >= data.today) return 0;
    const months = form.frequency === 'monthly' ? 1 : form.frequency === 'quarterly' ? 3 : 12;
    const start = new Date(`${form.start_date}T00:00:00`);
    const today = new Date(`${data.today}T00:00:00`);
    const diff = (today.getFullYear() - start.getFullYear()) * 12 + today.getMonth() - start.getMonth();
    return Math.min(12, Math.floor(diff / months) + 1);
  }, [form.start_date, form.frequency, locked, data.today]);

  const save = useMutation({
    mutationFn: () => apiPost<{ message: string }>('retainers.php', {
      action: 'save',
      retainer_id: retainer?.id,
      ...form,
      auto_invoice: form.auto_invoice ? '1' : '0',
      auto_tasks: form.auto_tasks ? '1' : '0',
      tasks: JSON.stringify(form.auto_tasks ? tasks.filter((task) => task.title.trim() !== '') : []),
    }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['retainers'] }); toast(result.message); onClose(); },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar el contrato.'), 'error'),
  });

  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };

  return (
    <ModalShell title={retainer ? 'Editar contrato' : 'Nuevo contrato recurrente'} subtitle="Cada periodo genera su factura en Facturación y, opcionalmente, tareas en el proyecto." onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FieldLabel>Nombre del contrato</FieldLabel>
            <Input value={form.name} onChange={(event) => set('name')(event.target.value)} required autoFocus maxLength={150} placeholder="Ej: Gestión de redes sociales" />
          </div>
          <div>
            <FieldLabel>Cliente (aparece en la factura)</FieldLabel>
            <Input value={form.client_name} onChange={(event) => set('client_name')(event.target.value)} maxLength={150} placeholder="Nombre o razón social" />
          </div>
          <div>
            <FieldLabel>Empresa del CRM (opcional)</FieldLabel>
            <Select value={form.crm_company_id} onChange={(event) => set('crm_company_id')(event.target.value)}>
              <option value="">Sin vincular</option>
              {data.companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel>Importe por periodo</FieldLabel>
            <div className="flex gap-1.5">
              <Input value={form.amount} onChange={(event) => set('amount')(event.target.value)} required inputMode="decimal" placeholder="0.00" />
              <Select value={form.currency} onChange={(event) => set('currency')(event.target.value)} aria-label="Moneda" className="w-24">
                {data.currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
              </Select>
            </div>
          </div>
          <div>
            <FieldLabel>Proyecto (opcional)</FieldLabel>
            <Select value={form.project_id} onChange={(event) => set('project_id')(event.target.value)}>
              <option value="">Factura general (sin proyecto)</option>
              {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel>Frecuencia</FieldLabel>
            <Select value={form.frequency} disabled={locked} onChange={(event) => set('frequency')(event.target.value)}>
              {Object.entries(data.frequencies).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel>Día de cobro (1-28)</FieldLabel>
            <Input type="number" min={1} max={28} value={form.billing_day} disabled={locked} onChange={(event) => set('billing_day')(event.target.value)} required />
          </div>
          <div>
            <FieldLabel>Inicio</FieldLabel>
            <Input type="date" value={form.start_date} disabled={locked} onChange={(event) => set('start_date')(event.target.value)} required />
          </div>
          <div>
            <FieldLabel>Fin (opcional)</FieldLabel>
            <Input type="date" value={form.end_date} onChange={(event) => set('end_date')(event.target.value)} />
          </div>
          <div>
            <FieldLabel>Días para pagar</FieldLabel>
            <Input type="number" min={0} max={365} value={form.due_days} onChange={(event) => set('due_days')(event.target.value)} />
          </div>
        </div>
        {locked && <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">Ya hay periodos generados: la frecuencia, el día de cobro y el inicio no se pueden cambiar. Si las condiciones cambian, finaliza este contrato y crea uno nuevo.</p>}
        {backlog > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">El inicio está en el pasado: al guardar se generarán hasta {backlog} periodo(s) ya vencidos con sus facturas.</p>}

        <div>
          <FieldLabel>Alcance incluido (opcional)</FieldLabel>
          <textarea value={form.scope} onChange={(event) => set('scope')(event.target.value)} rows={2} maxLength={5000} placeholder="Ej: 12 publicaciones al mes, 1 reporte mensual, 4 h de soporte…" className={textareaClass} />
        </div>

        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={form.auto_invoice} onChange={(event) => set('auto_invoice')(event.target.checked)} />Emitir la factura de cada periodo automáticamente</label>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={form.auto_tasks} onChange={(event) => set('auto_tasks')(event.target.checked)} />Crear las tareas tipo en el proyecto al empezar cada periodo</label>
          {form.auto_tasks && (
            <div className="space-y-2 pt-1">
              {tasks.map((task, index) => (
                <div key={index} className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_6rem_6.5rem_9rem_auto]">
                  <Input value={task.title} onChange={(event) => setTasks((list) => list.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} placeholder="Tarea (ej: Calendario de contenidos)" maxLength={150} />
                  <Input type="number" min={0} max={365} value={task.dueOffsetDays} onChange={(event) => setTasks((list) => list.map((item, i) => i === index ? { ...item, dueOffsetDays: Number(event.target.value) } : item))} title="Días desde el inicio del periodo hasta el vencimiento" aria-label="Vence a los días" />
                  <Select value={task.priority} onChange={(event) => setTasks((list) => list.map((item, i) => i === index ? { ...item, priority: event.target.value } : item))} aria-label="Prioridad">
                    {['baja', 'media', 'alta', 'urgente'].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
                  </Select>
                  <Select value={task.assignedUserId ?? ''} onChange={(event) => setTasks((list) => list.map((item, i) => i === index ? { ...item, assignedUserId: event.target.value ? Number(event.target.value) : null } : item))} aria-label="Responsable">
                    <option value="">Sin responsable</option>
                    {data.users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
                  </Select>
                  <button type="button" onClick={() => setTasks((list) => list.filter((_, i) => i !== index))} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Quitar tarea"><X className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              <p className="text-[10px] text-slate-400">El número indica a cuántos días del inicio del periodo vence la tarea.</p>
              {tasks.length < 30 && <button type="button" onClick={() => setTasks((list) => [...list, { ...EMPTY_TASK }])} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"><Plus className="h-3.5 w-3.5" />Añadir tarea</button>}
            </div>
          )}
        </div>

        <ModalActions onCancel={onClose}>
          <button type="submit" disabled={save.isPending} className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-60">{save.isPending ? 'Guardando…' : 'Guardar contrato'}</button>
        </ModalActions>
      </form>
    </ModalShell>
  );
}
