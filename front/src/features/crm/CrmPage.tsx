import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Building2, History, Calendar, CheckCircle2, Clock, FilePlus, FileText, FolderOpen, GripVertical, Mail, MessageSquare, Pencil, Phone, Plus, Target, TrendingUp, Trash2, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorState, Select, Skeleton } from '../../components/ui';
import { CleanButton, CleanCard as Card, CleanInput as Input, IconButton, Pill, SearchField, Segmented, UnderlineTabs, type TabItem } from '../../components/clean';
import { LoadingButton, Modal, useConfirm, useToast } from '../../components/feedback';
import { apiGet, apiPostRoot } from '../../lib/api';
import { formatDate, formatMoney, formatTotals } from '../../lib/format';
import type { CrmData } from '../../types';

type TabKey = 'pipeline' | 'companies' | 'contacts' | 'activities';
type PipelineView = 'kanban' | 'list' | 'forecast';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'pipeline', label: 'Pipeline' },
  { key: 'companies', label: 'Empresas' },
  { key: 'contacts', label: 'Contactos' },
  { key: 'activities', label: 'Actividades' },
];

const STAGE_META: Record<string, { dot: string; tone: 'slate' | 'brand' | 'amber' | 'emerald' | 'rose' }> = {
  nuevo: { dot: 'bg-slate-400', tone: 'slate' },
  contactado: { dot: 'bg-cyan-500', tone: 'brand' },
  propuesta: { dot: 'bg-brand-500', tone: 'brand' },
  negociacion: { dot: 'bg-amber-500', tone: 'amber' },
  ganado: { dot: 'bg-emerald-500', tone: 'emerald' },
  perdido: { dot: 'bg-rose-500', tone: 'rose' },
};

const STAGE_PROBABILITY: Record<string, number> = {
  nuevo: 10,
  contactado: 25,
  propuesta: 50,
  negociacion: 75,
  ganado: 100,
  perdido: 0,
};

const ACTIVITY_ICONS: Record<string, typeof Phone> = {
  llamada: Phone,
  correo: Mail,
  reunion: Users,
  nota: MessageSquare,
  tarea: CheckCircle2,
};

function daysSince(value: string | null): number {
  if (!value) return 999;
  const date = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return 999;
  return Math.floor((Date.now() - date.getTime()) / 86400000);
}

function isOpenDeal(deal: CrmData['deals'][number]): boolean {
  return deal.stage !== 'ganado' && deal.stage !== 'perdido';
}

function isStalled(deal: CrmData['deals'][number]): boolean {
  return isOpenDeal(deal) && daysSince(deal.lastActivityAt ?? deal.updatedAt ?? deal.createdAt) >= 14;
}

function dateOnly(value: string | null): string | null {
  return value ? value.slice(0, 10) : null;
}

function formatActivityDate(value: string | null): string {
  if (!value) return '';
  const date = value.replace(' ', 'T');
  const formatted = formatDate(date.slice(0, 10));
  return date.length > 10 ? `${formatted} · ${date.slice(11, 16)}` : formatted;
}

function DealModal({
  initialDeal,
  initialMode,
  defaultStage,
  defaultCompanyId,
  crm,
  onClose,
  onChanged,
  onActivity,
  onDeleteActivity,
}: {
  initialDeal: CrmData['deals'][number] | null;
  initialMode: 'view' | 'edit' | 'create';
  defaultStage?: string;
  defaultCompanyId?: number;
  crm: CrmData;
  onClose: () => void;
  onChanged: () => void;
  onActivity: (deal: CrmData['deals'][number]) => void;
  onDeleteActivity: (activityId: number) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [mode, setMode] = useState(initialMode);
  const [companyId, setCompanyId] = useState(initialDeal?.companyId ? String(initialDeal.companyId) : (defaultCompanyId ? String(defaultCompanyId) : ''));
  const [contactId, setContactId] = useState(initialDeal?.contactId ? String(initialDeal.contactId) : '');
  const deal = initialDeal;

  const saveDeal = useMutation({
    mutationFn: (body: Record<string, string>) => apiPostRoot<{ success: boolean; id: number }>('/api/crm.php', body),
    onSuccess: () => {
      toast(deal ? 'Oportunidad actualizada.' : 'Oportunidad creada.');
      onChanged();
      onClose();
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo guardar la oportunidad.', 'error'),
  });

  const deleteDeal = useMutation({
    mutationFn: (id: number) => apiPostRoot<{ success: boolean }>('/api/crm.php', { action: 'deal_delete', id }),
    onSuccess: () => { toast('Oportunidad eliminada.'); onChanged(); onClose(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo eliminar la oportunidad.', 'error'),
  });

  const convertDeal = useMutation({
    mutationFn: (id: number) => apiPostRoot<{ success: boolean; project_id: number; message: string }>('/api/crm.php', { action: 'deal_convert', id }),
    onSuccess: (result) => {
      toast(result.message);
      onChanged();
      onClose();
      navigate(`/projects/${result.project_id}`);
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo convertir la oportunidad.', 'error'),
  });

  const relatedActivities = crm.activities.filter((activity) => deal && activity.dealId === deal.id);
  const stalled = deal ? isStalled(deal) : false;
  const subtitle = deal?.company || deal?.contact || 'Nueva oportunidad';

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body: Record<string, string> = { action: deal ? 'deal_update' : 'deal_create' };
    if (deal) body.id = String(deal.id);
    form.forEach((value, key) => { body[key] = String(value); });
    saveDeal.mutate(body);
  };

  return (
    <Modal open onClose={onClose} panelClassName="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-xl">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><Target className="h-4 w-4" /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-slate-900">{deal?.title ?? 'Nueva oportunidad'}</h2>
              {deal && <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STAGE_META[deal.stage]?.tone === 'emerald' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : STAGE_META[deal.stage]?.tone === 'rose' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 bg-white text-slate-600'}`}>{crm.stages.find((stage) => stage.key === deal.stage)?.label ?? deal.stage}</span>}
              {stalled && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">Estancada</span>}
            </div>
            <p className="truncate text-xs text-slate-500">{subtitle}</p>
          </div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          {mode === 'view' && deal && (
            <button type="button" onClick={() => setMode('edit')} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><Pencil className="h-3.5 w-3.5 text-brand-600" /> Editar</button>
          )}
          <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar"><X className="h-5 w-5" /></button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
        {(mode === 'create' || mode === 'edit') ? (
          <form key={deal?.id ?? 'new'} className="space-y-4" onSubmit={submit}>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-900">Título *</label>
              <Input name="title" required maxLength={150} defaultValue={deal?.title ?? ''}  />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Empresa</label>
                <Select name="company_id" value={companyId} onChange={(event) => { setCompanyId(event.target.value); setContactId(''); }} className="w-full text-sm h-9">
                  <option value="">Sin empresa</option>
                  {crm.companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Contacto</label>
                <Select name="contact_id" value={contactId} onChange={(event) => setContactId(event.target.value)} className="w-full text-sm h-9">
                  <option value="">Sin contacto</option>
                  {crm.contacts.filter((contact) => companyId === '' || String(contact.companyId) === companyId).map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Importe</label>
                <Input inputMode="decimal" name="value" type="number" min="0" step="0.01" defaultValue={deal?.value ?? 0} className="font-semibold" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Moneda</label>
                <Select name="currency" defaultValue={deal?.currency ?? 'USD'} className="w-full font-mono text-sm h-9">{crm.currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}</Select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Cierre previsto</label>
                <Input name="expected_close" type="date" defaultValue={dateOnly(deal?.expectedClose ?? null) ?? ''}  />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Etapa</label>
                <Select name="stage" defaultValue={deal?.stage ?? defaultStage ?? 'nuevo'} className="w-full text-sm h-9">{crm.stages.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</Select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Responsable</label>
                <Select name="owner_id" defaultValue={deal?.ownerId ?? ''} className="w-full text-sm h-9"><option value="">Sin responsable</option>{crm.owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</Select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Origen</label>
                <Select name="source" defaultValue={deal?.source ?? ''} className="w-full text-sm h-9"><option value="">Sin origen</option>{crm.sources.map((source) => <option key={source} value={source}>{source}</option>)}</Select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Motivo de pérdida</label>
                <Input name="lost_reason" defaultValue={deal?.lostReason ?? ''} placeholder="Solo si está perdida"  />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-900">Descripción</label>
              <textarea name="description" rows={3} defaultValue={deal?.description ?? ''} className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" />
            </div>
            {saveDeal.isError && <ErrorState message={saveDeal.error instanceof Error ? saveDeal.error.message : 'No se pudo guardar la oportunidad.'} />}
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <div>{deal && <button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar oportunidad', description: deal.title, confirmLabel: 'Eliminar', tone: 'danger' })) deleteDeal.mutate(deal.id); }} className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><Trash2 className="h-3.5 w-3.5" /> Eliminar</button>}</div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => deal ? setMode('view') : onClose()} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">{deal ? 'Cancelar' : 'Cerrar'}</button>
                <LoadingButton type="submit" pending={saveDeal.isPending} pendingLabel="Guardando…" className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Guardar oportunidad</LoadingButton>
              </div>
            </div>
          </form>
        ) : deal ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs text-slate-500">Importe</p>
                <p className="text-2xl font-semibold tracking-tight text-slate-900">{formatMoney(deal.value, deal.currency)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {deal.quotesCount > 0 && <span className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-[10px] font-semibold text-brand-700"><FileText className="h-3 w-3" /> {deal.quotesCount} propuesta{deal.quotesCount === 1 ? '' : 's'}{deal.latestQuoteStatus ? ` · ${deal.latestQuoteStatus}` : ''}</span>}
                {deal.convertedProjectId && <Link to={`/projects/${deal.convertedProjectId}`} className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700"><FolderOpen className="h-3 w-3" /> {deal.convertedProject || 'Proyecto'}</Link>}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'Empresa', value: deal.company || 'Sin empresa' },
                { label: 'Contacto', value: deal.contact || 'Sin contacto' },
                { label: 'Responsable', value: deal.owner || 'Sin responsable' },
                { label: 'Cierre previsto', value: deal.expectedClose ? formatDate(deal.expectedClose) : 'Sin fecha' },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">{item.label}</p>
                  <p className="mt-1 truncate text-xs font-medium text-slate-900">{item.value}</p>
                </div>
              ))}
            </div>

            {(deal.source || deal.description || stalled) && (
              <div className="space-y-2 rounded-2xl bg-slate-50 p-4">
                {deal.source && <p className="text-xs text-slate-500">Origen: <span className="font-semibold text-slate-700">{deal.source}</span></p>}
                {stalled && <p className="flex items-center gap-1 text-xs font-semibold text-amber-700"><AlertTriangle className="h-3.5 w-3.5" /> Sin actividad reciente ({daysSince(deal.lastActivityAt ?? deal.updatedAt ?? deal.createdAt)} días)</p>}
                {deal.description && <p className="whitespace-pre-line text-xs leading-relaxed text-slate-600">{deal.description}</p>}
              </div>
            )}

            {deal.nextActivityTitle ? (
              <div className="flex items-center gap-2 rounded-2xl bg-sky-50 px-3.5 py-3 text-xs text-sky-900"><Calendar className="h-4 w-4" /><span className="font-semibold">Próxima acción:</span> {deal.nextActivityTitle}{deal.nextActivityAt ? ` · ${formatActivityDate(deal.nextActivityAt)}` : ''}</div>
            ) : isOpenDeal(deal) ? (
              <button type="button" onClick={() => onActivity(deal)} className="flex w-full items-center gap-2 rounded-2xl bg-slate-50 px-3.5 py-3 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><Plus className="h-4 w-4" /> Añadir próxima acción o actividad</button>
            ) : null}

            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              <button type="button" onClick={() => onActivity(deal)} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><MessageSquare className="h-3.5 w-3.5" /> Actividad</button>
              <Link to={`/quotes/new?deal_id=${deal.id}`} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><FilePlus className="h-3.5 w-3.5" /> Propuesta</Link>
              {deal.stage === 'ganado' && !deal.convertedProjectId && <button type="button" onClick={() => convertDeal.mutate(deal.id)} disabled={convertDeal.isPending} className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 px-3.5 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><ArrowRight className="h-3.5 w-3.5" /> Convertir en proyecto</button>}
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800">Timeline de la oportunidad</h3>
                <button type="button" onClick={() => onActivity(deal)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"><Plus className="h-3 w-3" /> Añadir</button>
              </div>
              <div className="space-y-2">
                {relatedActivities.length === 0 && <p className="rounded-2xl bg-slate-50 px-3 py-6 text-center text-xs text-slate-500">Sin actividades registradas.</p>}
                {relatedActivities.map((activity) => {
                  const Icon = ACTIVITY_ICONS[activity.type] ?? MessageSquare;
                  return (
                    <div key={activity.id} className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3">
                      <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-white text-sky-700"><Icon className="h-3.5 w-3.5" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-900">{activity.subject}</p>
                        <p className="text-xs text-slate-500">{formatActivityDate(activity.dueAt)}{activity.user ? ` · ${activity.user}` : ''}</p>
                        {activity.notes && <p className="mt-1 text-xs text-slate-500">{activity.notes}</p>}
                      </div>
                      <button type="button" onClick={() => onDeleteActivity(activity.id)} className="rounded p-1 text-slate-300 transition hover:text-rose-600" title="Eliminar actividad"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function CompanyModal({ initialCompany, onClose, onChanged }: { initialCompany: CrmData['companies'][number] | null; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const company = initialCompany;
  const save = useMutation({
    mutationFn: (body: Record<string, string>) => apiPostRoot<{ success: boolean }>('/api/crm.php', body),
    onSuccess: () => { toast(company ? 'Empresa actualizada.' : 'Empresa creada.'); onChanged(); onClose(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo guardar la empresa.', 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiPostRoot<{ success: boolean }>('/api/crm.php', { action: 'company_delete', id }),
    onSuccess: () => { toast('Empresa eliminada.'); onChanged(); onClose(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo eliminar la empresa.', 'error'),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body: Record<string, string> = { action: company ? 'company_update' : 'company_create' };
    if (company) body.id = String(company.id);
    form.forEach((value, key) => { body[key] = String(value); });
    save.mutate(body);
  };
  return (
    <Modal open onClose={onClose} panelClassName="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200/70 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
        <div><h3 className="text-base font-semibold text-slate-900">{company ? 'Editar empresa' : 'Nueva empresa'}</h3><p className="text-xs text-slate-500">Datos comerciales y de contacto</p></div>
        <IconButton label="Cerrar" onClick={onClose}><X className="h-4 w-4" /></IconButton>
      </div>
      <form className="space-y-4 px-6 py-5" onSubmit={submit}>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Nombre *</label><Input name="name" required maxLength={150} defaultValue={company?.name ?? ''}  /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Sector</label><Input name="industry" defaultValue={company?.industry ?? ''}  /></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Web</label><Input name="website" type="url" defaultValue={company?.website ?? ''}  /></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Email</label><Input name="email" type="email" defaultValue={company?.email ?? ''}  /></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Teléfono</label><Input name="phone" defaultValue={company?.phone ?? ''}  /></div>
        </div>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Dirección</label><Input name="address" defaultValue={company?.address ?? ''}  /></div>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Notas</label><textarea name="notes" rows={3} defaultValue={company?.notes ?? ''} className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm" /></div>
        {save.isError && <ErrorState message={save.error instanceof Error ? save.error.message : 'No se pudo guardar la empresa.'} />}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <div>{company && <button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar empresa', description: company.name, confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(company.id); }} className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><Trash2 className="h-3.5 w-3.5" /> Eliminar</button>}</div>
          <div className="flex gap-2"><button type="button" onClick={onClose} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Cancelar</button><LoadingButton type="submit" pending={save.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Guardar empresa</LoadingButton></div>
        </div>
      </form>
    </Modal>
  );
}

function ContactModal({ initialContact, companies, onClose, onChanged }: { initialContact: CrmData['contacts'][number] | null; companies: CrmData['companies']; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const contact = initialContact;
  const save = useMutation({
    mutationFn: (body: Record<string, string>) => apiPostRoot<{ success: boolean }>('/api/crm.php', body),
    onSuccess: () => { toast(contact ? 'Contacto actualizado.' : 'Contacto creado.'); onChanged(); onClose(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo guardar el contacto.', 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiPostRoot<{ success: boolean }>('/api/crm.php', { action: 'contact_delete', id }),
    onSuccess: () => { toast('Contacto eliminado.'); onChanged(); onClose(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo eliminar el contacto.', 'error'),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body: Record<string, string> = { action: contact ? 'contact_update' : 'contact_create' };
    if (contact) body.id = String(contact.id);
    form.forEach((value, key) => { body[key] = String(value); });
    save.mutate(body);
  };
  return (
    <Modal open onClose={onClose} panelClassName="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200/70 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
        <div><h3 className="text-base font-semibold text-slate-900">{contact ? 'Editar contacto' : 'Nuevo contacto'}</h3><p className="text-xs text-slate-500">Persona de contacto de una empresa</p></div>
        <IconButton label="Cerrar" onClick={onClose}><X className="h-4 w-4" /></IconButton>
      </div>
      <form className="space-y-4 px-6 py-5" onSubmit={submit}>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Nombre *</label><Input name="name" required maxLength={100} defaultValue={contact?.name ?? ''}  /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Empresa</label><Select name="company_id" defaultValue={contact?.companyId ?? ''} className="w-full text-sm h-9"><option value="">Sin empresa</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</Select></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Puesto</label><Input name="role" defaultValue={contact?.role ?? ''}  /></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Email</label><Input name="email" type="email" defaultValue={contact?.email ?? ''}  /></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Teléfono</label><Input name="phone" defaultValue={contact?.phone ?? ''}  /></div>
        </div>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Notas</label><textarea name="notes" rows={3} defaultValue={contact?.notes ?? ''} className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm" /></div>
        {save.isError && <ErrorState message={save.error instanceof Error ? save.error.message : 'No se pudo guardar el contacto.'} />}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <div>{contact && <button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar contacto', description: contact.name, confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(contact.id); }} className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><Trash2 className="h-3.5 w-3.5" /> Eliminar</button>}</div>
          <div className="flex gap-2"><button type="button" onClick={onClose} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Cancelar</button><LoadingButton type="submit" pending={save.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Guardar contacto</LoadingButton></div>
        </div>
      </form>
    </Modal>
  );
}

function ActivityModal({
  crm,
  defaults,
  onClose,
  onChanged,
}: {
  crm: CrmData;
  defaults: { deal?: CrmData['deals'][number]; company?: CrmData['companies'][number]; contact?: CrmData['contacts'][number] } | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [dealId, setDealId] = useState(defaults?.deal ? String(defaults.deal.id) : '');
  const [companyId, setCompanyId] = useState(defaults?.company ? String(defaults.company.id) : (defaults?.deal?.companyId ? String(defaults.deal.companyId) : ''));
  const [contactId, setContactId] = useState(defaults?.contact ? String(defaults.contact.id) : (defaults?.deal?.contactId ? String(defaults.deal.contactId) : ''));
  const save = useMutation({
    mutationFn: (body: Record<string, string>) => apiPostRoot<{ success: boolean }>('/api/crm.php', body),
    onSuccess: () => { toast('Actividad registrada.'); onChanged(); onClose(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo registrar la actividad.', 'error'),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body: Record<string, string> = { action: 'activity_create' };
    form.forEach((value, key) => { body[key] = String(value); });
    save.mutate(body);
  };
  return (
    <Modal open onClose={onClose} panelClassName="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-200/70 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
        <div><h3 className="text-base font-semibold text-slate-900">Registrar actividad</h3><p className="text-xs text-slate-500">Llamada, correo, reunión, nota o tarea</p></div>
        <IconButton label="Cerrar" onClick={onClose}><X className="h-4 w-4" /></IconButton>
      </div>
      <form className="space-y-4 px-6 py-5" onSubmit={submit}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Tipo</label><Select name="type" defaultValue="nota" className="w-full text-sm h-9">{crm.activityTypes.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}</Select></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Fecha y hora</label><Input name="occurred_at" type="datetime-local" defaultValue={new Date().toISOString().slice(0, 16)}  /></div>
        </div>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Título *</label><Input name="title" required maxLength={150} placeholder="Ej: Llamada de seguimiento"  /></div>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Oportunidad</label><Select name="deal_id" value={dealId} onChange={(event) => { setDealId(event.target.value); const deal = crm.deals.find((item) => String(item.id) === event.target.value); setCompanyId(deal?.companyId ? String(deal.companyId) : companyId); setContactId(deal?.contactId ? String(deal.contactId) : contactId); }} className="w-full text-sm h-9"><option value="">Sin oportunidad</option>{crm.deals.map((deal) => <option key={deal.id} value={deal.id}>{deal.title}</option>)}</Select></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Empresa</label><Select name="company_id" value={companyId} onChange={(event) => { setCompanyId(event.target.value); setContactId(''); }} className="w-full text-sm h-9"><option value="">Sin empresa</option>{crm.companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</Select></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Contacto</label><Select name="contact_id" value={contactId} onChange={(event) => setContactId(event.target.value)} className="w-full text-sm h-9"><option value="">Sin contacto</option>{crm.contacts.filter((contact) => companyId === '' || String(contact.companyId) === companyId).map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}</Select></div>
        </div>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-900">Notas</label><textarea name="notes" rows={3} className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm" /></div>
        {save.isError && <ErrorState message={save.error instanceof Error ? save.error.message : 'No se pudo registrar la actividad.'} />}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={onClose} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Cancelar</button><LoadingButton type="submit" pending={save.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Registrar actividad</LoadingButton></div>
      </form>
    </Modal>
  );
}

export function CrmPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const tabParam = searchParams.get('tab');
  const tab: TabKey = TABS.some((item) => item.key === tabParam) ? tabParam as TabKey : 'pipeline';
  const viewParam = searchParams.get('view');
  const defaultView: PipelineView = typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'kanban';
  const view: PipelineView = viewParam === 'kanban' || viewParam === 'list' || viewParam === 'forecast' ? viewParam : defaultView;
  const search = searchParams.get('search') ?? '';
  const ownerFilter = searchParams.get('owner') ?? '';
  const sourceFilter = searchParams.get('source') ?? '';
  const stageFilter = searchParams.get('stage') ?? '';
  const stalledOnly = searchParams.get('stalled') === '1';
  const [showFilters, setShowFilters] = useState(false);
  const [dealModal, setDealModal] = useState<{ deal: CrmData['deals'][number] | null; mode: 'view' | 'edit' | 'create'; stage?: string; companyId?: number } | null>(null);
  const [companyModal, setCompanyModal] = useState<{ company: CrmData['companies'][number] | null } | null>(null);
  const [contactModal, setContactModal] = useState<{ contact: CrmData['contacts'][number] | null } | null>(null);
  const [activityModal, setActivityModal] = useState<{ deal?: CrmData['deals'][number]; company?: CrmData['companies'][number]; contact?: CrmData['contacts'][number] } | null>(null);
  const [draggingDealId, setDraggingDealId] = useState<number | null>(null);
  const [dragOverStage, setDragOverStage] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({ queryKey: ['crm', search], queryFn: () => apiGet<CrmData>('crm.php', { search }) });

  const updateParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    });
    setSearchParams(next, { replace: true });
  };

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['crm'] });

  // Enlace directo desde el historial de una empresa: /crm?new=deal&company_id=ID
  useEffect(() => {
    if (!data || searchParams.get('new') !== 'deal') return;
    const companyParam = Number(searchParams.get('company_id') ?? 0) || undefined;
    setDealModal({ deal: null, mode: 'create', companyId: companyParam });
    updateParams({ new: null, company_id: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const moveDeal = useMutation({
    mutationFn: ({ id, stage }: { id: number; stage: string }) => apiPostRoot<{ success: boolean }>('/api/crm.php', { action: 'deal_move', id, stage }),
    onMutate: async ({ id, stage }) => {
      await queryClient.cancelQueries({ queryKey: ['crm'] });
      const previous = queryClient.getQueriesData<CrmData>({ queryKey: ['crm'] });
      queryClient.setQueriesData<CrmData>({ queryKey: ['crm'] }, (old) => old ? { ...old, deals: old.deals.map((deal) => deal.id === id ? { ...deal, stage } : deal) } : old);
      return { previous };
    },
    onError: (mutationError, _variables, context) => {
      context?.previous.forEach(([key, value]) => queryClient.setQueryData(key, value));
      toast(mutationError instanceof Error ? mutationError.message : 'No se pudo mover la oportunidad.', 'error');
    },
    onSuccess: () => toast('Etapa actualizada.'),
    onSettled: refresh,
  });

  const deleteActivity = useMutation({
    mutationFn: (id: number) => apiPostRoot<{ success: boolean }>('/api/crm.php', { action: 'activity_delete', id }),
    onSuccess: () => { refresh(); toast('Actividad eliminada.'); },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo eliminar la actividad.', 'error'),
  });

  const convertDeal = useMutation({
    mutationFn: (id: number) => apiPostRoot<{ success: boolean; project_id: number; message: string }>('/api/crm.php', { action: 'deal_convert', id }),
    onSuccess: (result) => {
      toast(result.message);
      refresh();
      navigate(`/projects/${result.project_id}`);
    },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo convertir la oportunidad.', 'error'),
  });

  const filteredDeals = useMemo(() => (data?.deals ?? []).filter((deal) => {
    if (ownerFilter !== '' && String(deal.ownerId ?? '') !== ownerFilter) return false;
    if (sourceFilter !== '' && deal.source !== sourceFilter) return false;
    if (stageFilter !== '' && deal.stage !== stageFilter) return false;
    if (stalledOnly && !isStalled(deal)) return false;
    return true;
  }), [data, ownerFilter, sourceFilter, stageFilter, stalledOnly]);

  const companies = useMemo(() => (data?.companies ?? []).filter((company) => search === '' || `${company.name} ${company.email ?? ''}`.toLowerCase().includes(search.toLowerCase())), [data, search]);
  const contacts = useMemo(() => (data?.contacts ?? []).filter((contact) => search === '' || `${contact.name} ${contact.email ?? ''} ${contact.company ?? ''}`.toLowerCase().includes(search.toLowerCase())), [data, search]);
  const activities = useMemo(() => (data?.activities ?? []).filter((activity) => search === '' || `${activity.subject} ${activity.dealTitle ?? ''} ${activity.companyName ?? ''}`.toLowerCase().includes(search.toLowerCase())), [data, search]);

  const dealsByStage = useMemo(() => {
    const map: Record<string, CrmData['deals']> = {};
    filteredDeals.forEach((deal) => { (map[deal.stage] ??= []).push(deal); });
    return map;
  }, [filteredDeals]);

  const weightedPipeline = useMemo(() => {
    const totals: Record<string, number> = {};
    (data?.deals ?? []).filter(isOpenDeal).forEach((deal) => {
      totals[deal.currency] = (totals[deal.currency] ?? 0) + deal.value * (STAGE_PROBABILITY[deal.stage] ?? 0) / 100;
    });
    return totals;
  }, [data]);

  const forecastByOwner = useMemo(() => {
    const map = new Map<string, { name: string; count: number; totals: Record<string, number> }>();
    filteredDeals.filter(isOpenDeal).forEach((deal) => {
      const key = deal.owner || 'Sin responsable';
      const row = map.get(key) ?? { name: key, count: 0, totals: {} };
      row.count++;
      row.totals[deal.currency] = (row.totals[deal.currency] ?? 0) + deal.value;
      map.set(key, row);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [filteredDeals]);

  const forecastBySource = useMemo(() => {
    const map = new Map<string, { name: string; count: number; totals: Record<string, number> }>();
    filteredDeals.filter(isOpenDeal).forEach((deal) => {
      const key = deal.source || 'Sin origen';
      const row = map.get(key) ?? { name: key, count: 0, totals: {} };
      row.count++;
      row.totals[deal.currency] = (row.totals[deal.currency] ?? 0) + deal.value;
      map.set(key, row);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [filteredDeals]);

  const stalledCount = (data?.deals ?? []).filter(isStalled).length;
  const filtersActive = ownerFilter !== '' || sourceFilter !== '' || stageFilter !== '' || stalledOnly;

  if (isLoading) return <div className="space-y-5"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">{Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-28" />)}</div><Skeleton className="h-96" /></div>;
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el CRM.'} />;

  const primaryAction = () => {
    if (tab === 'companies') setCompanyModal({ company: null });
    else if (tab === 'contacts') setContactModal({ contact: null });
    else if (tab === 'activities') setActivityModal({});
    else setDealModal({ deal: null, mode: 'create' });
  };
  const actionLabel = tab === 'companies' ? 'Nueva empresa' : tab === 'contacts' ? 'Nuevo contacto' : tab === 'activities' ? 'Registrar actividad' : 'Nueva oportunidad';
  const ActionIcon = tab === 'companies' ? Building2 : tab === 'contacts' ? Users : tab === 'activities' ? MessageSquare : Target;

  const tabItems: Array<TabItem<TabKey>> = TABS.map((item) => ({
    ...item,
    count: item.key === 'pipeline' ? filteredDeals.length : item.key === 'companies' ? companies.length : item.key === 'contacts' ? contacts.length : activities.length,
  }));
  const filterSelect = 'h-9 rounded-full border-slate-200 bg-white';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">CRM</h1>
          <p className="mt-1 text-sm text-slate-500">Oportunidades, empresas y contactos de tu agencia.</p>
        </div>
        <CleanButton icon={<ActionIcon className="h-4 w-4" />} onClick={primaryAction} aria-haspopup="dialog">{actionLabel}</CleanButton>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-5">
          <Card className="p-5"><div className="flex items-center justify-between"><span className="text-xs text-slate-500">Pipeline abierto</span><span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Target className="h-4 w-4" /></span></div><p className="mt-2 text-xl font-semibold tracking-tight text-slate-900">{formatTotals((data.deals.filter(isOpenDeal)).reduce<Record<string, number>>((totals, deal) => { totals[deal.currency] = (totals[deal.currency] ?? 0) + deal.value; return totals; }, {}))}</p><p className="mt-0.5 text-xs text-slate-500">{data.stats.open_deals} oportunidad(es)</p></Card>
          <Card className="p-5"><div className="flex items-center justify-between"><span className="text-xs text-slate-500">Previsión ponderada</span><span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><TrendingUp className="h-4 w-4" /></span></div><p className="mt-2 text-xl font-semibold tracking-tight text-slate-900">{formatTotals(weightedPipeline)}</p><p className="mt-0.5 text-xs text-slate-500">Según etapa del pipeline</p></Card>
          <Card className="p-5"><div className="flex items-center justify-between"><span className="text-xs text-slate-500">Ganado este mes</span><span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><CheckCircle2 className="h-4 w-4" /></span></div><p className="mt-2 text-xl font-semibold tracking-tight text-slate-900">{formatMoney(data.stats.won_value_month)}</p><p className="mt-0.5 text-xs text-slate-500">{data.stats.won_month} ganada(s)</p></Card>
          <Card className="p-5"><div className="flex items-center justify-between"><span className="text-xs text-slate-500">Tasa de cierre</span><span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Target className="h-4 w-4" /></span></div><p className="mt-2 text-xl font-semibold tracking-tight text-slate-900">{data.stats.close_rate}%</p><p className="mt-0.5 text-xs text-slate-500">{data.stats.won_deals} ganadas · {data.stats.lost_deals} perdidas</p></Card>
          <Card className="p-5"><div className="flex items-center justify-between"><span className="text-xs text-slate-500">Directorio</span><span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Building2 className="h-4 w-4" /></span></div><p className="mt-2 text-xl font-semibold tracking-tight text-slate-900">{data.stats.companies} <span className="text-sm font-medium text-slate-500">empresas</span></p><p className="mt-0.5 text-xs text-slate-500">{data.stats.contacts} contactos</p></Card>
      </div>

      <Card>
        <div className="px-5 pt-4">
          <UnderlineTabs items={tabItems} value={tab} onChange={(key) => updateParams({ tab: key })} />
        </div>
        <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center">
          <SearchField value={search} onChange={(value) => updateParams({ search: value })} placeholder="Buscar oportunidad, empresa o contacto" className="lg:max-w-sm lg:flex-1" />
          {tab === 'pipeline' && (
            <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
              <Segmented label="Vista del pipeline" value={view} onChange={(key) => updateParams({ view: key })} options={[{ key: 'kanban', label: 'Pipeline' }, { key: 'list', label: 'Lista' }, { key: 'forecast', label: 'Previsión' }]} />
              <CleanButton
                variant="secondary"
                size="sm"
                icon={<Clock className="h-3.5 w-3.5" />}
                aria-pressed={stalledOnly}
                onClick={() => updateParams({ stalled: stalledOnly ? null : '1' })}
                className={stalledOnly ? 'border-amber-200 bg-amber-50 text-amber-800 hover:border-amber-200 hover:bg-amber-50' : ''}
              >
                Estancadas{stalledCount > 0 && <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-medium tabular-nums text-amber-800">{stalledCount}</span>}
              </CleanButton>
              <CleanButton variant="secondary" size="sm" icon={<FilterIcon />} aria-expanded={showFilters} onClick={() => setShowFilters((current) => !current)}>
                Filtros{filtersActive && <span className="h-1.5 w-1.5 rounded-full bg-brand-600" />}
              </CleanButton>
              {filtersActive && <CleanButton variant="ghost" size="sm" icon={<X className="h-3.5 w-3.5" />} onClick={() => updateParams({ owner: null, source: null, stage: null, stalled: null })}>Limpiar</CleanButton>}
            </div>
          )}
        </div>
        {showFilters && tab === 'pipeline' && (
          <div className="grid grid-cols-1 gap-2 border-t border-slate-100 px-5 py-4 sm:grid-cols-3">
            <Select value={ownerFilter} onChange={(event) => updateParams({ owner: event.target.value })} aria-label="Filtrar por responsable" className={filterSelect}><option value="">Todos los responsables</option>{data.owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</Select>
            <Select value={sourceFilter} onChange={(event) => updateParams({ source: event.target.value })} aria-label="Filtrar por origen" className={filterSelect}><option value="">Todos los orígenes</option>{data.sources.map((source) => <option key={source} value={source}>{source}</option>)}</Select>
            <Select value={stageFilter} onChange={(event) => updateParams({ stage: event.target.value })} aria-label="Filtrar por etapa" className={filterSelect}><option value="">Todas las etapas</option>{data.stages.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</Select>
          </div>
        )}
      </Card>

      {tab === 'pipeline' && view === 'kanban' && (
        <div className="flex items-start gap-3 overflow-x-auto pb-3">
          {data.stages.map((stage) => {
            const stageDeals = dealsByStage[stage.key] ?? [];
            const totals: Record<string, number> = {};
            stageDeals.forEach((deal) => { totals[deal.currency] = (totals[deal.currency] ?? 0) + deal.value; });
            const meta = STAGE_META[stage.key] ?? STAGE_META.nuevo;
            return (
              <div key={stage.key} className="w-[300px] flex-shrink-0">
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <div className="flex min-w-0 items-center gap-2"><span className={`h-2 w-2 rounded-full ${meta.dot}`} /><h2 className="truncate text-xs font-medium text-slate-900">{stage.label}</h2><span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">{stageDeals.length}</span></div>
                  <span className="whitespace-nowrap text-xs font-semibold text-slate-500">{formatTotals(totals)}</span>
                </div>
                <div
                  onDragOver={(event) => { if (draggingDealId === null) return; event.preventDefault(); setDragOverStage(stage.key); }}
                  onDragLeave={() => setDragOverStage((current) => current === stage.key ? null : current)}
                  onDrop={(event) => { event.preventDefault(); const id = Number(event.dataTransfer.getData('text/plain')) || draggingDealId; setDraggingDealId(null); setDragOverStage(null); if (id) moveDeal.mutate({ id, stage: stage.key }); }}
                  className={`min-h-[120px] space-y-2 rounded-2xl p-2 transition ${dragOverStage === stage.key ? 'bg-brand-50 ring-2 ring-brand-300' : 'bg-slate-100/60'}`}
                >
                  {stageDeals.length === 0 ? <p className="py-8 text-center text-xs text-slate-500">Sin oportunidades</p> : stageDeals.map((deal) => {
                    const stalled = isStalled(deal);
                    return (
                      <article key={deal.id} onClick={() => setDealModal({ deal, mode: 'view' })} className={`group cursor-pointer space-y-2 rounded-2xl border bg-white p-3.5 shadow-2xs transition hover:border-slate-300 hover:shadow-sm ${stalled ? 'border-amber-200' : 'border-slate-200/70'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-1">
                            <span draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(deal.id)); setDraggingDealId(deal.id); }} onDragEnd={() => { setDraggingDealId(null); setDragOverStage(null); }} onClick={(event) => event.stopPropagation()} className="-ml-1 mt-0.5 cursor-grab rounded p-0.5 text-slate-300 opacity-0 transition hover:text-slate-500 group-hover:opacity-100" title="Arrastrar etapa"><GripVertical className="h-3.5 w-3.5" /></span>
                            <h3 className="min-w-0 text-sm font-semibold leading-snug text-slate-800">{deal.title}</h3>
                          </div>
                          <div className="flex flex-shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                            {deal.contactEmail && <a href={`mailto:${deal.contactEmail}`} onClick={(event) => event.stopPropagation()} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" title={`Email ${deal.contactEmail}`}><Mail className="h-3.5 w-3.5" /></a>}
                            {(deal.contactPhone || deal.companyPhone) && <a href={`tel:${deal.contactPhone || deal.companyPhone}`} onClick={(event) => event.stopPropagation()} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" title="Llamar"><Phone className="h-3.5 w-3.5" /></a>}
                            {deal.stage === 'ganado' && !deal.convertedProjectId && <button type="button" onClick={(event) => { event.stopPropagation(); convertDeal.mutate(deal.id); }} disabled={convertDeal.isPending} className="rounded-full p-1.5 text-emerald-600 transition hover:bg-emerald-50 disabled:opacity-50" title="Convertir en proyecto"><ArrowRight className="h-3.5 w-3.5" /></button>}
                            <button type="button" onClick={(event) => { event.stopPropagation(); setDealModal({ deal, mode: 'edit' }); }} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" title="Editar"><Pencil className="h-3.5 w-3.5" /></button>
                            <button type="button" onClick={(event) => { event.stopPropagation(); setActivityModal({ deal }); }} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" title="Registrar actividad"><MessageSquare className="h-3.5 w-3.5" /></button>
                            <Link to={`/quotes/new?deal_id=${deal.id}`} onClick={(event) => event.stopPropagation()} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" title="Crear propuesta"><FilePlus className="h-3.5 w-3.5" /></Link>
                          </div>
                        </div>
                        {(deal.company || deal.contact) && <p className="truncate text-xs text-slate-500">{deal.company}{deal.company && deal.contact ? ' · ' : ''}{deal.contact}</p>}
                        <div className="flex items-center justify-between gap-2 pt-0.5"><span className="text-xs font-semibold text-slate-800">{formatMoney(deal.value, deal.currency)}</span>{deal.expectedClose && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Calendar className="h-3 w-3" />{formatDate(deal.expectedClose)}</span>}</div>
                        {stalled && <p className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700"><AlertTriangle className="h-3 w-3" /> {daysSince(deal.lastActivityAt ?? deal.updatedAt ?? deal.createdAt)} días sin actividad</p>}
                        {deal.nextActivityTitle ? <p className="inline-flex items-center gap-1 truncate text-xs font-medium text-brand-700"><Calendar className="h-3 w-3" /> {deal.nextActivityTitle}</p> : isOpenDeal(deal) ? <button type="button" onClick={(event) => { event.stopPropagation(); setActivityModal({ deal }); }} className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-brand-600"><Plus className="h-3 w-3" /> Añadir próxima acción</button> : null}
                        {deal.quotesCount > 0 && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700"><FileText className="h-3 w-3" />{deal.quotesCount} propuesta(s){deal.latestQuoteStatus ? ` · ${deal.latestQuoteStatus}` : ''}</span>}
                        {deal.convertedProjectId && <Link to={`/projects/${deal.convertedProjectId}`} onClick={(event) => event.stopPropagation()} className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><FolderOpen className="h-3 w-3" />{deal.convertedProject || 'Proyecto'}</Link>}
                        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                          <Select value={deal.stage} disabled={moveDeal.isPending} onClick={(event) => event.stopPropagation()} onChange={(event) => moveDeal.mutate({ id: deal.id, stage: event.target.value })} className="h-8 text-xs">{data.stages.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</Select>
                          <span className="max-w-[110px] truncate text-xs text-slate-500">{deal.owner || 'Sin responsable'}</span>
                        </div>
                      </article>
                    );
                  })}
                  <button type="button" onClick={() => setDealModal({ deal: null, mode: 'create', stage: stage.key })} className="flex h-8 w-full items-center justify-center gap-1 rounded-full text-xs font-medium text-slate-500 transition hover:bg-white hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><Plus className="h-3 w-3" /> Nueva oportunidad</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'pipeline' && view === 'list' && (
        <Card className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs text-slate-600">
              <thead className="border-b border-slate-100 text-xs text-slate-500"><tr><th className="font-medium px-5 py-3">Oportunidad</th><th className="font-medium px-3 py-3">Empresa</th><th className="font-medium px-3 py-3">Etapa</th><th className="font-medium px-3 py-3 text-right">Importe</th><th className="font-medium px-3 py-3">Cierre</th><th className="font-medium px-3 py-3">Próxima acción</th><th className="font-medium px-3 py-3">Responsable</th><th className="font-medium px-5 py-3 text-right"></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDeals.map((deal) => <tr key={deal.id} onClick={() => setDealModal({ deal, mode: 'view' })} className="cursor-pointer transition hover:bg-slate-50/60"><td className="px-5 py-3"><p className="font-semibold text-slate-800">{deal.title}</p>{deal.contact && <p className="text-xs text-slate-500">{deal.contact}</p>}</td><td className="px-3 py-3 text-xs text-slate-500">{deal.company || '—'}</td><td className="px-3 py-3"><Pill tone={STAGE_META[deal.stage]?.tone ?? 'slate'}>{data.stages.find((stage) => stage.key === deal.stage)?.label ?? deal.stage}</Pill></td><td className="px-3 py-3 text-right font-semibold text-slate-800">{formatMoney(deal.value, deal.currency)}</td><td className="px-3 py-3 text-xs text-slate-500">{deal.expectedClose ? formatDate(deal.expectedClose) : '—'}</td><td className="px-3 py-3 max-w-[180px] truncate text-xs">{deal.nextActivityTitle || <span className="text-slate-300">Sin próxima acción</span>}</td><td className="px-3 py-3 text-xs text-slate-500">{deal.owner || '—'}</td><td className="px-5 py-3 text-right"><button type="button" onClick={(event) => { event.stopPropagation(); setDealModal({ deal, mode: 'edit' }); }} className="rounded p-1 text-slate-400 hover:text-brand-600"><Pencil className="h-3.5 w-3.5" /></button></td></tr>)}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-slate-100 md:hidden">
            {filteredDeals.map((deal) => <button key={deal.id} type="button" onClick={() => setDealModal({ deal, mode: 'view' })} className="block w-full space-y-2 p-4 text-left"><div className="flex items-start justify-between gap-2"><p className="text-sm font-semibold text-slate-900">{deal.title}</p><Pill tone={STAGE_META[deal.stage]?.tone ?? 'slate'}>{data.stages.find((stage) => stage.key === deal.stage)?.label ?? deal.stage}</Pill></div><p className="text-xs text-slate-500">{deal.company || 'Sin empresa'} · {deal.owner || 'Sin responsable'}</p><div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-900">{formatMoney(deal.value, deal.currency)}</span><span className="text-xs text-slate-500">{deal.nextActivityTitle || 'Sin próxima acción'}</span></div></button>)}
          </div>
          {filteredDeals.length === 0 && <EmptyState title="Sin oportunidades" description="Ajusta los filtros o crea una nueva." action={<button type="button" onClick={() => setDealModal({ deal: null, mode: 'create' })} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Nueva oportunidad</button>} />}
        </Card>
      )}

      {tab === 'pipeline' && view === 'forecast' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="p-5"><h2 className="text-sm font-semibold text-slate-900">Previsión por etapa</h2><p className="mt-0.5 text-xs text-slate-500">Valor abierto y ponderado según probabilidad</p><div className="mt-4 space-y-2">{data.stages.filter((stage) => stage.key !== 'perdido').map((stage) => { const stageDeals = filteredDeals.filter((deal) => deal.stage === stage.key); const total = stageDeals.reduce<Record<string, number>>((totals, deal) => { totals[deal.currency] = (totals[deal.currency] ?? 0) + deal.value; return totals; }, {}); const weighted = stageDeals.reduce<Record<string, number>>((totals, deal) => { totals[deal.currency] = (totals[deal.currency] ?? 0) + deal.value * (STAGE_PROBABILITY[stage.key] ?? 0) / 100; return totals; }, {}); return <div key={stage.key} className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-3 py-2"><div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${STAGE_META[stage.key]?.dot}`} /><span className="text-xs font-medium text-slate-900">{stage.label}</span><span className="rounded-full bg-white px-1.5 text-[10px] font-semibold text-slate-500">{stageDeals.length}</span></div><div className="text-right"><p className="text-xs font-semibold text-slate-800">{formatTotals(total)}</p><p className="text-xs text-slate-500">Ponderado {formatTotals(weighted)}</p></div></div>; })}</div></Card>
          <Card className="p-5"><h2 className="text-sm font-semibold text-slate-900">Equipo y origen</h2><p className="mt-0.5 text-xs text-slate-500">Pipeline abierto por responsable y origen</p><div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"><ForecastList title="Por responsable" rows={forecastByOwner} /><ForecastList title="Por origen" rows={forecastBySource} /></div></Card>
        </div>
      )}

      {tab === 'companies' && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4"><h2 className="text-sm font-semibold text-slate-900">Empresas</h2><button type="button" onClick={() => setCompanyModal({ company: null })} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-7 px-2.5 text-xs"><Plus className="h-3 w-3" /> Nueva</button></div>
          {companies.length === 0 ? <EmptyState title="Aún no hay empresas" description="Crea la primera para empezar." action={<button type="button" onClick={() => setCompanyModal({ company: null })} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Crear empresa</button>} /> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-500"><tr><th className="font-medium px-5 py-3">Empresa</th><th className="font-medium hidden px-3 py-3 md:table-cell">Sector</th><th className="font-medium px-3 py-3">Contactos</th><th className="font-medium px-3 py-3">Oportunidades</th><th className="font-medium hidden px-3 py-3 lg:table-cell">Valor abierto</th><th className="font-medium px-5 py-3 text-right"></th></tr></thead><tbody className="divide-y divide-slate-100">{companies.map((company) => <tr key={company.id} className="hover:bg-slate-50/60"><td className="px-5 py-3"><Link to={`/crm/companies/${company.id}`} className="font-medium text-slate-800 hover:text-brand-700">{company.name}</Link>{company.email && <p className="text-xs text-slate-500">{company.email}</p>}<p className="mt-0.5 text-xs text-slate-500">{company.projects} proyectos · {company.quotes} propuestas</p></td><td className="hidden px-3 py-3 text-xs text-slate-500 md:table-cell">{company.industry || '—'}</td><td className="px-3 py-3 text-xs text-slate-600">{company.contacts}</td><td className="px-3 py-3 text-xs text-slate-600">{company.deals}</td><td className="hidden px-3 py-3 text-xs font-medium text-slate-900 lg:table-cell">{formatMoney(company.openValue)}</td><td className="px-5 py-3 text-right"><div className="inline-flex gap-1"><Link to={`/crm/companies/${company.id}`} className="rounded p-1 text-slate-400 hover:text-brand-600" title="Historial comercial"><History className="h-3.5 w-3.5" /></Link><button type="button" onClick={() => setCompanyModal({ company })} className="rounded p-1 text-slate-400 hover:text-brand-600" title="Editar"><Pencil className="h-3.5 w-3.5" /></button><button type="button" onClick={() => { setActivityModal({ company }); }} className="rounded p-1 text-slate-400 hover:text-brand-600" title="Registrar actividad"><MessageSquare className="h-3.5 w-3.5" /></button></div></td></tr>)}</tbody></table></div>}
        </Card>
      )}

      {tab === 'contacts' && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4"><h2 className="text-sm font-semibold text-slate-900">Contactos</h2><button type="button" onClick={() => setContactModal({ contact: null })} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-7 px-2.5 text-xs"><Plus className="h-3 w-3" /> Nuevo</button></div>
          {contacts.length === 0 ? <EmptyState title="Aún no hay contactos" description="Crea el primer contacto." action={<button type="button" onClick={() => setContactModal({ contact: null })} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Crear contacto</button>} /> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-500"><tr><th className="font-medium px-5 py-3">Contacto</th><th className="font-medium hidden px-3 py-3 md:table-cell">Empresa</th><th className="font-medium hidden px-3 py-3 lg:table-cell">Puesto</th><th className="font-medium px-5 py-3 text-right"></th></tr></thead><tbody className="divide-y divide-slate-100">{contacts.map((contact) => <tr key={contact.id} className="hover:bg-slate-50/60"><td className="px-5 py-3"><p className="font-semibold text-slate-800">{contact.name}</p>{contact.email && <p className="text-xs text-slate-500">{contact.email}</p>}</td><td className="hidden px-3 py-3 text-xs text-slate-500 md:table-cell">{contact.company || '—'}</td><td className="hidden px-3 py-3 text-xs text-slate-500 lg:table-cell">{contact.role || '—'}</td><td className="px-5 py-3 text-right"><div className="inline-flex gap-1"><button type="button" onClick={() => setContactModal({ contact })} className="rounded p-1 text-slate-400 hover:text-brand-600" title="Editar"><Pencil className="h-3.5 w-3.5" /></button><button type="button" onClick={() => setActivityModal({ contact })} className="rounded p-1 text-slate-400 hover:text-brand-600" title="Registrar actividad"><MessageSquare className="h-3.5 w-3.5" /></button></div></td></tr>)}</tbody></table></div>}
        </Card>
      )}

      {tab === 'activities' && (
        <div className="space-y-3">
          <div className="flex justify-end"><button type="button" onClick={() => setActivityModal({})} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><Plus className="h-3.5 w-3.5" /> Registrar actividad</button></div>
          {activities.length === 0 ? <Card><EmptyState title="Sin actividades" description="Registra llamadas, reuniones o notas." action={<button type="button" onClick={() => setActivityModal({})} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Registrar actividad</button>} /></Card> : activities.map((activity) => {
            const Icon = ACTIVITY_ICONS[activity.type] ?? MessageSquare;
            return <Card key={activity.id} className="flex items-start gap-3 p-4"><span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Icon className="h-4 w-4" /></span><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-slate-800">{activity.subject}</p><p className="text-xs text-slate-500">{activity.dealTitle || activity.companyName || activity.contactName || 'General'}{activity.user ? ` · ${activity.user}` : ''}{activity.dueAt ? ` · ${formatActivityDate(activity.dueAt)}` : ''}</p>{activity.notes && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{activity.notes}</p>}</div><button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar actividad', description: activity.subject, confirmLabel: 'Eliminar', tone: 'danger' })) deleteActivity.mutate(activity.id); }} className="rounded p-1 text-slate-300 hover:text-rose-600" title="Eliminar"><Trash2 className="h-3.5 w-3.5" /></button></Card>;
          })}
        </div>
      )}

      {dealModal && <DealModal key={`${dealModal.mode}-${dealModal.deal?.id ?? 'new'}-${dealModal.stage ?? ''}`} initialDeal={dealModal.deal} initialMode={dealModal.mode} defaultStage={dealModal.stage} defaultCompanyId={dealModal.companyId} crm={data} onClose={() => setDealModal(null)} onChanged={refresh} onActivity={(deal) => { setDealModal(null); setActivityModal({ deal }); }} onDeleteActivity={(id) => deleteActivity.mutate(id)} />}
      {companyModal && <CompanyModal initialCompany={companyModal.company} onClose={() => setCompanyModal(null)} onChanged={refresh} />}
      {contactModal && <ContactModal initialContact={contactModal.contact} companies={data.companies} onClose={() => setContactModal(null)} onChanged={refresh} />}
      {activityModal && <ActivityModal crm={data} defaults={activityModal} onClose={() => setActivityModal(null)} onChanged={refresh} />}
    </div>
  );
}

function ForecastList({ title, rows }: { title: string; rows: Array<{ name: string; count: number; totals: Record<string, number> }> }) {
  return (
    <div>
      <p className="mb-2 text-xs font-medium text-slate-500">{title}</p>
      <div className="space-y-1.5">
        {rows.length === 0 && <p className="text-xs text-slate-500">Sin datos.</p>}
        {rows.map((row) => <div key={row.name} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5"><span className="truncate text-xs font-medium text-slate-600">{row.name} <span className="text-slate-400">({row.count})</span></span><span className="flex-shrink-0 text-xs font-medium text-slate-900">{formatTotals(row.totals)}</span></div>)}
      </div>
    </div>
  );
}

function FilterIcon() {
  return <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M7 12h10M10 18h4" strokeLinecap="round" /></svg>;
}
