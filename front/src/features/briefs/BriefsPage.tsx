import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Archive, ClipboardList, Copy, ExternalLink, Handshake, Inbox, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useConfirm, useToast } from '../../components/feedback';
import { Card, EmptyState, ErrorState, Input, Select, Skeleton } from '../../components/ui';
import { apiGet, apiPost } from '../../lib/api';
import type { BriefField, BriefFieldType, BriefForm, BriefsData, BriefSubmission } from '../../types';
import { errorMessage, FieldLabel, formatDateTime, ModalActions, ModalShell } from '../projects/project/shared';

const textareaClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15';

const SUBMISSION_STATUS: Record<BriefSubmission['status'], { label: string; className: string }> = {
  new: { label: 'Nueva', className: 'bg-brand-50 text-brand-700 ring-brand-200/70' },
  reviewed: { label: 'Revisada', className: 'bg-slate-100 text-slate-600 ring-slate-200/70' },
  converted: { label: 'En CRM', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200/70' },
  archived: { label: 'Archivada', className: 'bg-slate-50 text-slate-400 ring-slate-200/70' },
};

const STATUS_FILTERS = [
  { value: 'open', label: 'Pendientes' },
  { value: 'converted', label: 'En CRM' },
  { value: 'archived', label: 'Archivadas' },
  { value: 'all', label: 'Todas' },
];

export function BriefsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [formFilter, setFormFilter] = useState(0);
  const [status, setStatus] = useState('open');
  const [editing, setEditing] = useState<BriefForm | 'new' | null>(null);
  const [opened, setOpened] = useState<BriefSubmission | null>(null);
  const query = useQuery({
    queryKey: ['briefs', formFilter, status],
    queryFn: () => apiGet<BriefsData>('briefs.php', { form_id: formFilter || undefined, status }),
  });

  const action = useMutation({
    mutationFn: (body: Record<string, string | number>) => apiPost<{ message?: string }>('briefs.php', body),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['briefs'] }); if (result.message) toast(result.message); },
    onError: (error) => toast(errorMessage(error, 'No se pudo completar la acción.'), 'error'),
  });

  if (query.isLoading) return <Skeleton className="h-96" />;
  if (query.error || !query.data) return <ErrorState message={errorMessage(query.error, 'No se pudieron cargar los formularios.')} />;
  const data = query.data;

  const copyLink = async (form: BriefForm) => {
    const url = `${data.baseUrl}${form.publicUrl}`;
    try { await navigator.clipboard.writeText(url); toast('Enlace copiado.'); } catch { toast(url); }
  };

  const regenerate = async (form: BriefForm) => {
    if (await confirm({ title: 'Generar un enlace nuevo', description: 'El enlace actual dejará de funcionar. Úsalo si se compartió por error o recibes spam.', confirmLabel: 'Generar enlace' })) {
      action.mutate({ action: 'regenerate', form_id: form.id });
    }
  };

  const remove = async (form: BriefForm) => {
    if (await confirm({ title: `Eliminar "${form.title}"`, description: `Se eliminarán también sus ${form.submissionsCount} respuestas. Los negocios ya creados en el CRM se conservan.`, confirmLabel: 'Eliminar', tone: 'danger' })) {
      action.mutate({ action: 'delete', form_id: form.id });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900"><ClipboardList className="h-5 w-5 text-brand-600" />Formularios de brief</h1>
          <p className="mt-0.5 text-xs text-slate-500">Comparte un enlace público con prospectos: sus respuestas llegan aquí y crean el negocio en el CRM.</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className="inline-flex items-center gap-1.5 self-start rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-brand-500/25 hover:bg-brand-700"><Plus className="h-3.5 w-3.5" />Nuevo formulario</button>
      </div>

      {data.forms.length === 0 ? (
        <EmptyState title="Aún no tienes formularios" description="Crea uno con preguntas sugeridas y compártelo en tu web, redes o por correo." action={<button type="button" onClick={() => setEditing('new')} className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white">Crear formulario</button>} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.forms.map((form) => (
            <Card key={form.id} className={`p-4 ${form.isActive ? '' : 'opacity-70'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{form.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{form.fields.length} preguntas · {form.submissionsCount} respuestas{form.owner ? ` · ${form.owner.name}` : ''}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {form.newCount > 0 && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-semibold text-white">{form.newCount} nuevas</span>}
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${form.isActive ? 'bg-emerald-50 text-emerald-700 ring-emerald-200/70' : 'bg-slate-100 text-slate-500 ring-slate-200/70'}`}>{form.isActive ? 'Activo' : 'Pausado'}</span>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-1 rounded-xl bg-slate-50 px-2.5 py-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-500">{data.baseUrl}{form.publicUrl}</span>
                <button type="button" onClick={() => void copyLink(form)} className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-brand-600" title="Copiar enlace"><Copy className="h-3.5 w-3.5" /></button>
                <a href={form.publicUrl} target="_blank" rel="noreferrer" className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-brand-600" title="Abrir"><ExternalLink className="h-3.5 w-3.5" /></a>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setEditing(form)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"><Pencil className="h-3 w-3" />Editar</button>
                <button type="button" onClick={() => { setFormFilter(form.id); setStatus('all'); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"><Inbox className="h-3 w-3" />Respuestas</button>
                <button type="button" onClick={() => void regenerate(form)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"><RefreshCw className="h-3 w-3" />Nuevo enlace</button>
                <button type="button" onClick={() => void remove(form)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50"><Trash2 className="h-3 w-3" />Eliminar</button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card className="p-0">
        <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Respuestas</h2>
          <div className="flex flex-wrap gap-2">
            <Select value={formFilter} onChange={(e) => setFormFilter(Number(e.target.value))} className="!w-auto">
              <option value={0}>Todos los formularios</option>
              {data.forms.map((form) => <option key={form.id} value={form.id}>{form.title}</option>)}
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="!w-auto">
              {STATUS_FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </div>
        </div>
        {data.submissions.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs text-slate-400">No hay respuestas con este filtro.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.submissions.map((submission) => (
              <li key={submission.id}>
                <button type="button" onClick={() => { setOpened(submission); if (submission.status === 'new') action.mutate({ action: 'submission_status', submission_id: submission.id, status: 'reviewed' }); }} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${submission.status === 'new' ? 'bg-brand-600' : 'bg-transparent'}`} />
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-xs ${submission.status === 'new' ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{submission.name}{submission.company ? ` · ${submission.company}` : ''}</p>
                    <p className="truncate text-[11px] text-slate-400">{submission.formTitle} · {submission.email}</p>
                  </div>
                  <span className={`hidden rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 sm:inline ${SUBMISSION_STATUS[submission.status].className}`}>{SUBMISSION_STATUS[submission.status].label}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">{formatDateTime(submission.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing && <BriefFormModal data={data} form={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {opened && <SubmissionModal submission={opened} pending={action.isPending} onClose={() => setOpened(null)} onAction={async (body) => {
        if (body.action === 'delete_submission' && !(await confirm({ title: 'Eliminar respuesta', description: 'No se puede deshacer.', confirmLabel: 'Eliminar', tone: 'danger' }))) return;
        action.mutate({ ...body, submission_id: opened.id }, { onSuccess: () => setOpened(null) });
      }} />}
    </div>
  );
}

function SubmissionModal({ submission, pending, onClose, onAction }: { submission: BriefSubmission; pending: boolean; onClose: () => void; onAction: (body: Record<string, string>) => void }) {
  return (
    <ModalShell title={submission.name} subtitle={`${submission.formTitle} · ${formatDateTime(submission.createdAt)}`} onClose={onClose} wide>
      <div className="space-y-4 p-6">
        <dl className="grid gap-3 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-2">
          <div><dt className="text-[11px] text-slate-400">Correo</dt><dd><a className="text-brand-600 hover:underline" href={`mailto:${submission.email}`}>{submission.email}</a></dd></div>
          <div><dt className="text-[11px] text-slate-400">Teléfono</dt><dd className="text-slate-700">{submission.phone || '—'}</dd></div>
          <div><dt className="text-[11px] text-slate-400">Empresa</dt><dd className="text-slate-700">{submission.company || '—'}</dd></div>
          <div><dt className="text-[11px] text-slate-400">CRM</dt><dd>{submission.deal ? <Link className="text-brand-600 hover:underline" to="/crm">{submission.deal.title}</Link> : <span className="text-slate-400">Sin negocio</span>}</dd></div>
        </dl>
        <div className="space-y-3">
          {submission.answers.map((answer) => (
            <div key={answer.id}>
              <p className="text-[11px] font-medium text-slate-500">{answer.label}</p>
              <p className="mt-0.5 whitespace-pre-line text-xs text-slate-800">{renderAnswer(answer)}</p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" disabled={pending} onClick={() => onAction({ action: 'delete_submission' })} className="mr-auto inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Eliminar</button>
          {submission.status !== 'archived' && <button type="button" disabled={pending} onClick={() => onAction({ action: 'submission_status', status: 'archived' })} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"><Archive className="h-3.5 w-3.5" />Archivar</button>}
          {!submission.deal && <button type="button" disabled={pending} onClick={() => onAction({ action: 'convert' })} className="inline-flex items-center gap-1 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"><Handshake className="h-3.5 w-3.5" />Crear negocio en CRM</button>}
        </div>
      </div>
    </ModalShell>
  );
}

function renderAnswer(answer: BriefSubmission['answers'][number]) {
  if (answer.value === null || (Array.isArray(answer.value) && answer.value.length === 0)) return <span className="text-slate-400">Sin respuesta</span>;
  if (Array.isArray(answer.value)) return answer.value.join(', ');
  if (answer.type === 'url') return <a href={answer.value} target="_blank" rel="noreferrer noopener" className="text-brand-600 hover:underline">{answer.value}</a>;
  return answer.value;
}

function newField(index: number): BriefField {
  return { id: `q${Date.now().toString(36)}${index}`, label: '', type: 'text', required: false, options: [] };
}

function BriefFormModal({ data, form, onClose }: { data: BriefsData; form: BriefForm | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState(form?.title ?? 'Cuéntanos sobre tu proyecto');
  const [intro, setIntro] = useState(form?.intro ?? '');
  const [success, setSuccess] = useState(form?.successMessage ?? '');
  const [ownerId, setOwnerId] = useState(form?.owner?.id ?? 0);
  const [createDeal, setCreateDeal] = useState(form?.createDeal ?? true);
  const [isActive, setIsActive] = useState(form?.isActive ?? true);
  const [fields, setFields] = useState<BriefField[]>(form?.fields ?? data.defaultFields);
  const [optionDrafts, setOptionDrafts] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: () => apiPost<{ message: string }>('briefs.php', {
      action: 'save', form_id: form?.id, title, intro, success_message: success, owner_id: ownerId,
      create_deal: createDeal ? 1 : 0, is_active: isActive ? 1 : 0, fields: JSON.stringify(fields),
    }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['briefs'] }); toast(result.message); onClose(); },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar el formulario.'), 'error'),
  });

  const update = (index: number, patch: Partial<BriefField>) => setFields((current) => current.map((field, i) => (i === index ? { ...field, ...patch } : field)));
  const move = (index: number, delta: number) => setFields((current) => {
    const next = [...current];
    const target = index + delta;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  const addOption = (index: number, id: string) => {
    const value = (optionDrafts[id] ?? '').trim();
    if (!value) return;
    update(index, { options: [...fields[index].options.filter((option) => option !== value), value] });
    setOptionDrafts((current) => ({ ...current, [id]: '' }));
  };

  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };

  return (
    <ModalShell title={form ? 'Editar formulario' : 'Nuevo formulario'} subtitle="Nombre, correo, empresa y teléfono se piden siempre." onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4 p-6">
        <div><FieldLabel>Título</FieldLabel><Input required maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><FieldLabel>Introducción (opcional)</FieldLabel><textarea rows={2} maxLength={5000} value={intro} onChange={(e) => setIntro(e.target.value)} className={textareaClass} placeholder="Qué pasa después de enviar, en cuánto tiempo respondes…" /></div>

        <div className="space-y-2">
          <FieldLabel>Preguntas</FieldLabel>
          {fields.map((field, index) => (
            <div key={field.id} className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="flex gap-2">
                <Input value={field.label} maxLength={200} placeholder="Pregunta" onChange={(e) => update(index, { label: e.target.value })} />
                <Select value={field.type} onChange={(e) => update(index, { type: e.target.value as BriefFieldType })} className="!w-36 shrink-0">
                  {Object.entries(data.fieldTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </div>
              {(field.type === 'select' || field.type === 'multiselect') && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {field.options.map((option) => (
                    <span key={option} className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-600">
                      {option}
                      <button type="button" onClick={() => update(index, { options: field.options.filter((item) => item !== option) })} aria-label={`Quitar ${option}`}><X className="h-3 w-3" /></button>
                    </span>
                  ))}
                  <input value={optionDrafts[field.id] ?? ''} onChange={(e) => setOptionDrafts((current) => ({ ...current, [field.id]: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOption(index, field.id); } }} onBlur={() => addOption(index, field.id)} placeholder="Añadir opción ↵" className="min-w-28 flex-1 rounded-lg border border-dashed border-slate-300 px-2 py-1 text-[11px] focus:border-brand-500 focus:outline-none" />
                </div>
              )}
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600"><input type="checkbox" checked={field.required} onChange={(e) => update(index, { required: e.target.checked })} />Obligatoria</label>
                <div className="flex gap-0.5">
                  <button type="button" onClick={() => move(index, -1)} disabled={index === 0} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30" aria-label="Subir"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => move(index, 1)} disabled={index === fields.length - 1} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30" aria-label="Bajar"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => setFields((current) => current.filter((_, i) => i !== index))} className="rounded-md p-1 text-rose-400 hover:bg-rose-50" aria-label="Eliminar pregunta"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            </div>
          ))}
          {fields.length < 40 && <button type="button" onClick={() => setFields((current) => [...current, newField(current.length)])} className="inline-flex items-center gap-1 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:border-brand-400 hover:text-brand-600"><Plus className="h-3.5 w-3.5" />Añadir pregunta</button>}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>Responsable (recibe el aviso)</FieldLabel>
            <Select value={ownerId} onChange={(e) => setOwnerId(Number(e.target.value))}>
              <option value={0}>Administradores</option>
              {data.users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
            </Select>
          </div>
          <div><FieldLabel>Mensaje al enviar (opcional)</FieldLabel><Input maxLength={500} value={success} onChange={(e) => setSuccess(e.target.value)} placeholder="¡Gracias! Te contactaremos pronto." /></div>
        </div>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={createDeal} onChange={(e) => setCreateDeal(e.target.checked)} />Crear automáticamente empresa, contacto y negocio en el CRM</label>
          <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />Formulario activo (acepta respuestas)</label>
        </div>
        <ModalActions onCancel={onClose}>
          <button type="submit" disabled={save.isPending} className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{save.isPending ? 'Guardando…' : 'Guardar'}</button>
        </ModalActions>
      </form>
    </ModalShell>
  );
}
