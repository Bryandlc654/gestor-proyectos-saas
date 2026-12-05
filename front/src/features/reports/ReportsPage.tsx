import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Chart from 'chart.js/auto';
import type { ChartConfiguration } from 'chart.js';
import { BarChart3, BookmarkPlus, CalendarPlus, Download, FileText, Mail, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { CleanButton, CleanCard as Card, CleanInput as Input, IconButton, Pill, Segmented, cleanButtonClass, type PillTone } from '../../components/clean';
import { ExportButton } from '../../components/ExportButton';
import { useConfirm, useToast, LoadingButton } from '../../components/feedback';
import { apiGet, apiPost } from '../../lib/api';
import { formatDate, formatTotals } from '../../lib/format';
import type { ReportsData } from '../../types';

const FREQUENCY_OPTIONS = [
  { value: 'daily', label: 'Diaria (08:00)' },
  { value: 'weekly', label: 'Semanal (lunes 08:00)' },
  { value: 'monthly', label: 'Mensual (día 1, 08:00)' },
];

const SCHEDULE_TONE: Record<string, PillTone> = { active: 'emerald', paused: 'slate' };

const DEADLINE_TONE: Record<string, PillTone> = { Vencido: 'rose', Próximo: 'amber' };

function isoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function defaultRange() {
  const today = new Date();
  return { from: `${isoDate(today).slice(0, 8)}01`, to: isoDate(today) };
}

function deadlineRange() {
  const today = new Date();
  const next = new Date(today);
  next.setDate(next.getDate() + 30);
  return { from: isoDate(today), to: isoDate(next) };
}

function ChartCanvas({ id, config }: { id: string; config: ChartConfiguration }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const chart = new Chart(canvasRef.current, config);
    return () => chart.destroy();
  }, [config]);

  return <canvas id={id} ref={canvasRef} />;
}

export function ReportsPage() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const initial = defaultRange();
  const [section, setSection] = useState<'report' | 'schedules'>('report');
  const [report, setReport] = useState('projects');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [projectId, setProjectId] = useState('');
  const [activeViewId, setActiveViewId] = useState<number | null>(null);
  const [viewName, setViewName] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', report, from, to, projectId, section],
    queryFn: () => apiGet<ReportsData>('reports.php', { report, from, to, project_id: projectId, section }),
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['reports'] });

  const saveView = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ success: boolean }>('reports.php', { action: 'save_view', ...body }),
    onSuccess: () => { setViewName(''); refresh(); toast('Vista guardada.'); },
  });

  const deleteView = useMutation({
    mutationFn: (viewId: number) => apiPost<{ success: boolean }>('reports.php', { action: 'delete_view', view_id: viewId }),
    onSuccess: () => { refresh(); toast('Vista eliminada.'); },
  });

  const saveSchedule = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ success: boolean }>('reports.php', { action: 'save_schedule', ...body }),
    onSuccess: () => { refresh(); toast('Exportación programada.'); },
  });

  const toggleSchedule = useMutation({
    mutationFn: (scheduleId: number) => apiPost<{ success: boolean }>('reports.php', { action: 'toggle_schedule', schedule_id: scheduleId }),
    onSuccess: () => { refresh(); toast('Programación actualizada.'); },
  });

  const deleteSchedule = useMutation({
    mutationFn: (scheduleId: number) => apiPost<{ success: boolean }>('reports.php', { action: 'delete_schedule', schedule_id: scheduleId }),
    onSuccess: () => { refresh(); toast('Programación eliminada.'); },
  });

  if (isLoading) return <div className="space-y-4">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-20" />)}</div>;
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el reporte.'} />;

  const dataset = data.dataset;
  const summary = dataset.summary;
  const money = (key: string) => formatTotals((summary[key] as Record<string, number> | undefined) ?? {});
  const count = (key: string) => Number(summary[key] ?? 0);
  const marginNegative = Object.values((summary.margin as Record<string, number> | undefined) ?? {}).reduce((acc, value) => acc + value, 0) < 0;

  const switchReport = (next: string) => {
    const range = next === 'deadlines' ? deadlineRange() : defaultRange();
    setReport(next);
    setActiveViewId(null);
    setFrom(range.from);
    setTo(range.to);
  };

  const applyView = (view: ReportsData['savedViews'][number]) => {
    setReport(view.reportType);
    setFrom(view.filters.from || initial.from);
    setTo(view.filters.to || initial.to);
    setProjectId(view.filters.project_id > 0 ? String(view.filters.project_id) : '');
    setActiveViewId(view.id);
  };

  const chart = dataset.chart;
  const chartConfig: ChartConfiguration | null = chart.labels.length === 0 || chart.series.length === 0
    ? null
    : chart.type === 'doughnut'
      ? {
        type: 'doughnut',
        data: {
          labels: chart.labels,
          datasets: [{ data: chart.series[0]?.data ?? [], backgroundColor: chart.series[0]?.colors ?? ['#0E66FF', '#22c55e', '#f59e0b'], borderWidth: 0 }],
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'bottom' } } },
      }
      : {
        type: 'bar',
        data: {
          labels: chart.labels,
          datasets: chart.series.map((serie) => ({ label: serie.label, data: serie.data, backgroundColor: serie.color ?? '#0E66FF', borderRadius: 4 })),
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: chart.series.length > 1, position: 'bottom' } },
          scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } },
        },
      };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Reportes</h1>
          <p className="mt-1 text-sm text-slate-500">Proyectos, personas, clientes y vencimientos</p>
        </div>
        <CleanButton
          variant="secondary"
          icon={<Mail className="h-4 w-4" />}
          aria-pressed={section === 'schedules'}
          onClick={() => setSection(section === 'schedules' ? 'report' : 'schedules')}
        >
          <span className="hidden sm:inline">{section === 'schedules' ? 'Volver a reportes' : 'Exportaciones programadas'}</span>
          <span className="sm:hidden">{section === 'schedules' ? 'Volver' : 'Programadas'}</span>
        </CleanButton>
      </div>

      {section === 'schedules' ? (
        <>
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Exportaciones programadas</h2>
              <p className="mt-0.5 text-xs text-slate-500">Envía por correo el reporte actual de forma diaria, semanal o mensual.</p>
            </div>
            <CleanButton variant="ghost" size="sm" onClick={() => setSection('report')}>Volver a reportes</CleanButton>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card className="space-y-3 p-5 lg:col-span-1">
              <h3 className="text-sm font-semibold text-slate-900">Nueva programación</h3>
              <p className="text-xs text-slate-500">
                Reporte: <strong className="font-medium text-slate-700">{data.typeLabels[report] ?? report}</strong><br />
                Periodo: {formatDate(data.filters.from)} – {formatDate(data.filters.to)}
              </p>
              <form key={`schedule-${data.schedules.length}`} className="space-y-3" onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                saveSchedule.mutate({
                  name: String(form.get('name') ?? ''),
                  frequency: String(form.get('frequency') ?? 'weekly'),
                  recipients: String(form.get('recipients') ?? ''),
                  report_type: report,
                  from,
                  to,
                  project_id: projectId,
                });
              }}>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">Nombre</label>
                  <Input name="name" required maxLength={120} placeholder="Ej: Reporte semanal de proyectos" />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">Frecuencia</label>
                  <Select name="frequency" defaultValue="weekly" className="h-9 w-full">
                    {FREQUENCY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">Correos destinatarios</label>
                  <Input name="recipients" required placeholder="uno@agencia.com, otro@agencia.com" />
                  <p className="mt-1 text-xs text-slate-500">Separa varios correos con comas.</p>
                </div>
                {saveSchedule.isError && <ErrorState message={saveSchedule.error instanceof Error ? saveSchedule.error.message : 'No se pudo programar el envío.'} />}
                <CleanButton type="submit" disabled={saveSchedule.isPending} icon={<CalendarPlus className="h-4 w-4" />} className="w-full">
                  Programar envío
                </CleanButton>
              </form>
              <p className="border-t border-slate-100 pt-2 text-xs leading-relaxed text-slate-500">
                El envío se procesa con <code className="font-mono">php database/reports.php</code>. Configúralo en el cron diario del servidor.
              </p>
            </Card>

            <Card className="overflow-hidden lg:col-span-2">
              <div className="border-b border-slate-100 px-5 py-4">
                <h3 className="text-sm font-semibold text-slate-900">Programaciones de la agencia</h3>
              </div>
              {data.schedules.length === 0 ? (
                <div className="px-5 py-12 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Mail className="h-5 w-5" /></span>
                  <p className="mt-3 text-sm font-medium text-slate-900">Aún no hay exportaciones programadas.</p>
                  <p className="mt-1 text-xs text-slate-500">Crea una programación para recibir el reporte por correo.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.schedules.map((schedule) => (
                    <div key={schedule.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-medium text-slate-900">{schedule.name}</p>
                          <Pill tone={SCHEDULE_TONE[schedule.active ? 'active' : 'paused']}>{schedule.active ? 'Activa' : 'Pausada'}</Pill>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">{data.typeLabels[schedule.reportType] ?? schedule.reportType} · {data.frequencyLabels[schedule.frequency] ?? schedule.frequency} · {schedule.recipients}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Próximo envío: {schedule.nextRunAt ? formatDate(schedule.nextRunAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                          {schedule.lastRunAt ? ` · Último: ${formatDate(schedule.lastRunAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <CleanButton variant="secondary" size="sm" disabled={toggleSchedule.isPending} onClick={() => toggleSchedule.mutate(schedule.id)}>
                          {schedule.active ? 'Pausar' : 'Activar'}
                        </CleanButton>
                        <IconButton label="Eliminar programación" tone="danger" disabled={deleteSchedule.isPending} onClick={async () => { if (await confirm({ title: 'Eliminar programación', description: schedule.name, confirmLabel: 'Eliminar', tone: 'danger' })) deleteSchedule.mutate(schedule.id); }}>
                          <Trash2 className="h-4 w-4" />
                        </IconButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-end">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{dataset.title}</h2>
              <p className="mt-0.5 text-xs text-slate-500">Periodo: {formatDate(data.filters.from)} – {formatDate(data.filters.to)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ExportButton url={data.exportUrl} format="csv" className={cleanButtonClass('secondary', 'sm')}><Download className="h-3.5 w-3.5" /> CSV</ExportButton>
              <ExportButton url={data.exportPdfUrl} format="pdf" className={cleanButtonClass('secondary', 'sm')}><FileText className="h-3.5 w-3.5" /> PDF</ExportButton>
            </div>
          </div>

          <Card className="p-4">
            <form className="flex flex-col gap-3 lg:flex-row lg:items-end" onSubmit={(event) => event.preventDefault()}>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Desde</label>
                <Input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setActiveViewId(null); }} className="w-full" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Hasta</label>
                <Input type="date" value={to} onChange={(event) => { setTo(event.target.value); setActiveViewId(null); }} className="w-full" />
              </div>
              <div className="min-w-[180px]">
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Proyecto</label>
                <Select value={projectId} onChange={(event) => { setProjectId(event.target.value); setActiveViewId(null); }} className="h-9 w-full rounded-full border-slate-200 bg-white">
                  <option value="">Todos los proyectos</option>
                  {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </Select>
              </div>
              <div className="flex items-center gap-2 lg:ml-auto">
                <CleanButton type="submit" size="sm">Aplicar</CleanButton>
                <CleanButton type="button" variant="ghost" size="sm" onClick={() => { const range = report === 'deadlines' ? deadlineRange() : defaultRange(); setFrom(range.from); setTo(range.to); setProjectId(''); setActiveViewId(null); }}>Limpiar</CleanButton>
              </div>
            </form>
          </Card>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {report === 'projects' && (
              <>
                <Kpi label="Facturado" value={money('invoiced')} detail={`${count('projects')} proyectos · ${count('tasks')} tareas`} />
                <Kpi label="Cobrado" value={money('collected')} />
                <Kpi label="Por cobrar" value={money('pending')} />
                <Kpi label="Margen (cobrado − proveedores)" value={money('margin')} tone={marginNegative ? 'rose' : 'emerald'} />
              </>
            )}
            {report === 'people' && (
              <>
                <Kpi label="Personas" value={String(count('people'))} />
                <Kpi label="Tareas" value={String(count('tasks'))} />
                <Kpi label="Completadas" value={String(count('done'))} tone="emerald" />
                <Kpi label="Vencidas" value={String(count('overdue'))} tone="rose" />
              </>
            )}
            {report === 'clients' && (
              <>
                <Kpi label="Clientes" value={String(count('clients'))} detail={`${count('invoices')} facturas`} />
                <Kpi label="Facturado" value={money('invoiced')} />
                <Kpi label="Cobrado" value={money('collected')} tone="emerald" />
                <Kpi label="Pendiente" value={money('pending')} tone="amber" />
              </>
            )}
            {report === 'deadlines' && (
              <>
                <Kpi label="Vencidos" value={String(count('overdue'))} tone="rose" />
                <Kpi label="Próximos" value={String(count('upcoming'))} />
                <Kpi label="Tareas" value={String(count('tasks'))} />
                <Kpi label="Cobros" value={String(count('invoices'))} />
              </>
            )}
          </div>

          <div className="max-w-full overflow-x-auto">
            <Segmented
              label="Tipo de reporte"
              value={report}
              onChange={(key) => switchReport(key)}
              options={data.types.map((type) => ({ key: type.key, label: type.label }))}
              className="w-max"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {data.savedViews.map((view) => (
              <div key={view.id} className={`inline-flex items-center gap-1 rounded-full border py-1 pl-3 pr-1 ${view.id === activeViewId ? 'border-brand-200 bg-brand-50' : 'border-slate-200 bg-white'}`}>
                <button type="button" onClick={() => applyView(view)} className={`text-xs font-medium ${view.id === activeViewId ? 'text-brand-700' : 'text-slate-600 hover:text-slate-900'}`}>{view.name}</button>
                <button type="button" disabled={deleteView.isPending} onClick={async () => { if (await confirm({ title: 'Eliminar vista guardada', description: view.name, confirmLabel: 'Eliminar', tone: 'danger' })) deleteView.mutate(view.id); }} className="rounded-full p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50" aria-label={`Eliminar vista ${view.name}`} title="Eliminar vista"><X className="h-3 w-3" /></button>
              </div>
            ))}
            <form className="inline-flex items-center gap-1.5" onSubmit={(event) => {
              event.preventDefault();
              saveView.mutate({ name: viewName, report_type: report, from, to, project_id: projectId });
            }}>
              <Input value={viewName} onChange={(event) => setViewName(event.target.value)} required maxLength={120} placeholder="Nombre de la vista" className="h-8 w-36 text-xs" />
              <LoadingButton type="submit" pending={saveView.isPending} className={cleanButtonClass('secondary', 'sm')}><BookmarkPlus className="h-3.5 w-3.5" /> Guardar vista</LoadingButton>
            </form>
          </div>

          {chartConfig && (
            <Card className="p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">{data.typeLabels[report] ?? report} · visual</h3>
              <div className="relative h-64"><ChartCanvas id="reportChart" config={chartConfig} /></div>
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">{dataset.title}</h3>
              <span className="text-xs tabular-nums text-slate-500">{dataset.rows.length} fila{dataset.rows.length === 1 ? '' : 's'}</span>
            </div>
            {dataset.rows.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500"><BarChart3 className="h-5 w-5" /></span>
                <h3 className="mt-3 text-sm font-semibold text-slate-900">Sin datos en este periodo</h3>
                <p className="mt-1 text-xs text-slate-500">Ajusta las fechas o selecciona otro proyecto.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="border-b border-slate-100 text-xs font-medium text-slate-500">
                    <tr>{dataset.headers.map((header) => <th key={header} className="whitespace-nowrap px-4 py-3">{header}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dataset.rows.map((row, rowIndex) => (
                      <tr key={rowIndex} className="transition hover:bg-slate-50/60">
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex} className={`whitespace-nowrap px-4 py-3.5 tabular-nums ${cellIndex === 0 ? 'font-medium text-slate-900' : ''}`}>
                            {report === 'deadlines' && cellIndex === 6 ? (
                              <Pill tone={DEADLINE_TONE[String(cell)] ?? 'slate'}>{cell === null || cell === '' ? '—' : String(cell)}</Pill>
                            ) : (
                              cell === null || cell === '' ? '—' : String(cell)
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {(saveView.isError || deleteView.isError || saveSchedule.isError || toggleSchedule.isError || deleteSchedule.isError) && (
        <ErrorState message={(() => {
          const mutationError = saveView.error ?? deleteView.error ?? saveSchedule.error ?? toggleSchedule.error ?? deleteSchedule.error;
          return mutationError instanceof Error ? mutationError.message : 'No se pudo completar la operación.';
        })()} />
      )}
    </div>
  );
}

function Kpi({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: 'slate' | 'emerald' | 'rose' | 'amber' }) {
  const toneClass = tone === 'emerald' ? 'text-emerald-600' : tone === 'rose' ? 'text-rose-600' : tone === 'amber' ? 'text-amber-600' : 'text-slate-900';
  return (
    <Card className="p-4">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <p className={`mt-1 text-xl font-semibold tabular-nums tracking-tight ${toneClass}`}>{value}</p>
      {detail && <p className="mt-0.5 text-xs text-slate-500">{detail}</p>}
    </Card>
  );
}
