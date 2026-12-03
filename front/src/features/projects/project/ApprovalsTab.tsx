import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Ban, ChevronDown, Download, ExternalLink, Eye, FileText, History, Link2, MessageSquare, Plus, RotateCcw, Trash2, UploadCloud, XCircle } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { useConfirm, useToast } from '../../../components/feedback';
import { ErrorState, Skeleton } from '../../../components/ui';
import { CleanCard as Card, CleanInput as Input } from '../../../components/clean';
import { apiGet, apiPost, apiUploadRoot } from '../../../lib/api';
import type { ApprovalRequest, ApprovalsData } from '../../../types';
import { errorMessage, FieldLabel, formatBytes, formatDateTime, ModalActions, ModalShell, useProject } from './shared';
import { CleanButton, cleanButtonClass, Segmented } from '../../../components/clean';

const MAX_SIZE = 50 * 1024 * 1024;

export const APPROVAL_STATUS: Record<ApprovalRequest['status'], { label: string; className: string }> = {
  pending: { label: 'Pendiente de aprobación', className: 'bg-amber-50 text-amber-700' },
  approved: { label: 'Aprobado', className: 'bg-emerald-50 text-emerald-700' },
  changes_requested: { label: 'Cambios solicitados', className: 'bg-rose-50 text-rose-700' },
  cancelled: { label: 'Cancelado', className: 'bg-slate-100 text-slate-500' },
};

const EVENT_LABEL: Record<string, string> = {
  submitted: 'envió la versión',
  approved: 'aprobó la versión',
  changes_requested: 'pidió cambios en la versión',
  comment: 'comentó en la versión',
  cancelled: 'canceló la solicitud',
};

const textareaClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15';

export function approvalsQueryKey(projectId: number) {
  return ['project-approvals', String(projectId)];
}

export function ApprovalsTab() {
  const { projectId, preview } = useProject();
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const query = useQuery({ queryKey: approvalsQueryKey(projectId), queryFn: () => apiGet<ApprovalsData>('approvals.php', { project_id: projectId }) });

  if (query.isLoading) return <Skeleton className="h-64" />;
  if (query.error || !query.data) return <ErrorState message={errorMessage(query.error, 'No se pudieron cargar las aprobaciones.')} />;

  const data = query.data;
  const canPublish = data.canPublish && !preview;
  const requests = data.requests.filter((request) => filter === 'all' || request.status === 'pending' || request.status === 'changes_requested');

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Aprobaciones del cliente</h2>
          <p className="text-xs text-slate-500">{data.isClient || preview ? 'Revisa cada entregable y apruébalo o indica qué cambios necesitas.' : 'Envía entregables al cliente y guarda constancia de su aprobación, versión por versión.'}</p>
        </div>
        <div className="flex items-center gap-2">
          <Segmented label="Filtrar aprobaciones" value={filter} onChange={setFilter} options={[{ key: 'open', label: 'En curso' }, { key: 'all', label: `Todas (${data.requests.length})` }]} />
          {canPublish && (
            <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><Plus className="h-4 w-4" />Solicitar aprobación</button>
          )}
        </div>
      </div>

      {requests.length === 0 ? (
        <Card className="p-10 text-center">
          <BadgeCheck className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">{filter === 'open' ? 'No hay entregables pendientes' : 'Todavía no hay solicitudes de aprobación'}</p>
          <p className="mt-1 text-xs text-slate-500">{canPublish ? 'Sube un diseño, documento o enlace y el cliente recibirá un aviso para aprobarlo.' : 'Cuando el equipo comparta un entregable lo verás aquí.'}</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((request) => <ApprovalCard key={request.id} request={request} data={data} />)}
        </div>
      )}

      {creating && <ApprovalFormModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function ApprovalCard({ request, data }: { request: ApprovalRequest; data: ApprovalsData }) {
  const { projectId, preview } = useProject();
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(request.status === 'pending' || request.status === 'changes_requested');
  const [deciding, setDeciding] = useState<'approved' | 'changes_requested' | null>(null);
  const [newVersion, setNewVersion] = useState(false);
  const [comment, setComment] = useState('');
  const status = APPROVAL_STATUS[request.status];
  const current = request.versions.find((version) => version.version === request.currentVersion) ?? request.versions[0];
  const canPublish = data.canPublish && !preview;
  const canDecide = (data.canDecide || data.canDecideOnBehalf) && !preview && request.status === 'pending';
  const refresh = () => void queryClient.invalidateQueries({ queryKey: approvalsQueryKey(projectId) });

  const action = useMutation({
    mutationFn: (body: Record<string, string | number>) => apiPost<{ message: string }>('approvals.php', { project_id: projectId, request_id: request.id, ...body }),
    onSuccess: (result) => { refresh(); toast(result.message); setComment(''); },
    onError: (error) => toast(errorMessage(error, 'No se pudo completar la acción.'), 'error'),
  });

  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-start justify-between gap-3 p-4 text-left hover:bg-slate-50/60">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-semibold text-slate-900">{request.title}</p>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.className}`}>{status.label}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">v{request.currentVersion}</span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {[request.createdBy && `Enviado por ${request.createdBy}`, request.dueDate && `Fecha límite ${request.dueDate}`, request.task && `Tarea: ${request.task.title}`, request.decidedAt && request.status === 'approved' && `Aprobado ${formatDateTime(request.decidedAt)}${request.decidedBy ? ` por ${request.decidedBy}` : ''}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <ChevronDown className={`mt-1 h-4 w-4 flex-shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-4 border-t border-slate-100 p-4">
          {request.description && <p className="whitespace-pre-wrap text-xs text-slate-600">{request.description}</p>}

          {current && <VersionBlock version={current} highlight />}

          {canDecide && !deciding && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 p-3">
              <p className="mr-auto text-xs font-medium text-amber-800">{data.canDecide ? `¿Apruebas la versión ${request.currentVersion}?` : 'Registrar la decisión del cliente (por correo, reunión, llamada…)'}</p>
              <CleanButton size="sm" icon={<BadgeCheck className="h-3.5 w-3.5" />} onClick={() => setDeciding('approved')}>Aprobar</CleanButton>
              <CleanButton variant="secondary" size="sm" icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => setDeciding('changes_requested')}>Pedir cambios</CleanButton>
            </div>
          )}

          {deciding && (
            <form
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                action.mutate({ action: 'decide', decision: deciding, version: request.currentVersion, comment }, { onSuccess: () => setDeciding(null) });
              }}
              className="space-y-2 rounded-xl border border-slate-200 p-3"
            >
              <FieldLabel>
                {deciding === 'approved'
                  ? (data.canDecide ? 'Comentario (opcional)' : 'Cómo lo aprobó el cliente (obligatorio)')
                  : 'Qué cambios se necesitan'}
              </FieldLabel>
              <textarea
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                rows={3}
                autoFocus
                required={deciding === 'changes_requested' || !data.canDecide}
                maxLength={5000}
                placeholder={deciding === 'approved' ? (data.canDecide ? 'Todo correcto, adelante.' : 'Ej: aprobado por correo de Ana el 03/12') : 'Describe los ajustes que necesitas…'}
                className={textareaClass}
              />
              {deciding === 'approved' && data.canDecide && <p className="text-xs text-slate-500">Al aprobar quedará registrado con tu nombre, la fecha y la versión {request.currentVersion}.</p>}
              <ModalActions onCancel={() => setDeciding(null)}>
                <button type="submit" disabled={action.isPending} className={cleanButtonClass('primary', 'sm')}>
                  {action.isPending ? 'Enviando…' : deciding === 'approved' ? 'Confirmar aprobación' : 'Enviar cambios'}
                </button>
              </ModalActions>
            </form>
          )}

          <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500"><History className="h-3.5 w-3.5" />Historial</p>
            <ol className="space-y-2 border-l border-slate-200 pl-4">
              {request.events.map((event) => (
                <li key={event.id} className="relative text-xs">
                  <span className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${event.action === 'approved' ? 'bg-emerald-500' : event.action === 'changes_requested' ? 'bg-rose-500' : event.action === 'submitted' ? 'bg-brand-500' : 'bg-slate-300'}`} />
                  <span className="font-semibold text-slate-800">{event.user ?? 'Usuario eliminado'}</span>{' '}
                  <span className="text-slate-600">{EVENT_LABEL[event.action] ?? event.action}{event.action !== 'cancelled' ? ` ${event.version}` : ''}</span>
                  {event.onBehalf && <span className="ml-1 rounded bg-slate-100 px-1 text-xs font-semibold text-slate-500">en nombre del cliente</span>}
                  <span className="ml-1 text-xs text-slate-500">{formatDateTime(event.createdAt)}</span>
                  {event.comment && <p className="mt-0.5 whitespace-pre-wrap rounded-lg bg-slate-50 px-2 py-1 text-slate-600">{event.comment}</p>}
                </li>
              ))}
            </ol>
          </div>

          {request.versions.length > 1 && (
            <details className="text-xs">
              <summary className="cursor-pointer font-semibold text-slate-500">Versiones anteriores ({request.versions.length - 1})</summary>
              <div className="mt-2 space-y-2">{request.versions.filter((version) => version.id !== current?.id).map((version) => <VersionBlock key={version.id} version={version} />)}</div>
            </details>
          )}

          {request.status !== 'cancelled' && !preview && (
            <form
              onSubmit={(event: FormEvent) => { event.preventDefault(); if (comment.trim()) action.mutate({ action: 'comment', comment }); }}
              className={`flex gap-2 ${deciding ? 'hidden' : ''}`}
            >
              <Input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Escribe un comentario…" maxLength={5000} />
              <button type="submit" disabled={action.isPending || comment.trim() === ''} className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><MessageSquare className="h-3.5 w-3.5" />Comentar</button>
            </form>
          )}

          {canPublish && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              {request.status !== 'cancelled' && request.status !== 'approved' && (
                <button type="button" onClick={() => setNewVersion(true)} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><UploadCloud className="h-3.5 w-3.5" />Subir nueva versión</button>
              )}
              {request.status === 'approved' && (
                <button type="button" onClick={() => setNewVersion(true)} className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><RotateCcw className="h-3.5 w-3.5" />Reabrir con nueva versión</button>
              )}
              {request.status !== 'cancelled' && (
                <button type="button" onClick={async () => { if (await confirm({ title: 'Cancelar solicitud', description: 'El cliente ya no podrá aprobarla. El historial se conserva.', confirmLabel: 'Cancelar solicitud' })) action.mutate({ action: 'cancel' }); }} className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><Ban className="h-3.5 w-3.5" />Cancelar</button>
              )}
              {request.status !== 'approved' && (
                <button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar solicitud', description: 'Se borrarán sus versiones, archivos e historial.', confirmLabel: 'Eliminar', tone: 'danger' })) action.mutate({ action: 'delete' }); }} className="ml-auto inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><Trash2 className="h-3.5 w-3.5" />Eliminar</button>
              )}
            </div>
          )}
        </div>
      )}

      {newVersion && <ApprovalFormModal request={request} onClose={() => setNewVersion(false)} />}
    </Card>
  );
}

function VersionBlock({ version, highlight }: { version: ApprovalRequest['versions'][number]; highlight?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${highlight ? 'border-brand-200 bg-brand-50/40' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800">Versión {version.version} <span className="font-normal text-slate-400">· {version.user ?? '—'} · {formatDateTime(version.createdAt)}</span></p>
        <div className="flex flex-wrap items-center gap-1.5">
          {version.previewUrl && <a href={version.previewUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-7 px-2.5 text-xs"><Eye className="h-3 w-3" />Ver</a>}
          {version.downloadUrl && <a href={version.downloadUrl} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-7 px-2.5 text-xs"><Download className="h-3 w-3" />Descargar</a>}
          {version.linkUrl && <a href={version.linkUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white font-medium text-brand-600 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-7 px-2.5 text-xs"><ExternalLink className="h-3 w-3" />Abrir enlace</a>}
        </div>
      </div>
      {version.fileName && <p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><FileText className="h-3 w-3" />{version.fileName}{version.fileSize ? ` · ${formatBytes(version.fileSize)}` : ''}</p>}
      {version.linkUrl && <p className="mt-1 flex items-center gap-1 truncate text-xs text-slate-500"><Link2 className="h-3 w-3 flex-shrink-0" /><span className="truncate">{version.linkUrl}</span></p>}
      {version.note && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{version.note}</p>}
    </div>
  );
}

function ApprovalFormModal({ request, onClose }: { request?: ApprovalRequest; onClose: () => void }) {
  const { projectId, data } = useProject();
  const queryClient = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');

  const save = useMutation({
    mutationFn: (form: FormData) => apiUploadRoot<{ message: string }>('/api/app/approvals.php', form),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: approvalsQueryKey(projectId) }); toast(result.message); onClose(); },
    onError: (error) => toast(errorMessage(error, 'No se pudo enviar el entregable.'), 'error'),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = fileRef.current?.files?.[0];
    if (file && file.size > MAX_SIZE) { toast('El archivo supera los 50 MB.', 'error'); return; }
    if (!file) form.delete('file');
    if (!file && String(form.get('link_url') ?? '').trim() === '') { toast('Adjunta un archivo o indica un enlace.', 'error'); return; }
    form.set('action', request ? 'version' : 'create');
    form.set('project_id', String(projectId));
    if (request) form.set('request_id', String(request.id));
    save.mutate(form);
  };

  return (
    <ModalShell title={request ? `Nueva versión · ${request.title}` : 'Solicitar aprobación'} subtitle="El cliente recibirá un aviso para revisarlo." onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4 p-6">
        {!request && (
          <>
            <div>
              <FieldLabel>Entregable</FieldLabel>
              <Input name="title" required autoFocus maxLength={180} placeholder="Ej: Diseño de la home · propuesta final" />
            </div>
            <div>
              <FieldLabel>Descripción (opcional)</FieldLabel>
              <textarea name="description" rows={3} maxLength={20000} placeholder="Qué debe revisar el cliente…" className={textareaClass} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel>Fecha límite (opcional)</FieldLabel>
                <Input name="due_date" type="date" />
              </div>
              <div>
                <FieldLabel>Tarea relacionada (opcional)</FieldLabel>
                <select name="task_id" defaultValue="" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                  <option value="">Sin tarea</option>
                  {data.tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
                </select>
              </div>
            </div>
          </>
        )}
        {request && (
          <div>
            <FieldLabel>Qué cambió en esta versión</FieldLabel>
            <textarea name="note" rows={3} autoFocus maxLength={5000} placeholder="Ajustamos el color y la tipografía según lo pedido…" className={textareaClass} />
          </div>
        )}
        <div>
          <FieldLabel>Enlace (Figma, Drive, sitio de pruebas…)</FieldLabel>
          <Input name="link_url" maxLength={500} placeholder="https://" inputMode="url" />
        </div>
        <div>
          <FieldLabel>Archivo (PDF, imagen, documento… máx. 50 MB)</FieldLabel>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-3 text-xs text-slate-500 hover:bg-slate-50">
            <UploadCloud className="h-4 w-4" />
            <span className="truncate">{fileName || 'Elegir archivo'}</span>
            <input ref={fileRef} type="file" name="file" className="hidden" onChange={(event) => setFileName(event.target.files?.[0]?.name ?? '')} />
          </label>
        </div>
        <ModalActions onCancel={onClose}>
          <button type="submit" disabled={save.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">{save.isPending ? 'Enviando…' : request ? 'Enviar nueva versión' : 'Enviar al cliente'}</button>
        </ModalActions>
      </form>
    </ModalShell>
  );
}
