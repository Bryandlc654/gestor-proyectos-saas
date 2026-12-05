import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Ban, Banknote, CheckCircle2, ChevronLeft, ChevronRight, Clock, Download, Eye, FileText, History, Paperclip, Pencil, Plus, Receipt, RotateCcw, Search, Trash2, Wallet, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { ExportButton } from '../../components/ExportButton';
import { Callout, CleanButton, cleanButtonClass, CleanCard as Card, CleanInput as Input, CleanModal, FieldLabel, IconButton, Pill, SearchField, type PillTone } from '../../components/clean';
import { LoadingButton, Modal, useConfirm, useToast } from '../../components/feedback';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { apiGet, apiPost, apiPostRoot, apiUploadRoot } from '../../lib/api';
import { formatDate, formatMoney, formatTotals } from '../../lib/format';
import type { BillingData } from '../../types';

type Invoice = BillingData['invoices'][number];

const STATUS_TONES: Record<string, PillTone> = {
  pagada: 'emerald',
  parcial: 'sky',
  pendiente: 'amber',
  anulada: 'rose',
};

const STATUS_LABELS: Record<string, string> = {
  pagada: 'Cobrada',
  parcial: 'Parcial',
  pendiente: 'Pendiente',
  anulada: 'Anulada',
};

const PAYMENT_METHODS = ['Transferencia', 'Efectivo', 'Tarjeta', 'Cheque', 'Otro'];

interface InvoiceDocument {
  id: number;
  name: string;
  size_formatted?: string;
  created_at?: string;
  download_url: string;
}

function invoiceCurrency(invoice: Invoice): string {
  return invoice.currency || invoice.projectCurrency || 'USD';
}

function todayIso(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDaysIso(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function statusOf(invoice: Invoice): string {
  return invoice.displayStatus ?? (invoice.status === 'pagada' ? 'pagada' : invoice.paid > 0 ? 'parcial' : invoice.status);
}

export function BillingPage() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [status, setStatus] = useState(() => searchParams.get('status') ?? 'todas');
  const [search, setSearch] = useState(() => searchParams.get('search') ?? '');
  const [projectId, setProjectId] = useState(() => searchParams.get('project_id') ?? '');
  const [page, setPage] = useState(() => Number(searchParams.get('page') ?? 1) || 1);

  const [showCreate, setShowCreate] = useState(false);
  const [createDirty, setCreateDirty] = useState(false);
  const [createForm, setCreateForm] = useState({
    projectId: '',
    client: '',
    number: '',
    amount: '',
    currency: 'USD',
    concept: '',
    dueDate: '',
    status: 'pendiente',
    notes: '',
  });

  const [detailId, setDetailId] = useState<number | null>(null);
  const [docError, setDocError] = useState('');
  const [paymentInvoice, setPaymentInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [editCurrency, setEditCurrency] = useState('USD');
  const [editDirty, setEditDirty] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['billing', status, search, projectId, page],
    queryFn: () => apiGet<BillingData>('billing.php', { status, search, project_id: projectId, page }),
  });

  useEffect(() => {
    const next = new URLSearchParams();
    if (status !== 'todas') next.set('status', status);
    if (search !== '') next.set('search', search);
    if (projectId !== '') next.set('project_id', projectId);
    if (page > 1) next.set('page', String(page));
    setSearchParams(next, { replace: true });
  }, [page, projectId, search, setSearchParams, status]);

  useUnsavedChanges((showCreate && createDirty) || (editingInvoice !== null && editDirty), 'Tienes cambios sin guardar en la factura.');

  const detailInvoice = detailId !== null ? (data?.invoices.find((invoice) => invoice.id === detailId) ?? null) : null;

  const docsQuery = useQuery({
    queryKey: ['invoice-docs', detailInvoice?.id],
    enabled: detailInvoice !== null && detailInvoice.projectId !== null,
    queryFn: () => apiPostRoot<{ success: boolean; documents: InvoiceDocument[] }>('/api/invoices.php', {
      action: 'documents_list',
      invoice_id: detailInvoice?.id ?? 0,
      project_id: detailInvoice?.projectId ?? 0,
    }),
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['billing'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['cash'] });
    void queryClient.invalidateQueries({ queryKey: ['finance'] });
    void queryClient.invalidateQueries({ queryKey: ['project'] });
    void queryClient.invalidateQueries({ queryKey: ['project-tabs'] });
    void queryClient.invalidateQueries({ queryKey: ['project-insights'] });
    void queryClient.invalidateQueries({ queryKey: ['invoice-docs'] });
  };

  const closeCreate = async () => {
    if (createDirty && !(await confirm({ title: 'Descartar factura', description: 'Se perderán los datos introducidos.', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', tone: 'danger' }))) return;
    setCreateDirty(false);
    setShowCreate(false);
  };

  const closeEdit = async () => {
    if (editDirty && !(await confirm({ title: 'Descartar cambios', description: 'Se perderán los cambios de la factura.', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', tone: 'danger' }))) return;
    setEditDirty(false);
    setEditingInvoice(null);
  };

  const openCreate = () => {
    setCreateForm({ projectId: '', client: '', number: '', amount: '', currency: 'USD', concept: '', dueDate: '', status: 'pendiente', notes: '' });
    setCreateDirty(false);
    setShowCreate(true);
  };

  const openPayment = (invoice: Invoice) => {
    setPaymentInvoice(invoice);
    setPayAmount(Math.max(0, invoice.balance).toFixed(2));
    setPayDate(todayIso());
  };

  const openDetail = (invoice: Invoice) => {
    setDocError('');
    setDetailId(invoice.id);
  };

  const createInvoice = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ success: boolean; number: string }>('billing.php', { action: 'create', ...body }),
    onSuccess: (result) => {
      setCreateDirty(false);
      setShowCreate(false);
      refreshAll();
      toast(`Factura ${result.number} creada.`);
    },
  });

  const updateInvoice = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ success: boolean }>('billing.php', { action: 'update', ...body }),
    onSuccess: () => { setEditDirty(false); setEditingInvoice(null); refreshAll(); toast('Factura actualizada.'); },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo actualizar la factura.', 'error'),
  });

  const setInvoiceStatus = useMutation({
    mutationFn: ({ invoiceId, nextStatus }: { invoiceId: number; nextStatus: string; silent?: boolean }) => apiPost<{ success: boolean }>('billing.php', { action: 'update_status', invoice_id: invoiceId, status: nextStatus }),
    onSuccess: (_result, variables) => {
      refreshAll();
      if (variables.silent) return;
      if (variables.nextStatus === 'anulada') {
        toast('Factura anulada.', 'info', {
          action: {
            label: 'Deshacer',
            onClick: () => setInvoiceStatus.mutate({ invoiceId: variables.invoiceId, nextStatus: 'reactivate', silent: true }),
          },
        });
      } else if (variables.nextStatus === 'reactivate') {
        toast('Factura reactivada.');
      } else if (variables.nextStatus === 'pagada') {
        toast('Factura marcada como cobrada.');
      } else if (variables.nextStatus === 'pendiente') {
        toast('Factura reabierta como pendiente.');
      } else {
        toast('Estado de la factura actualizado.');
      }
    },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo cambiar el estado.', 'error'),
  });

  const addInvoicePayment = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ success: boolean }>('billing.php', { action: 'add_invoice_payment', ...body }),
    onSuccess: () => { setPaymentInvoice(null); refreshAll(); toast('Cobro registrado.'); },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo registrar el cobro.', 'error'),
  });

  const deleteInvoicePayment = useMutation({
    mutationFn: (paymentId: number) => apiPost<{ success: boolean }>('billing.php', { action: 'delete_payment', payment_id: paymentId }),
    onSuccess: () => { refreshAll(); toast('Cobro eliminado y saldo recalculado.'); },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo eliminar el cobro.', 'error'),
  });

  const deleteInvoice = useMutation({
    mutationFn: (invoiceId: number) => apiPost<{ success: boolean }>('billing.php', { action: 'delete', invoice_id: invoiceId }),
    onSuccess: () => { setDetailId(null); refreshAll(); toast('Factura eliminada.'); },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo eliminar la factura.', 'error'),
  });

  const uploadDocument = useMutation({
    mutationFn: (file: File) => {
      const formData = new FormData();
      formData.set('action', 'document_upload');
      formData.set('invoice_id', String(detailInvoice?.id ?? 0));
      formData.set('project_id', String(detailInvoice?.projectId ?? 0));
      formData.set('file', file);
      return apiUploadRoot<{ success: boolean }>('/api/invoices.php', formData);
    },
    onSuccess: () => { setDocError(''); void queryClient.invalidateQueries({ queryKey: ['invoice-docs'] }); toast('Documento subido.'); },
    onError: (mutationError) => setDocError(mutationError instanceof Error ? mutationError.message : 'No se pudo subir el documento.'),
  });

  const deleteDocument = useMutation({
    mutationFn: (documentId: number) => apiPostRoot<{ success: boolean }>('/api/invoices.php', {
      action: 'document_delete',
      document_id: documentId,
      project_id: detailInvoice?.projectId ?? 0,
    }),
    onSuccess: () => { setDocError(''); void queryClient.invalidateQueries({ queryKey: ['invoice-docs'] }); toast('Documento eliminado.'); },
    onError: (mutationError) => setDocError(mutationError instanceof Error ? mutationError.message : 'No se pudo eliminar el documento.'),
  });

  const askStatus = async (invoice: Invoice, nextStatus: string, title: string, description: string) => {
    if (await confirm({ title, description, confirmLabel: title, tone: nextStatus === 'anulada' ? 'danger' : 'default' })) {
      setInvoiceStatus.mutate({ invoiceId: invoice.id, nextStatus });
    }
  };

  const askDelete = async (invoice: Invoice) => {
    if (await confirm({ title: 'Eliminar factura', description: `Se eliminará ${invoice.number} y sus documentos. Esta acción no se puede deshacer.`, confirmLabel: 'Eliminar', tone: 'danger' })) {
      deleteInvoice.mutate(invoice.id);
    }
  };

  if (isLoading) return <div className="space-y-6"><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-32 rounded-2xl" />)}</div><Skeleton className="h-80 rounded-2xl" /></div>;
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar la facturación.'} />;

  const filtered = search !== '' || status !== 'todas' || projectId !== '';
  const pagination = data.pagination;
  const resetFilters = () => { setSearch(''); setStatus('todas'); setProjectId(''); setPage(1); };
  const applyStatus = (nextStatus: string) => { setStatus(nextStatus); setPage(1); };
  const windowPages = Array.from(new Set([1, pagination.page - 1, pagination.page, pagination.page + 1, pagination.pages]))
    .filter((value) => value >= 1 && value <= pagination.pages)
    .sort((a, b) => a - b);
  const statsCards = [
    { key: 'todas', label: 'Total facturado', value: formatTotals(data.stats.total), hint: `${data.stats.countTotal} facturas emitidas`, icon: Receipt },
    { key: 'pagada', label: 'Cobrado', value: formatTotals(data.stats.paid), hint: `${data.stats.countPaid} cobradas · ${data.stats.effectiveness}% efectividad`, icon: CheckCircle2 },
    { key: 'pendiente', label: 'Por cobrar', value: formatTotals(data.stats.pending), hint: `${data.stats.countPending} pendientes`, icon: Clock },
    { key: 'vencida', label: 'Vencido', value: formatTotals(data.stats.overdue), hint: `${data.stats.countOverdue} facturas vencidas`, icon: AlertTriangle },
  ];

  const rowActions = (invoice: Invoice) => {
    const balance = Math.max(0, invoice.balance);
    const canCollect = invoice.status !== 'anulada' && balance > 0;
    return (
      <div className="inline-flex items-center justify-end gap-0.5">
        <IconButton label="Ver detalle" onClick={() => openDetail(invoice)}><Eye className="h-4 w-4" /></IconButton>
        {canCollect && <IconButton label="Registrar cobro" onClick={() => openPayment(invoice)}><Banknote className="h-4 w-4" /></IconButton>}
        <IconButton label="Editar" onClick={() => { setEditingInvoice(invoice); setEditCurrency(invoiceCurrency(invoice)); setEditDirty(false); }}><Pencil className="h-4 w-4" /></IconButton>
        {invoice.status === 'anulada' ? (
          <IconButton label="Reactivar" disabled={setInvoiceStatus.isPending} onClick={() => void askStatus(invoice, 'reactivate', 'Reactivar factura', 'Volverá a su estado según los cobros registrados y se restaurarán sus movimientos de caja.')}><RotateCcw className="h-4 w-4" /></IconButton>
        ) : (
          <IconButton label="Anular" disabled={setInvoiceStatus.isPending} onClick={() => void askStatus(invoice, 'anulada', 'Anular factura', 'Dejará de contar como pendiente y sus cobros se quitarán de caja.')}><Ban className="h-4 w-4" /></IconButton>
        )}
        <IconButton label="Eliminar" tone="danger" disabled={deleteInvoice.isPending} onClick={() => void askDelete(invoice)}><Trash2 className="h-4 w-4" /></IconButton>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Facturación</h1>
          <p className="mt-1 text-sm text-slate-500">Emite, cobra y controla todas tus facturas</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportButton url="/export.php?type=invoices&format=csv" format="csv" className={cleanButtonClass('secondary', 'sm')} title="Exportar facturas a CSV">CSV</ExportButton>
          <ExportButton url="/export.php?type=invoices&format=pdf" format="pdf" className={cleanButtonClass('secondary', 'sm')} title="Exportar facturas a PDF">PDF</ExportButton>
          <CleanButton icon={<Plus className="h-4 w-4" />} onClick={openCreate} aria-haspopup="dialog">Nueva factura</CleanButton>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {statsCards.map((card) => {
          const Icon = card.icon;
          const active = status === card.key;
          return (
            <button key={card.key} type="button" onClick={() => applyStatus(status === card.key && card.key !== 'todas' ? 'todas' : card.key)} aria-pressed={active} className="text-left">
              <Card className={`h-full p-4 transition sm:p-5 ${active ? 'ring-1 ring-inset ring-slate-900/10' : ''}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">{card.label}</span>
                  <span className={`flex h-8 w-8 items-center justify-center rounded-full ${active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'}`}><Icon className="h-4 w-4" /></span>
                </div>
                <p className="mt-2 text-lg font-semibold tracking-tight tabular-nums text-slate-900 sm:text-xl">{card.value}</p>
                <p className="mt-0.5 text-xs text-slate-500">{card.hint}</p>
              </Card>
            </button>
          );
        })}
      </div>

      <Card className="p-4">
        <div className="flex w-full flex-col gap-3 lg:flex-row lg:items-center">
          <SearchField value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder="Buscar por N° factura, cliente, concepto o proyecto" className="w-full lg:flex-1" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:items-center">
            <Select value={status} onChange={(event) => applyStatus(event.target.value)} aria-label="Filtrar por estado" className="h-9 rounded-full border-slate-200 bg-white lg:w-auto">
              <option value="todas">Todos los estados</option>
              <option value="pendiente">Pendientes</option>
              <option value="parcial">Parciales</option>
              <option value="vencida">Vencidas</option>
              <option value="pagada">Cobradas</option>
              <option value="anulada">Anuladas</option>
            </Select>
            <Select value={projectId} onChange={(event) => { setProjectId(event.target.value); setPage(1); }} aria-label="Filtrar por proyecto" className="h-9 truncate rounded-full border-slate-200 bg-white lg:max-w-[210px]">
              <option value="">Todos los proyectos</option>
              {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </Select>
          </div>
          {filtered && <CleanButton variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={resetFilters}>Limpiar</CleanButton>}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Facturas</h2>
            <Pill tone="slate"><span className="tabular-nums">{data.stats.countTotal}</span></Pill>
          </div>
          <span className="text-xs text-slate-500">Ordenadas por vencimiento y estado</span>
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm text-slate-600">
            <thead>
              <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">N° / Concepto</th>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3">Proyecto</th>
                <th className="px-4 py-3">Importe</th>
                <th className="px-4 py-3">Vencimiento</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.invoices.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">{filtered ? <Search className="h-5 w-5" /> : <Receipt className="h-5 w-5" />}</span>
                    <p className="text-sm font-medium text-slate-900">{filtered ? 'No hay facturas que coincidan' : 'Aún no hay facturas'}</p>
                    <p className="mt-1 text-xs text-slate-500">{filtered ? 'Prueba con otro estado, proyecto o término de búsqueda.' : 'Emite tu primera factura y registra sus cobros.'}</p>
                    {filtered ? <CleanButton variant="secondary" size="sm" className="mt-4" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={resetFilters}>Limpiar filtros</CleanButton> : <CleanButton size="sm" className="mt-4" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreate}>Nueva factura</CleanButton>}
                  </td>
                </tr>
              )}
              {data.invoices.map((invoice) => {
                const displayStatus = statusOf(invoice);
                const balance = Math.max(0, invoice.balance);
                const currency = invoiceCurrency(invoice);
                const progress = invoice.amount > 0 ? Math.min(100, Math.round((invoice.paid / invoice.amount) * 100)) : 0;
                return (
                  <tr key={invoice.id} className="transition hover:bg-slate-50/60">
                    <td className="min-w-[190px] px-4 py-3.5">
                      <button type="button" onClick={() => openDetail(invoice)} className="font-mono text-xs font-semibold text-brand-700 hover:underline">{invoice.number}</button>
                      <div className="mt-0.5 max-w-[240px] truncate font-medium text-slate-900">{invoice.concept}</div>
                    </td>
                    <td className="max-w-[170px] truncate px-4 py-3.5" title={invoice.client ?? ''}>{invoice.client || <span className="text-slate-300">—</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      {invoice.projectId ? <Link to={`/projects/${invoice.projectId}?tab=finanzas`} className="inline-flex max-w-[170px] items-center gap-1.5 font-medium text-slate-700 hover:text-brand-700"><span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: invoice.projectColor }} /><span className="truncate">{invoice.projectName}</span></Link> : <span className="inline-flex items-center gap-1.5 text-slate-400"><Wallet className="h-3.5 w-3.5" /> General</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <span className="font-semibold tabular-nums text-slate-900">{formatMoney(invoice.amount, currency)}</span>
                      {invoice.paid > 0 && <div className="mt-1 h-1 w-24 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress}%` }} /></div>}
                      {invoice.paid > 0 && <div className="mt-1 text-xs font-medium text-emerald-700">Cobrado {formatMoney(invoice.paid, currency)}</div>}
                      {balance > 0 && invoice.paid > 0 && <div className="text-xs text-slate-500">Saldo {formatMoney(balance, currency)}</div>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <span className="text-slate-500">{invoice.dueDate ? formatDate(invoice.dueDate) : '—'}</span>
                      {invoice.overdue && <div className="mt-1"><Pill tone="rose"><AlertTriangle className="h-3 w-3" />{invoice.daysOverdue}d vencida</Pill></div>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5"><Pill tone={STATUS_TONES[displayStatus] ?? 'slate'}>{STATUS_LABELS[displayStatus] ?? displayStatus}</Pill></td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">{rowActions(invoice)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-slate-100 md:hidden">
          {data.invoices.length === 0 && <p className="px-4 py-10 text-center text-xs text-slate-500">{filtered ? 'No hay facturas con estos filtros.' : 'Aún no hay facturas.'}</p>}
          {data.invoices.map((invoice) => {
            const displayStatus = statusOf(invoice);
            const balance = Math.max(0, invoice.balance);
            const currency = invoiceCurrency(invoice);
            return (
              <div key={invoice.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button type="button" onClick={() => openDetail(invoice)} className="truncate font-mono text-xs font-semibold text-brand-700">{invoice.number}</button>
                    <p className="mt-0.5 truncate text-sm font-medium text-slate-900">{invoice.concept}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{invoice.client || 'Sin cliente'}{invoice.projectName ? ` · ${invoice.projectName}` : ' · General'}</p>
                  </div>
                  <Pill tone={STATUS_TONES[displayStatus] ?? 'slate'}>{STATUS_LABELS[displayStatus] ?? displayStatus}</Pill>
                </div>
                <div className="flex items-end justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-2.5">
                  <div><p className="text-xs text-slate-500">Importe</p><p className="text-sm font-semibold tabular-nums text-slate-900">{formatMoney(invoice.amount, currency)}</p></div>
                  <div className="text-right text-xs text-slate-500">
                    <p>Cobrado <span className="font-semibold tabular-nums text-emerald-700">{formatMoney(invoice.paid, currency)}</span></p>
                    {balance > 0 && <p>Saldo <span className="font-semibold tabular-nums text-slate-700">{formatMoney(balance, currency)}</span></p>}
                    {invoice.dueDate && <p className={invoice.overdue ? 'font-medium text-rose-600' : ''}>{invoice.overdue ? `Vencida hace ${invoice.daysOverdue}d` : `Vence ${formatDate(invoice.dueDate)}`}</p>}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500">{invoice.payments.length} cobro{invoice.payments.length === 1 ? '' : 's'}</span>
                  <div className="flex items-center gap-1">
                    <IconButton label="Detalle" onClick={() => openDetail(invoice)}><Eye className="h-4 w-4" /></IconButton>
                    {invoice.status !== 'anulada' && balance > 0 && <CleanButton size="sm" icon={<Banknote className="h-3.5 w-3.5" />} onClick={() => openPayment(invoice)}>Cobrar</CleanButton>}
                    <IconButton label="Editar" onClick={() => { setEditingInvoice(invoice); setEditCurrency(currency); setEditDirty(false); }}><Pencil className="h-4 w-4" /></IconButton>
                    <IconButton label="Eliminar" tone="danger" disabled={deleteInvoice.isPending} onClick={() => void askDelete(invoice)}><Trash2 className="h-4 w-4" /></IconButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {pagination.pages > 1 && (
        <nav className="flex flex-col items-center justify-between gap-3 sm:flex-row" aria-label="Paginación">
          <p className="text-xs tabular-nums text-slate-500">Mostrando <strong className="text-slate-800">{(pagination.page - 1) * pagination.perPage + 1}–{Math.min(pagination.page * pagination.perPage, pagination.total)}</strong> de <strong className="text-slate-800">{pagination.total}</strong></p>
          <div className="flex items-center gap-0.5">
            <IconButton label="Página anterior" disabled={pagination.page <= 1} onClick={() => setPage(pagination.page - 1)}><ChevronLeft className="h-4 w-4" /></IconButton>
            {windowPages.map((value, index) => (
              <span key={value} className="flex items-center">
                {index > 0 && value - windowPages[index - 1] > 1 && <span className="px-1 text-xs text-slate-400">…</span>}
                <button
                  type="button"
                  onClick={() => setPage(value)}
                  aria-current={value === pagination.page ? 'page' : undefined}
                  className={`h-8 min-w-8 rounded-full px-2 text-xs font-medium tabular-nums transition ${value === pagination.page ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  {value}
                </button>
              </span>
            ))}
            <IconButton label="Página siguiente" disabled={pagination.page >= pagination.pages} onClick={() => setPage(pagination.page + 1)}><ChevronRight className="h-4 w-4" /></IconButton>
          </div>
        </nav>
      )}

      {showCreate && (
        <CleanModal
          open
          onClose={() => void closeCreate()}
          icon={<Receipt className="h-4 w-4" />}
          title="Emitir factura"
          description="Puedes asociarla a un proyecto o dejarla como cuenta general."
          footer={(
            <>
              <CleanButton variant="ghost" onClick={() => void closeCreate()}>Cancelar</CleanButton>
              <LoadingButton type="submit" form="billing-create-form" pending={createInvoice.isPending} pendingLabel="Emitiendo…" className={cleanButtonClass('primary', 'md')}>Emitir factura</LoadingButton>
            </>
          )}
        >
          <form id="billing-create-form" className="space-y-4" onChange={() => setCreateDirty(true)} onSubmit={(event) => {
            event.preventDefault();
            createInvoice.mutate({
              project_id: createForm.projectId,
              client_name: createForm.client,
              invoice_number: createForm.number,
              amount: createForm.amount,
              currency: createForm.currency,
              concept: createForm.concept,
              due_date: createForm.dueDate,
              status: createForm.status,
              notes: createForm.notes,
            });
          }}>
            <div>
              <FieldLabel htmlFor="billing-create-project">Proyecto</FieldLabel>
              <Select
                id="billing-create-project"
                value={createForm.projectId}
                onChange={(event) => {
                  const project = data.projects.find((item) => String(item.id) === event.target.value);
                  setCreateForm((current) => ({
                    ...current,
                    projectId: event.target.value,
                    currency: project?.currency || current.currency,
                    client: project?.client && current.client.trim() === '' ? project.client : current.client,
                    amount: project && project.budget > 0 && current.amount.trim() === '' ? project.budget.toFixed(2) : current.amount,
                  }));
                }}
                className="h-9 w-full text-sm"
              >
                <option value="">Sin proyecto · cuenta general</option>
                {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </Select>
            </div>

            <div>
              <FieldLabel htmlFor="billing-create-client">Cliente / Deudor</FieldLabel>
              <Input id="billing-create-client" value={createForm.client} onChange={(event) => setCreateForm({ ...createForm, client: event.target.value })} list="billing-clients" maxLength={150} placeholder="Elige un cliente o escribe uno nuevo" />
              <datalist id="billing-clients">{data.clients.map((client) => <option key={client} value={client} />)}</datalist>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="billing-create-number">N° de factura</FieldLabel>
                <Input id="billing-create-number" value={createForm.number} onChange={(event) => setCreateForm({ ...createForm, number: event.target.value })} maxLength={50} placeholder="Automático" className="font-mono" />
              </div>
              <div>
                <FieldLabel htmlFor="billing-create-amount">Monto *</FieldLabel>
                <Input id="billing-create-amount" inputMode="decimal" value={createForm.amount} onChange={(event) => setCreateForm({ ...createForm, amount: event.target.value })} type="number" step="0.01" min="0.01" required placeholder="0.00" className="tabular-nums font-semibold" />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="billing-create-currency">Moneda</FieldLabel>
                <Select id="billing-create-currency" value={createForm.currency} onChange={(event) => setCreateForm({ ...createForm, currency: event.target.value })} className="h-9 w-full font-mono text-sm">{data.currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}</Select>
              </div>
              <div>
                <FieldLabel htmlFor="billing-create-status">Estado inicial</FieldLabel>
                <Select id="billing-create-status" value={createForm.status} onChange={(event) => setCreateForm({ ...createForm, status: event.target.value })} className="h-9 w-full text-sm"><option value="pendiente">Pendiente de pago</option><option value="pagada">Cobrada</option></Select>
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="billing-create-concept">Concepto *</FieldLabel>
              <Input id="billing-create-concept" value={createForm.concept} onChange={(event) => setCreateForm({ ...createForm, concept: event.target.value })} required maxLength={255} placeholder="Ej: Anticipo 50% inicio de proyecto" />
            </div>

            <div>
              <FieldLabel htmlFor="billing-create-due">Fecha de vencimiento</FieldLabel>
              <Input id="billing-create-due" value={createForm.dueDate} onChange={(event) => setCreateForm({ ...createForm, dueDate: event.target.value })} type="date" />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[15, 30, 60].map((days) => (
                  <button key={days} type="button" onClick={() => setCreateForm({ ...createForm, dueDate: addDaysIso(days) })} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200">+{days} días</button>
                ))}
                {createForm.dueDate && <button type="button" onClick={() => setCreateForm({ ...createForm, dueDate: '' })} className="rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100">Sin vencimiento</button>}
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="billing-create-notes">Notas (opcional)</FieldLabel>
              <textarea id="billing-create-notes" value={createForm.notes} onChange={(event) => setCreateForm({ ...createForm, notes: event.target.value })} rows={2} maxLength={2000} placeholder="Método de pago, cuenta de transferencia o detalles..." className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" />
            </div>

            {createInvoice.isError && <ErrorState message={createInvoice.error instanceof Error ? createInvoice.error.message : 'No se pudo emitir la factura.'} />}
          </form>
        </CleanModal>
      )}

      {paymentInvoice && (
        <CleanModal
          open
          onClose={() => setPaymentInvoice(null)}
          icon={<Banknote className="h-4 w-4" />}
          title="Registrar cobro"
          description={`${paymentInvoice.number} · ${paymentInvoice.concept}`}
          size="md"
          footer={(
            <>
              <CleanButton variant="ghost" onClick={() => setPaymentInvoice(null)}>Cancelar</CleanButton>
              <LoadingButton type="submit" form="billing-payment-form" pending={addInvoicePayment.isPending} className={cleanButtonClass('primary', 'md')}>Guardar cobro</LoadingButton>
            </>
          )}
        >
          <form id="billing-payment-form" className="space-y-4" onSubmit={(event) => {
            event.preventDefault();
            addInvoicePayment.mutate({
              invoice_id: String(paymentInvoice.id),
              amount: payAmount,
              paid_at: payDate,
              method: (new FormData(event.currentTarget).get('method') as string) ?? 'Transferencia',
              notes: (new FormData(event.currentTarget).get('notes') as string) ?? '',
            });
          }}>
            <div className="space-y-1.5 rounded-2xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
              <div className="flex items-center justify-between"><span>Importe factura</span><span className="font-semibold tabular-nums text-slate-700">{formatMoney(paymentInvoice.amount, invoiceCurrency(paymentInvoice))}</span></div>
              <div className="flex items-center justify-between"><span>Cobrado</span><span className="font-semibold tabular-nums text-emerald-700">{formatMoney(paymentInvoice.paid, invoiceCurrency(paymentInvoice))}</span></div>
              <div className="flex items-center justify-between"><span>Saldo pendiente</span><span className="font-semibold tabular-nums text-slate-800">{formatMoney(Math.max(0, paymentInvoice.balance), invoiceCurrency(paymentInvoice))}</span></div>
            </div>

            <div>
              <FieldLabel htmlFor="billing-pay-amount">Importe a cobrar *</FieldLabel>
              <Input id="billing-pay-amount" inputMode="decimal" value={payAmount} onChange={(event) => setPayAmount(event.target.value)} type="number" required min="0.01" max={Math.max(0, paymentInvoice.balance)} step="0.01" className="tabular-nums font-semibold" />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[0.25, 0.5].map((factor) => (
                  <button key={factor} type="button" onClick={() => setPayAmount((Math.max(0, paymentInvoice.balance) * factor).toFixed(2))} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200">{factor * 100}%</button>
                ))}
                <button type="button" onClick={() => setPayAmount(Math.max(0, paymentInvoice.balance).toFixed(2))} className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100">Saldo total</button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="billing-pay-date">Fecha</FieldLabel>
                <Input id="billing-pay-date" value={payDate} onChange={(event) => setPayDate(event.target.value)} name="paid_at" type="date" required />
              </div>
              <div>
                <FieldLabel htmlFor="billing-pay-method">Método</FieldLabel>
                <Select id="billing-pay-method" name="method" defaultValue="Transferencia" className="h-9 w-full text-sm">{PAYMENT_METHODS.map((method) => <option key={method} value={method}>{method}</option>)}</Select>
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="billing-pay-notes">Notas</FieldLabel>
              <Input id="billing-pay-notes" name="notes" maxLength={255} placeholder="Ej: Primer pago acordado" />
            </div>

            {addInvoicePayment.isError && <ErrorState message={addInvoicePayment.error instanceof Error ? addInvoicePayment.error.message : 'No se pudo registrar el cobro.'} />}
          </form>
        </CleanModal>
      )}

      {editingInvoice && (
        <CleanModal
          open
          onClose={() => void closeEdit()}
          icon={<Pencil className="h-4 w-4" />}
          title="Editar factura"
          description={`${editingInvoice.number} · ${editingInvoice.concept}`}
          footer={(
            <>
              <CleanButton variant="ghost" onClick={() => void closeEdit()}>Cancelar</CleanButton>
              <LoadingButton type="submit" form="billing-edit-form" pending={updateInvoice.isPending} pendingLabel="Guardando…" className={cleanButtonClass('primary', 'md')}>Guardar cambios</LoadingButton>
            </>
          )}
        >
          <form id="billing-edit-form" className="space-y-4" onChange={() => setEditDirty(true)} onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const body: Record<string, string> = { invoice_id: String(editingInvoice.id) };
            form.forEach((value, key) => { body[key] = String(value); });
            updateInvoice.mutate(body);
          }}>
            {editingInvoice.paid > 0 && (
              <Callout tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
                Esta factura ya tiene cobros por <strong>{formatMoney(editingInvoice.paid, invoiceCurrency(editingInvoice))}</strong>. No puedes cambiar el proyecto ni la moneda, y el importe no puede ser menor que lo cobrado.
              </Callout>
            )}

            <div>
              <FieldLabel htmlFor="billing-edit-project">Proyecto</FieldLabel>
              {editingInvoice.paid > 0 && <input type="hidden" name="project_id" value={editingInvoice.projectId !== null ? String(editingInvoice.projectId) : ''} />}
              <Select
                id="billing-edit-project"
                name={editingInvoice.paid > 0 ? undefined : 'project_id'}
                defaultValue={editingInvoice.projectId !== null ? String(editingInvoice.projectId) : ''}
                disabled={editingInvoice.paid > 0}
                onChange={(event) => {
                  const project = data.projects.find((item) => String(item.id) === event.target.value);
                  if (project) setEditCurrency(project.currency || 'USD');
                }}
                className="h-9 w-full text-sm disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="">Sin proyecto (cuenta general)</option>
                {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </Select>
            </div>

            <div>
              <FieldLabel htmlFor="billing-edit-client">Cliente / Deudor</FieldLabel>
              <Input id="billing-edit-client" name="client_name" list="billing-edit-clients" maxLength={150} defaultValue={editingInvoice.client ?? ''} placeholder="Cliente o deudor" />
              <datalist id="billing-edit-clients">{data.clients.map((client) => <option key={client} value={client} />)}</datalist>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="billing-edit-number">N° Factura *</FieldLabel>
                <Input id="billing-edit-number" name="invoice_number" required maxLength={50} defaultValue={editingInvoice.number} className="font-mono" />
              </div>
              <div>
                <FieldLabel htmlFor="billing-edit-amount">Importe *</FieldLabel>
                <Input id="billing-edit-amount" inputMode="decimal" name="amount" type="number" required step="0.01" min={editingInvoice.paid > 0 ? editingInvoice.paid : 0.01} defaultValue={editingInvoice.amount.toFixed(2)} className="tabular-nums font-semibold" />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="billing-edit-currency">Moneda</FieldLabel>
                {editingInvoice.paid > 0 && <input type="hidden" name="currency" value={editingInvoice.currency || 'USD'} />}
                <Select id="billing-edit-currency" name={editingInvoice.paid > 0 ? undefined : 'currency'} value={editCurrency} onChange={(event) => setEditCurrency(event.target.value)} disabled={editingInvoice.paid > 0} className="h-9 w-full font-mono text-sm disabled:bg-slate-50 disabled:text-slate-500">
                  {data.currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="billing-edit-due">Vencimiento</FieldLabel>
                <Input id="billing-edit-due" name="due_date" type="date" defaultValue={editingInvoice.dueDate ?? ''} />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="billing-edit-concept">Concepto *</FieldLabel>
              <Input id="billing-edit-concept" name="concept" required maxLength={255} defaultValue={editingInvoice.concept} />
            </div>

            <div>
              <FieldLabel htmlFor="billing-edit-notes">Notas</FieldLabel>
              <textarea id="billing-edit-notes" name="notes" rows={3} maxLength={2000} defaultValue={editingInvoice.notes ?? ''} placeholder="Condiciones, referencia o detalles del cobro…" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" />
            </div>

            {updateInvoice.isError && <ErrorState message={updateInvoice.error instanceof Error ? updateInvoice.error.message : 'No se pudo actualizar la factura.'} />}
          </form>
        </CleanModal>
      )}

      {detailInvoice && (
        <Modal open onClose={() => setDetailId(null)} panelClassName="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xl">
          <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><Receipt className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-base font-semibold text-slate-900">{detailInvoice.concept}</h3>
                <Pill tone={STATUS_TONES[statusOf(detailInvoice)] ?? 'slate'}>{STATUS_LABELS[statusOf(detailInvoice)] ?? statusOf(detailInvoice)}</Pill>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500"><span className="font-mono">{detailInvoice.number}</span> · {detailInvoice.client || 'Sin cliente'}{detailInvoice.projectName ? ` · ${detailInvoice.projectName}` : ' · Cuenta general'}</p>
            </div>
            <IconButton label="Cerrar" onClick={() => setDetailId(null)}><X className="h-4 w-4" /></IconButton>
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
            {detailInvoice.overdue && (
              <Callout tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
                Vencida hace {detailInvoice.daysOverdue} día{detailInvoice.daysOverdue === 1 ? '' : 's'} ({detailInvoice.dueDate ? formatDate(detailInvoice.dueDate) : ''}).
              </Callout>
            )}

            <div className="grid grid-cols-3 divide-x divide-slate-100 rounded-2xl bg-slate-50 py-3.5 text-center">
              <div><p className="text-xs text-slate-500">Importe</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 sm:text-base">{formatMoney(detailInvoice.amount, invoiceCurrency(detailInvoice))}</p></div>
              <div><p className="text-xs text-slate-500">Cobrado</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-700 sm:text-base">{formatMoney(detailInvoice.paid, invoiceCurrency(detailInvoice))}</p></div>
              <div><p className="text-xs text-slate-500">Saldo</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 sm:text-base">{formatMoney(Math.max(0, detailInvoice.balance), invoiceCurrency(detailInvoice))}</p></div>
            </div>

            <div className="flex flex-wrap gap-2">
              {detailInvoice.status !== 'anulada' && detailInvoice.balance > 0 && (
                <CleanButton icon={<Banknote className="h-4 w-4" />} onClick={() => { setDetailId(null); openPayment(detailInvoice); }}>Registrar cobro</CleanButton>
              )}
              {detailInvoice.status === 'pendiente' && detailInvoice.balance > 0 && (
                <CleanButton variant="secondary" icon={<CheckCircle2 className="h-4 w-4" />} disabled={setInvoiceStatus.isPending} onClick={() => void askStatus(detailInvoice, 'pagada', 'Marcar como cobrada', 'Se registrará el cobro del saldo pendiente y se actualizará caja.')}>Marcar cobrada</CleanButton>
              )}
              <CleanButton variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => { setDetailId(null); setEditingInvoice(detailInvoice); setEditCurrency(invoiceCurrency(detailInvoice)); setEditDirty(false); }}>Editar</CleanButton>
              {detailInvoice.status === 'anulada' ? (
                <CleanButton variant="secondary" icon={<RotateCcw className="h-4 w-4" />} disabled={setInvoiceStatus.isPending} onClick={() => void askStatus(detailInvoice, 'reactivate', 'Reactivar factura', 'Volverá a su estado según los cobros registrados y se restaurarán sus movimientos de caja.')}>Reactivar</CleanButton>
              ) : (
                <CleanButton variant="danger-ghost" icon={<Ban className="h-4 w-4" />} disabled={setInvoiceStatus.isPending} onClick={() => void askStatus(detailInvoice, 'anulada', 'Anular factura', 'Dejará de contar como pendiente y sus cobros se quitarán de caja.')}>Anular</CleanButton>
              )}
              <CleanButton variant="danger-ghost" icon={<Trash2 className="h-4 w-4" />} disabled={deleteInvoice.isPending} onClick={() => void askDelete(detailInvoice)}>Eliminar</CleanButton>
            </div>

            {detailInvoice.notes && <div className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600"><p className="mb-1 text-xs font-medium text-slate-500">Notas</p>{detailInvoice.notes}</div>}

            <section>
              <div className="flex items-center justify-between gap-2">
                <h4 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900"><History className="h-4 w-4 text-slate-500" /> Historial de cobros</h4>
                <span className="text-xs tabular-nums text-slate-500">{detailInvoice.payments.length} registro{detailInvoice.payments.length === 1 ? '' : 's'}</span>
              </div>
              <div className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-100">
                {detailInvoice.payments.length === 0 && <p className="px-3 py-4 text-center text-xs text-slate-500">Aún no hay cobros registrados.</p>}
                {detailInvoice.payments.map((payment) => (
                  <div key={payment.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium tabular-nums text-slate-900">{formatMoney(payment.amount, payment.currency)}</p>
                      <p className="truncate text-xs text-slate-500">{formatDate(payment.paidAt)}{payment.method ? ` · ${payment.method}` : ''}{payment.user ? ` · ${payment.user}` : ''}</p>
                      {payment.notes && <p className="truncate text-xs text-slate-500">{payment.notes}</p>}
                    </div>
                    <IconButton label="Eliminar cobro" tone="danger" disabled={deleteInvoicePayment.isPending} onClick={async () => { if (await confirm({ title: 'Eliminar cobro', description: 'El saldo y el estado de la factura se recalcularán. También se quitará de caja.', confirmLabel: 'Eliminar', tone: 'danger' })) deleteInvoicePayment.mutate(payment.id); }}><Trash2 className="h-4 w-4" /></IconButton>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h4 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900"><Paperclip className="h-4 w-4 text-slate-500" /> Documentos</h4>
              <div className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-100">
                {docsQuery.isLoading && <p className="px-3 py-4 text-xs text-slate-500">Cargando documentos…</p>}
                {docsQuery.isError && <p className="px-3 py-4 text-xs text-rose-600">{docsQuery.error instanceof Error ? docsQuery.error.message : 'No se pudieron cargar los documentos.'}</p>}
                {docsQuery.data && (docsQuery.data.documents ?? []).length === 0 && <p className="px-3 py-4 text-center text-xs text-slate-500">Sin documentos todavía.</p>}
                {(docsQuery.data?.documents ?? []).map((doc) => (
                  <div key={doc.id} className="flex items-center gap-2 px-3 py-2.5">
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"><FileText className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-900">{doc.name}</p><p className="text-xs text-slate-500">{doc.size_formatted || ''}{doc.size_formatted && doc.created_at ? ' · ' : ''}{doc.created_at || ''}</p></div>
                    <a href={doc.download_url} className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label="Descargar documento" title="Descargar"><Download className="h-4 w-4" /></a>
                    <IconButton label="Eliminar documento" tone="danger" onClick={async () => { if (await confirm({ title: 'Eliminar documento', description: 'El archivo se quitará de esta factura.', confirmLabel: 'Eliminar', tone: 'danger' })) deleteDocument.mutate(doc.id); }}><Trash2 className="h-4 w-4" /></IconButton>
                  </div>
                ))}
              </div>
              {detailInvoice.projectId !== null ? (
                <form className="mt-2 space-y-2 border-t border-slate-100 pt-3" onSubmit={(event) => {
                  event.preventDefault();
                  const file = (event.currentTarget.elements.namedItem('file') as HTMLInputElement | null)?.files?.[0];
                  if (!file) { setDocError('Selecciona un archivo para subir.'); return; }
                  event.currentTarget.reset();
                  uploadDocument.mutate(file);
                }}>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input type="file" name="file" required className="block w-full flex-1 rounded-xl border border-slate-200 px-2 py-1.5 text-xs text-slate-500 file:mr-3 file:rounded-full file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200" />
                    <LoadingButton type="submit" pending={uploadDocument.isPending} className={cleanButtonClass('secondary', 'sm')}>Subir documento</LoadingButton>
                  </div>
                  {docError && <p className="text-xs text-rose-600">{docError}</p>}
                </form>
              ) : (
                <p className="mt-2 text-xs text-slate-500">Los documentos se guardan en la ficha del proyecto. Asocia la factura a un proyecto para adjuntar archivos.</p>
              )}
            </section>
          </div>
        </Modal>
      )}
    </div>
  );
}
