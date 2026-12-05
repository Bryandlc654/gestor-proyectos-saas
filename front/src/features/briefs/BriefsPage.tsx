import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Archive, ClipboardList, Copy, ExternalLink, Handshake, Inbox, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useConfirm, useToast } from '../../components/feedback';
import { CleanButton, CleanCard as Card, CleanInput, CleanModal, FieldLabel, IconButton, Pill, Switch, type PillTone } from '../../components/clean';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { apiGet, apiPost } from '../../lib/api';
import type { BriefField, BriefFieldType, BriefForm, BriefsData, BriefSubmission } from '../../types';
import { errorMessage, formatDateTime } from '../projects/project/shared';

const textareaClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15';

const SUBMISSION_STATUS: Record<BriefSubmission['status'], { label: string; tone: PillTone }> = {
  new: { label: 'Nueva', tone: 'brand' },
  reviewed: { label: 'Revisada', tone: 'slate' },
  converted: { label: 'En CRM', tone: 'emerald' },
  archived: { label: 'Archivada', tone: 'slate' },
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
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Formularios de brief</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">Comparte un enlace público con prospectos: sus respuestas llegan aquí y crean el negocio en el CRM.</p>
        </div>
        <CleanButton icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')} aria-haspopup="dialog" className="self-start sm:self-auto">
          Nuevo formulario
        </CleanButton>
      </div>

      {data.forms.length === 0 ? (
        <Card className="px-6 py-16 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><ClipboardList className="h-5 w-5" /></span>
          <p className="mt-3 text-sm font-medium text-slate-900">Aún no tienes formularios</p>
          <p className="mt-1 text-xs text-slate-500">Crea uno con preguntas sugeridas y compártelo en tu web, redes o por correo.</p>
          <div className="mt-4 flex justify-center">
            <CleanButton size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing('new')}>Crear formulario</CleanButton>
          </div>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.forms.map((form) => (
            <Card key={form.id} className={`p-4 ${form.isActive ? '' : 'opacity-70'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{form.title}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{form.fields.length} preguntas · {form.submissionsCount} respuestas{form.owner ? ` · ${form.owner.name}` : ''}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {form.newCount > 0 && <Pill tone="brand">{form.newCount} nuevas</Pill>}
                  <Pill tone={form.isActive ? 'emerald' : 'slate'}>{form.isActive ? 'Activo' : 'Pausado'}</Pill>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-1 rounded-xl bg-slate-50 px-2.5 py-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-500">{data.baseUrl}{form.publicUrl}</span>
                <IconButton label="Copiar enlace" onClick={() => void copyLink(form)}><Copy className="h-3.5 w-3.5" /></IconButton>
                <a href={form.publicUrl} target="_blank" rel="noreferrer" aria-label="Abrir" title="Abrir" className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><ExternalLink className="h-3.5 w-3.5" /></a>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <CleanButton variant="secondary" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing(form)}>Editar</CleanButton>
                <CleanButton variant="secondary" size="sm" icon={<Inbox className="h-3.5 w-3.5" />} onClick={() => { setFormFilter(form.id); setStatus('all'); }}>Respuestas</CleanButton>
                <CleanButton variant="secondary" size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void regenerate(form)}>Nuevo enlace</CleanButton>
                <CleanButton variant="danger-ghost" size="sm" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => void remove(form)}>Eliminar</CleanButton>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Respuestas</h2>
          <div className="flex flex-wrap gap-2">
            <Select value={formFilter} onChange={(e) => setFormFilter(Number(e.target.value))} aria-label="Filtrar por formulario" className="h-9 rounded-full">
              <option value={0}>Todos los formularios</option>
              {data.forms.map((form) => <option key={form.id} value={form.id}>{form.title}</option>)}
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por estado" className="h-9 rounded-full">
              {STATUS_FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </div>
        </div>
        {data.submissions.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Inbox className="h-5 w-5" /></span>
            <p className="mt-3 text-sm font-medium text-slate-900">No hay respuestas con este filtro</p>
            <p className="mt-1 text-xs text-slate-500">Prueba con otro formulario o estado.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.submissions.map((submission) => (
              <li key={submission.id}>
                <button type="button" onClick={() => { setOpened(submission); if (submission.status === 'new') action.mutate({ action: 'submission_status', submission_id: submission.id, status: 'reviewed' }); }} className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-slate-50/60">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${submission.status === 'new' ? 'bg-brand-600' : 'bg-transparent'}`} />
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-sm ${submission.status === 'new' ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{submission.name}{submission.company ? ` · ${submission.company}` : ''}</p>
                    <p className="truncate text-xs text-slate-500">{submission.formTitle} · {submission.email}</p>
                  </div>
                  <Pill tone={SUBMISSION_STATUS[submission.status].tone} className="hidden sm:inline-flex">{SUBMISSION_STATUS[submission.status].label}</Pill>
                  <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatDateTime(submission.createdAt)}</span>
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
  const status = SUBMISSION_STATUS[submission.status];
  return (
    <CleanModal
      open
      onClose={onClose}
      icon={<Inbox className="h-4 w-4" />}
      title={submission.name}
      description={`${submission.formTitle} · ${formatDateTime(submission.createdAt)}`}
      footer={(
        <>
          <CleanButton variant="danger-ghost" className="mr-auto" disabled={pending} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => onAction({ action: 'delete_submission' })}>Eliminar</CleanButton>
          {submission.status !== 'archived' && <CleanButton variant="secondary" disabled={pending} icon={<Archive className="h-3.5 w-3.5" />} onClick={() => onAction({ action: 'submission_status', status: 'archived' })}>Archivar</CleanButton>}
          {!submission.deal && <CleanButton disabled={pending} icon={<Handshake className="h-3.5 w-3.5" />} onClick={() => onAction({ action: 'convert' })}>Crear negocio en CRM</CleanButton>}
        </>
      )}
    >
      <div className="space-y-5">
        <div className="flex items-center gap-2">
          <Pill tone={status.tone}>{status.label}</Pill>
        </div>
        <dl className="grid gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-2">
          <div><dt className="text-xs text-slate-500">Correo</dt><dd className="mt-0.5"><a className="text-brand-700 hover:underline" href={`mailto:${submission.email}`}>{submission.email}</a></dd></div>
          <div><dt className="text-xs text-slate-500">Teléfono</dt><dd className="mt-0.5 text-slate-700">{submission.phone || '—'}</dd></div>
          <div><dt className="text-xs text-slate-500">Empresa</dt><dd className="mt-0.5 text-slate-700">{submission.company || '—'}</dd></div>
          <div><dt className="text-xs text-slate-500">CRM</dt><dd className="mt-0.5">{submission.deal ? <Link className="text-brand-700 hover:underline" to="/crm">{submission.deal.title}</Link> : <span className="text-slate-500">Sin negocio</span>}</dd></div>
        </dl>
        <div className="space-y-3">
          {submission.answers.map((answer) => (
            <div key={answer.id}>
              <p className="text-xs font-medium text-slate-500">{answer.label}</p>
              <p className="mt-0.5 whitespace-pre-line text-sm text-slate-800">{renderAnswer(answer)}</p>
            </div>
          ))}
        </div>
      </div>
    </CleanModal>
  );
}

function renderAnswer(answer: BriefSubmission['answers'][number]) {
  if (answer.value === null || (Array.isArray(answer.value) && answer.value.length === 0)) return <span className="text-slate-500">Sin respuesta</span>;
  if (Array.isArray(answer.value)) return answer.value.join(', ');
  if (answer.type === 'url') return <a href={answer.value} target="_blank" rel="noreferrer noopener" className="text-brand-700 hover:underline">{answer.value}</a>;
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
    <CleanModal
      open
      onClose={onClose}
      icon={<ClipboardList className="h-4 w-4" />}
      title={form ? 'Editar formulario' : 'Nuevo formulario'}
      description="Nombre, correo, empresa y teléfono se piden siempre."
      footer={(
        <>
          <CleanButton variant="ghost" onClick={onClose}>Cancelar</CleanButton>
          <CleanButton type="submit" form="brief-form" disabled={save.isPending}>{save.isPending ? 'Guardando…' : 'Guardar'}</CleanButton>
        </>
      )}
    >
      <form id="brief-form" onSubmit={submit} className="space-y-5">
        <div>
          <FieldLabel htmlFor="brief-title">Título</FieldLabel>
          <CleanInput id="brief-title" required maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} data-autofocus />
        </div>
        <div>
          <FieldLabel htmlFor="brief-intro">Introducción (opcional)</FieldLabel>
          <textarea id="brief-intro" rows={2} maxLength={5000} value={intro} onChange={(e) => setIntro(e.target.value)} className={textareaClass} placeholder="Qué pasa después de enviar, en cuánto tiempo respondes…" />
        </div>

        <div className="space-y-2">
          <FieldLabel>Preguntas</FieldLabel>
          {fields.map((field, index) => (
            <div key={field.id} className="space-y-2 rounded-xl border border-slate-200/70 p-3">
              <div className="flex gap-2">
                <CleanInput value={field.label} maxLength={200} placeholder="Pregunta" onChange={(e) => update(index, { label: e.target.value })} />
                <Select value={field.type} onChange={(e) => update(index, { type: e.target.value as BriefFieldType })} aria-label="Tipo de pregunta" className="h-9 w-36 shrink-0">
                  {Object.entries(data.fieldTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </div>
              {(field.type === 'select' || field.type === 'multiselect') && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {field.options.map((option) => (
                    <span key={option} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                      {option}
                      <button type="button" onClick={() => update(index, { options: field.options.filter((item) => item !== option) })} aria-label={`Quitar ${option}`} className="text-slate-400 transition hover:text-slate-700"><X className="h-3 w-3" /></button>
                    </span>
                  ))}
                  <input value={optionDrafts[field.id] ?? ''} onChange={(e) => setOptionDrafts((current) => ({ ...current, [field.id]: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOption(index, field.id); } }} onBlur={() => addOption(index, field.id)} placeholder="Añadir opción ↵" className="h-7 min-w-28 flex-1 rounded-full border border-dashed border-slate-300 bg-white px-2.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none" />
                </div>
              )}
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-600" checked={field.required} onChange={(e) => update(index, { required: e.target.checked })} />Obligatoria</label>
                <div className="flex gap-0.5">
                  <IconButton label="Subir" onClick={() => move(index, -1)} disabled={index === 0}><ArrowUp className="h-3.5 w-3.5" /></IconButton>
                  <IconButton label="Bajar" onClick={() => move(index, 1)} disabled={index === fields.length - 1}><ArrowDown className="h-3.5 w-3.5" /></IconButton>
                  <IconButton label="Eliminar pregunta" tone="danger" onClick={() => setFields((current) => current.filter((_, i) => i !== index))}><Trash2 className="h-3.5 w-3.5" /></IconButton>
                </div>
              </div>
            </div>
          ))}
          {fields.length < 40 && <CleanButton variant="secondary" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setFields((current) => [...current, newField(current.length)])}>Añadir pregunta</CleanButton>}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="brief-owner">Responsable (recibe el aviso)</FieldLabel>
            <Select id="brief-owner" value={ownerId} onChange={(e) => setOwnerId(Number(e.target.value))} className="h-9 w-full rounded-xl text-sm">
              <option value={0}>Administradores</option>
              {data.users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel htmlFor="brief-success">Mensaje al enviar (opcional)</FieldLabel>
            <CleanInput id="brief-success" maxLength={500} value={success} onChange={(e) => setSuccess(e.target.value)} placeholder="¡Gracias! Te contactaremos pronto." />
          </div>
        </div>
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <Switch checked={createDeal} onChange={setCreateDeal} label="Crear automáticamente empresa, contacto y negocio en el CRM" />
          <Switch checked={isActive} onChange={setIsActive} label="Formulario activo (acepta respuestas)" />
        </div>
      </form>
    </CleanModal>
  );
}
