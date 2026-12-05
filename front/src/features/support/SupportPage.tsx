import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, ChevronDown, Image as ImageIcon, LifeBuoy, Mail, RotateCcw, Send } from 'lucide-react';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { Callout, CleanButton, CleanCard as Card, CleanInput as Input, FieldLabel, Pill, type PillTone } from '../../components/clean';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { useToast } from '../../components/feedback';
import { apiGet, apiPost, apiUploadRoot } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { SupportData } from '../../types';

const STATUS_META: Record<string, { label: string; tone: PillTone }> = {
  abierto: { label: 'Abierto', tone: 'amber' },
  en_proceso: { label: 'En proceso', tone: 'brand' },
  resuelto: { label: 'Resuelto', tone: 'emerald' },
};

const PRIORITY_LABELS: Record<string, string> = { baja: 'Baja', media: 'Media', alta: 'Alta' };

const CATEGORY_LABELS: Record<string, string> = {
  tecnico: 'Técnico',
  facturacion: 'Facturación',
  cuenta: 'Cuenta y acceso',
  otro: 'Otro',
};

const CATEGORY_OPTIONS = Object.entries(CATEGORY_LABELS);
const PRIORITY_OPTIONS = Object.entries(PRIORITY_LABELS);

const textareaClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15';

export function SupportPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [formKey, setFormKey] = useState(0);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('tecnico');
  const [priority, setPriority] = useState('media');
  const [message, setMessage] = useState('');
  const [fileError, setFileError] = useState('');
  const [notice, setNotice] = useState<{ message: string; warning: boolean } | null>(null);

  const { data, isLoading, error } = useQuery({ queryKey: ['support', page], queryFn: () => apiGet<SupportData>('support.php', { page }) });

  const createRequest = useMutation({
    mutationFn: (formData: FormData) => apiUploadRoot<{ success: boolean; mailSent: boolean; message: string }>('/api/app/support.php', formData),
    onSuccess: (result) => {
      setNotice({ message: result.message, warning: !result.mailSent });
      setSubject('');
      setMessage('');
      setCategory('tecnico');
      setPriority('media');
      setFileError('');
      setFormKey((value) => value + 1);
      void queryClient.invalidateQueries({ queryKey: ['support'] });
      toast(result.message, result.mailSent ? 'success' : 'info');
    },
  });

  const setRequestStatus = useMutation({
    mutationFn: ({ requestId, action }: { requestId: number; action: 'resolve' | 'reopen' }) => apiPost<{ success: boolean }>('support.php', { action, request_id: requestId }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['support'] }); toast('Solicitud actualizada.'); },
  });

  if (isLoading) return <div className="space-y-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-24" />)}</div>;
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar soporte.'} />;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const formData = new FormData(formElement);
    formData.set('action', 'create');
    createRequest.mutate(formData);
  };

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Soporte</h1>
        <p className="mt-1 text-sm text-slate-500">Contacto con el equipo de Vértice</p>
      </div>

      {createRequest.isError && (
        <ErrorState message={createRequest.error instanceof Error ? createRequest.error.message : 'No se pudo enviar la solicitud.'} />
      )}
      {notice && (
        <Callout
          tone={notice.warning ? 'amber' : 'emerald'}
          icon={notice.warning ? <AlertCircle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
        >
          {notice.message}
        </Callout>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="space-y-4 p-6 lg:col-span-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Nueva solicitud</h2>
            <p className="mt-1 text-xs text-slate-500">Cuéntanos qué necesitas y te responderemos por correo.</p>
          </div>

          <form key={formKey} className="space-y-4" onSubmit={submit}>
            <div>
              <FieldLabel htmlFor="support-subject">Asunto *</FieldLabel>
              <Input id="support-subject" value={subject} onChange={(event) => setSubject(event.target.value)} required maxLength={150} placeholder="Ej: No puedo acceder a mi cuenta" />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="support-category">Categoría</FieldLabel>
                <Select id="support-category" value={category} onChange={(event) => setCategory(event.target.value)} className="h-9 w-full rounded-xl text-sm">
                  {CATEGORY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="support-priority">Prioridad</FieldLabel>
                <Select id="support-priority" value={priority} onChange={(event) => setPriority(event.target.value)} className="h-9 w-full rounded-xl text-sm">
                  {PRIORITY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="support-message">Mensaje *</FieldLabel>
              <textarea id="support-message" value={message} onChange={(event) => setMessage(event.target.value)} rows={6} required minLength={10} maxLength={5000} placeholder="Describe el problema, qué intentaste y cualquier detalle que ayude a reproducirlo…" className={textareaClass} />
              <p className="mt-1 text-xs text-slate-500">Mínimo 10 caracteres · máximo 5000.</p>
            </div>

            <div>
              <FieldLabel htmlFor="support-image" hint="(opcional)">Imagen adjunta</FieldLabel>
              <input
                id="support-image"
                type="file"
                name="image"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => {
                  setFileError('');
                  const file = event.target.files?.[0];
                  if (file && file.size > 5 * 1024 * 1024) {
                    event.target.value = '';
                    setFileError('La imagen supera el límite de 5 MB.');
                  }
                }}
                className="block w-full cursor-pointer text-xs text-slate-500 file:mr-3 file:rounded-full file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200"
              />
              <p className="mt-1 text-xs text-slate-500">PNG, JPG, WEBP o GIF · máximo 5 MB.</p>
              {fileError && <p className="mt-1 text-xs text-rose-600">{fileError}</p>}
            </div>

            <div className="flex items-center justify-end pt-1">
              <CleanButton type="submit" icon={<Send className="h-4 w-4" />} disabled={createRequest.isPending}>
                Enviar solicitud
              </CleanButton>
            </div>
          </form>
        </Card>

        <aside className="space-y-4">
          <Card className="space-y-3 p-5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600"><LifeBuoy className="h-5 w-5" /></span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Soporte {data.brandName}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">Te ayudamos con la cuenta, el acceso, la facturación o cualquier duda de la plataforma.</p>
            </div>
            {data.supportEmail && (
              <a href={`mailto:${data.supportEmail}`} className="inline-flex items-center gap-2 text-xs font-medium text-brand-700 transition hover:text-brand-800">
                <Mail className="h-4 w-4" />
                {data.supportEmail}
              </a>
            )}
            <ul className="space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <li className="flex gap-2"><span className="text-slate-400">•</span> Incluye pasos para reproducir el problema.</li>
              <li className="flex gap-2"><span className="text-slate-400">•</span> Indica el proyecto o factura afectados.</li>
              <li className="flex gap-2"><span className="text-slate-400">•</span> Adjunta una imagen (máx. 5 MB) si ayuda a ver el problema.</li>
            </ul>
          </Card>

          <Card className="space-y-2 p-5 text-xs text-slate-500">
            <p className="flex justify-between"><span className="font-medium text-slate-700">Horario</span> <span className="tabular-nums">L–V · 9:00–18:00</span></p>
            <p className="flex justify-between"><span className="font-medium text-slate-700">Respuesta</span> <span className="tabular-nums">24–48 h laborables</span></p>
            <p className="flex justify-between"><span className="font-medium text-slate-700">Prioridad alta</span> Se atiende primero</p>
          </Card>
        </aside>
      </div>

      <section>
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Solicitudes recientes</h2>
            <span className="text-xs tabular-nums text-slate-500">{data.pagination.total} en total</span>
          </div>

          {data.requests.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><LifeBuoy className="h-5 w-5" /></span>
              <p className="mt-3 text-sm font-medium text-slate-900">Aún no has enviado solicitudes</p>
              <p className="mt-1 text-xs text-slate-500">Cuando envíes una, aparecerá aquí con su estado.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.requests.map((request) => {
                const status = STATUS_META[request.status] ?? STATUS_META.abierto;
                return (
                  <details key={request.id} className="group">
                    <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 transition hover:bg-slate-50/60">
                      <Pill tone={status.tone}>{status.label}</Pill>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">{request.subject}</p>
                        <p className="truncate text-xs tabular-nums text-slate-500">
                          {CATEGORY_LABELS[request.category] ?? CATEGORY_LABELS.otro} · Prioridad {PRIORITY_LABELS[request.priority] ?? 'Media'} · {formatDate(request.createdAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          {request.user ? ` · ${request.user}` : ''}
                        </p>
                      </div>
                      {request.imagePath && <ImageIcon className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-label="Incluye imagen adjunta" />}
                      <ChevronDown className="h-4 w-4 flex-shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
                    </summary>

                    <div className="space-y-4 px-5 pb-5">
                      <div className="whitespace-pre-line rounded-xl bg-slate-50 p-4 text-sm text-slate-600">{request.message}</div>
                      {request.imagePath && (
                        <a href={`/uploads/${request.imagePath}`} target="_blank" rel="noopener noreferrer" className="group/img inline-block" title="Abrir imagen en tamaño completo">
                          <img src={`/uploads/${request.imagePath}`} alt={`Imagen adjunta a la solicitud #${request.id}`} className="max-h-56 w-auto rounded-xl border border-slate-200 shadow-2xs transition group-hover/img:opacity-95" />
                        </a>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs tabular-nums text-slate-500">
                          Referencia #{request.id}
                          {request.contactEmail ? ` · ${request.contactEmail}` : ''}
                        </p>
                        <CleanButton
                          variant="secondary"
                          size="sm"
                          disabled={setRequestStatus.isPending}
                          icon={request.status === 'resuelto' ? <RotateCcw className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                          onClick={() => setRequestStatus.mutate({ requestId: request.id, action: request.status === 'resuelto' ? 'reopen' : 'resolve' })}
                        >
                          {request.status === 'resuelto' ? 'Reabrir' : 'Marcar resuelta'}
                        </CleanButton>
                      </div>
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </Card>
      </section>

      <PaginationControls pagination={data.pagination} onChange={setPage} />

      {setRequestStatus.isError && (
        <ErrorState message={setRequestStatus.error instanceof Error ? setRequestStatus.error.message : 'No se pudo actualizar la solicitud.'} />
      )}
    </div>
  );
}

function PaginationControls({
  pagination,
  onChange,
}: {
  pagination: SupportData['pagination'];
  onChange: (page: number) => void;
}) {
  if (pagination.pages <= 1) return null;

  const pages = Array.from(new Set([1, pagination.page - 1, pagination.page, pagination.page + 1, pagination.pages]))
    .filter((value) => value >= 1 && value <= pagination.pages)
    .sort((a, b) => a - b);

  return (
    <nav className="flex flex-col items-center justify-between gap-3 sm:flex-row" aria-label="Paginación">
      <p className="text-xs text-slate-500">Mostrando <strong className="font-medium tabular-nums text-slate-800">{(pagination.page - 1) * pagination.perPage + 1}–{Math.min(pagination.page * pagination.perPage, pagination.total)}</strong> de <strong className="font-medium tabular-nums text-slate-800">{pagination.total}</strong></p>
      <div className="flex items-center gap-1">
        {pagination.page > 1 && <CleanButton variant="ghost" size="sm" onClick={() => onChange(pagination.page - 1)} aria-label="Página anterior">←</CleanButton>}
        {pages.map((value, index) => (
          <span key={value} className="flex items-center gap-1">
            {index > 0 && value - pages[index - 1] > 1 && <span className="px-1.5 text-xs text-slate-400">…</span>}
            {value === pagination.page
              ? <span className="inline-flex h-8 items-center justify-center rounded-full bg-slate-900 px-3 text-xs font-medium tabular-nums text-white" aria-current="page">{value}</span>
              : <CleanButton variant="ghost" size="sm" onClick={() => onChange(value)} className="tabular-nums">{value}</CleanButton>}
          </span>
        ))}
        {pagination.page < pagination.pages && <CleanButton variant="ghost" size="sm" onClick={() => onChange(pagination.page + 1)} aria-label="Página siguiente">→</CleanButton>}
      </div>
    </nav>
  );
}
