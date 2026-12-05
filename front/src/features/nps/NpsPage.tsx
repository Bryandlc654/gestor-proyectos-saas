import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Frown, Meh, Send, Settings2, Smile, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useConfirm, useToast } from '../../components/feedback';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { CheckRow, CleanButton, CleanCard as Card, CleanInput as Input, IconButton, Pill, Segmented, type PillTone } from '../../components/clean';
import { useBootstrap } from '../auth/BootstrapProvider';
import { apiGet, apiPost } from '../../lib/api';
import type { NpsData, NpsSurvey } from '../../types';
import { errorMessage, FieldLabel, formatDateTime, ModalActions, ModalShell } from '../projects/project/shared';

const CATEGORY: Record<string, { label: string; className: string; bar: string; tone: PillTone }> = {
  promoter: { label: 'Promotor', className: 'bg-emerald-50 text-emerald-700', bar: 'bg-emerald-500', tone: 'emerald' },
  passive: { label: 'Pasivo', className: 'bg-amber-50 text-amber-700', bar: 'bg-amber-400', tone: 'amber' },
  detractor: { label: 'Detractor', className: 'bg-rose-50 text-rose-700', bar: 'bg-rose-500', tone: 'rose' },
};

const FILTERS = [
  { value: 'answered', label: 'Respondidas' },
  { value: 'detractor', label: 'Detractores' },
  { value: 'pending', label: 'Sin responder' },
  { value: 'all', label: 'Todas' },
];

function npsTone(nps: number | null): string {
  if (nps === null) return 'text-slate-300';
  if (nps >= 50) return 'text-emerald-600';
  if (nps >= 0) return 'text-amber-500';
  return 'text-rose-600';
}

function monthLabel(month: string): string {
  const date = new Date(`${month}-01T00:00:00`);
  return date.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '');
}

export function NpsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const bootstrap = useBootstrap();
  const [filter, setFilter] = useState('answered');
  const [modal, setModal] = useState<'send' | 'settings' | null>(null);
  const query = useQuery({ queryKey: ['nps'], queryFn: () => apiGet<NpsData>('nps.php') });

  const remove = useMutation({
    mutationFn: (id: number) => apiPost<{ message: string }>('nps.php', { action: 'delete', survey_id: id }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['nps'] }); toast(result.message); },
    onError: (error) => toast(errorMessage(error, 'No se pudo eliminar.'), 'error'),
  });

  const surveys = useMemo(() => (query.data?.surveys ?? []).filter((survey) => {
    if (filter === 'answered') return survey.score !== null;
    if (filter === 'detractor') return survey.category === 'detractor';
    if (filter === 'pending') return survey.score === null;
    return true;
  }), [query.data, filter]);

  if (query.isLoading) return <Skeleton className="h-96" />;
  if (query.error || !query.data) return <ErrorState message={errorMessage(query.error, 'No se pudieron cargar las encuestas.')} />;
  const data = query.data;
  const { summary } = data;
  const responseRate = data.sent > 0 ? Math.round((data.answered / data.sent) * 100) : null;
  const maxResponses = Math.max(1, ...data.trend.map((month) => month.responses));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Satisfacción de clientes (NPS)</h1>
          <p className="mt-1 text-sm text-slate-500">{data.settings.autoOnComplete ? 'Se envía una encuesta a los clientes cuando un proyecto pasa a "Completado".' : 'El envío automático al completar proyectos está desactivado.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {bootstrap.user.role === 'admin' && <CleanButton variant="secondary" icon={<Settings2 className="h-4 w-4" />} onClick={() => setModal('settings')}>Ajustes</CleanButton>}
          <CleanButton icon={<Send className="h-4 w-4" />} onClick={() => setModal('send')}>Enviar encuesta</CleanButton>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">NPS · últimos 12 meses</p>
          <p className={`mt-1 text-xl font-semibold tabular-nums tracking-tight ${npsTone(summary.nps)}`}>{summary.nps === null ? '—' : summary.nps > 0 ? `+${summary.nps}` : summary.nps}</p>
          <p className="mt-0.5 text-xs text-slate-500">De −100 a +100 · {summary.responses} respuestas</p>
        </Card>
        <Card className="p-4 xl:col-span-2">
          <p className="text-xs font-medium text-slate-500">Distribución</p>
          {summary.responses === 0 ? <p className="py-3 text-xs text-slate-500">Aún no hay respuestas.</p> : (
            <>
              <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-slate-100">
                {(['promoter', 'passive', 'detractor'] as const).map((key) => {
                  const count = key === 'promoter' ? summary.promoters : key === 'passive' ? summary.passives : summary.detractors;
                  return count > 0 ? <div key={key} className={CATEGORY[key].bar} style={{ width: `${(count / summary.responses) * 100}%` }} title={`${CATEGORY[key].label}: ${count}`} /> : null;
                })}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1"><Smile className="h-3.5 w-3.5 text-emerald-500" />Promotores (9-10): <b className="tabular-nums">{summary.promoters}</b></span>
                <span className="inline-flex items-center gap-1"><Meh className="h-3.5 w-3.5 text-amber-500" />Pasivos (7-8): <b className="tabular-nums">{summary.passives}</b></span>
                <span className="inline-flex items-center gap-1"><Frown className="h-3.5 w-3.5 text-rose-500" />Detractores (0-6): <b className="tabular-nums">{summary.detractors}</b></span>
              </div>
            </>
          )}
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Tasa de respuesta</p>
          <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-slate-900">{responseRate === null ? '—' : `${responseRate}%`}</p>
          <p className="mt-0.5 text-xs text-slate-500">{data.answered} de {data.sent} encuestas enviadas</p>
        </Card>
      </div>

      <Card className="p-4">
        <p className="text-xs font-medium text-slate-500">Evolución mensual</p>
        <div className="mt-3 flex h-36 items-end gap-1.5" role="img" aria-label="NPS por mes">
          {data.trend.map((month) => (
            <div key={month.month} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${month.month}: ${month.nps ?? 'sin datos'} (${month.responses} respuestas)`}>
              <span className={`text-xs font-medium tabular-nums ${npsTone(month.nps)}`}>{month.nps ?? ''}</span>
              <div className="flex w-full max-w-8 flex-1 items-end rounded-md bg-slate-50">
                <div className={`w-full rounded-md ${month.nps === null ? '' : month.nps >= 50 ? 'bg-emerald-400' : month.nps >= 0 ? 'bg-amber-300' : 'bg-rose-400'}`} style={{ height: `${(month.responses / maxResponses) * 100}%` }} />
              </div>
              <span className="text-xs capitalize text-slate-500">{monthLabel(month.month)}</span>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">La altura indica cuántas respuestas hubo; el número y el color, el NPS del mes.</p>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Encuestas</h2>
          <div className="max-w-full overflow-x-auto">
            <Segmented label="Filtrar encuestas" value={filter} onChange={setFilter} options={FILTERS.map((item) => ({ key: item.value, label: item.label }))} className="w-max" />
          </div>
        </div>
        {surveys.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Smile className="h-5 w-5" /></span>
            <p className="mt-3 text-sm font-medium text-slate-900">No hay encuestas con este filtro.</p>
            <p className="mt-1 text-xs text-slate-500">Prueba con otro estado o envía una nueva encuesta.</p>
            {filter !== 'all' && <CleanButton variant="secondary" size="sm" className="mt-4" onClick={() => setFilter('all')}>Ver todas</CleanButton>}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {surveys.map((survey) => <SurveyRow key={survey.id} survey={survey} onDelete={async () => {
              if (await confirm({ title: 'Eliminar encuesta', description: 'Se eliminará la encuesta y su respuesta. No se puede deshacer.', confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(survey.id);
            }} />)}
          </ul>
        )}
      </Card>

      {modal === 'send' && <SendModal projects={data.projects} onClose={() => setModal(null)} />}
      {modal === 'settings' && <SettingsModal settings={data.settings} onClose={() => setModal(null)} />}
    </div>
  );
}

function SurveyRow({ survey, onDelete }: { survey: NpsSurvey; onDelete: () => void }) {
  const category = survey.category ? CATEGORY[survey.category] : null;
  return (
    <li className="flex items-start gap-3 px-5 py-3.5">
      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${category ? category.className : 'bg-slate-100 text-slate-400'}`}>{survey.score ?? '–'}</div>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="min-w-0 truncate text-sm font-medium text-slate-900">{survey.recipientName || survey.recipientEmail}{survey.project ? <span className="font-normal text-slate-500"> · {survey.project.name}</span> : null}</p>
          {category && <Pill tone={category.tone}>{category.label}</Pill>}
        </div>
        {survey.comment && <p className="mt-0.5 whitespace-pre-line text-sm text-slate-600">“{survey.comment}”</p>}
        <p className="mt-0.5 text-xs text-slate-500">
          {survey.respondedAt ? `Respondió ${formatDateTime(survey.respondedAt)}` : survey.expired ? 'Caducada sin respuesta' : survey.sentAt ? `Enviada ${formatDateTime(survey.sentAt)} · pendiente` : 'Correo no enviado (revisa la configuración SMTP)'}
          {survey.trigger === 'project_completed' ? ' · automática' : ''}
        </p>
      </div>
      <IconButton label="Eliminar encuesta" tone="danger" onClick={onDelete} className="shrink-0">
        <Trash2 className="h-4 w-4" />
      </IconButton>
    </li>
  );
}

function SendModal({ projects, onClose }: { projects: NpsData['projects']; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [emails, setEmails] = useState('');
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState(0);
  const send = useMutation({
    mutationFn: () => apiPost<{ message: string }>('nps.php', { action: 'send', emails, name, project_id: projectId }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['nps'] }); toast(result.message); onClose(); },
    onError: (error) => toast(errorMessage(error, 'No se pudo enviar.'), 'error'),
  });
  const single = emails.split(/[\s,;]+/).filter(Boolean).length <= 1;
  const submit = (event: FormEvent) => { event.preventDefault(); send.mutate(); };

  return (
    <ModalShell title="Enviar encuesta NPS" subtitle="Cada persona recibe un enlace personal que caduca en 30 días." onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-6">
        <div>
          <FieldLabel>Correos (separados por coma o salto de línea, máx. 50)</FieldLabel>
          <textarea required rows={3} value={emails} onChange={(e) => setEmails(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" placeholder="cliente@empresa.com" />
        </div>
        {single && <div><FieldLabel>Nombre (opcional)</FieldLabel><Input maxLength={150} value={name} onChange={(e) => setName(e.target.value)} /></div>}
        <div>
          <FieldLabel>Proyecto (opcional)</FieldLabel>
          <Select value={projectId} onChange={(e) => setProjectId(Number(e.target.value))} className="h-9 w-full">
            <option value={0}>Experiencia general con la agencia</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </Select>
        </div>
        <p className="text-xs text-slate-500">No se reenvía a un correo que ya recibió encuesta del mismo proyecto en los últimos 90 días.</p>
        <ModalActions onCancel={onClose}>
          <CleanButton type="submit" disabled={send.isPending} icon={<Send className="h-4 w-4" />}>{send.isPending ? 'Enviando…' : 'Enviar'}</CleanButton>
        </ModalActions>
      </form>
    </ModalShell>
  );
}

function SettingsModal({ settings, onClose }: { settings: NpsData['settings']; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [auto, setAuto] = useState(settings.autoOnComplete);
  const [question, setQuestion] = useState(settings.question);
  const save = useMutation({
    mutationFn: () => apiPost<{ message: string }>('nps.php', { action: 'settings', auto_on_complete: auto ? 1 : 0, question }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['nps'] }); toast(result.message); onClose(); },
    onError: (error) => toast(errorMessage(error, 'No se pudieron guardar los ajustes.'), 'error'),
  });
  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };

  return (
    <ModalShell title="Ajustes de NPS" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-6">
        <CheckRow
          checked={auto}
          onChange={() => setAuto((current) => !current)}
          title={<>Enviar automáticamente a los clientes del proyecto cuando pase a <b className="font-semibold">Completado</b></>}
        />
        <div><FieldLabel>Pregunta</FieldLabel><Input maxLength={255} value={question} onChange={(e) => setQuestion(e.target.value)} /></div>
        <ModalActions onCancel={onClose}>
          <CleanButton type="submit" disabled={save.isPending}>{save.isPending ? 'Guardando…' : 'Guardar'}</CleanButton>
        </ModalActions>
      </form>
    </ModalShell>
  );
}
