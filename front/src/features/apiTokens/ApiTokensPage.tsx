import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Check, ChevronDown, Copy, KeyRound, Plus, RefreshCw, ShieldAlert, Webhook } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ErrorState, Skeleton } from '../../components/ui';
import { Callout, CheckRow, CleanButton, CleanCard, CleanInput, CleanModal, FieldLabel, Pill, Segmented, Switch, UnderlineTabs, cleanButtonClass, type PillTone, type TabItem } from '../../components/clean';
import { useConfirm, useToast } from '../../components/feedback';
import { apiGet, apiPost } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { ApiTokensData } from '../../types';

type Token = ApiTokensData['tokens'][number];
type TokenTab = 'active' | 'inactive';
type Expiry = '30' | '90' | '365' | '0';

const DATETIME: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' };

const DELIVERY_META: Record<string, { label: string; tone: PillTone }> = {
  delivered: { label: 'Entregado', tone: 'emerald' },
  pending: { label: 'Pendiente', tone: 'amber' },
  processing: { label: 'Procesando', tone: 'sky' },
  failed: { label: 'Fallido', tone: 'rose' },
};

const EXPIRY_OPTIONS: Array<{ key: Expiry; label: string }> = [
  { key: '30', label: '30 días' },
  { key: '90', label: '90 días' },
  { key: '365', label: '1 año' },
  { key: '0', label: 'Sin caducidad' },
];

const toggle = (list: string[], value: string): string[] => list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

export function ApiTokensPage() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<TokenTab>('active');
  const [expanded, setExpanded] = useState<number | null>(null);
  const [queueMessage, setQueueMessage] = useState('');

  const { data, isLoading, error } = useQuery({ queryKey: ['apiTokens'], queryFn: () => apiGet<ApiTokensData>('api-tokens.php') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['apiTokens'] });

  const revoke = useMutation({
    mutationFn: (tokenId: number) => apiPost<{ success: boolean }>('api-tokens.php', { action: 'revoke', token_id: tokenId }),
    onSuccess: () => { refresh(); toast('Token revocado.'); },
  });
  const retryDelivery = useMutation({
    mutationFn: (deliveryId: number) => apiPost<{ success: boolean }>('api-tokens.php', { action: 'retry_delivery', delivery_id: deliveryId }),
    onSuccess: () => { refresh(); toast('Entrega reenviada a la cola.'); },
  });
  const processQueue = useMutation({
    mutationFn: () => apiPost<{ success: boolean; message: string }>('api-tokens.php', { action: 'process_queue' }),
    onSuccess: (result) => { setQueueMessage(result.message); refresh(); toast(result.message); },
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar los tokens.'} />;

  const projectName = (id: number) => data.projects.find((project) => project.id === id)?.name ?? `#${id}`;
  const isActive = (token: Token) => !token.isRevoked && !token.isExpired;
  const activeTokens = data.tokens.filter(isActive);
  const inactiveTokens = data.tokens.filter((token) => !isActive(token));
  const tabs: Array<TabItem<TokenTab>> = [
    { key: 'active', label: 'Activos', count: activeTokens.length },
    { key: 'inactive', label: 'Revocados o caducados', count: inactiveTokens.length },
  ];
  const visible = tab === 'active' ? activeTokens : inactiveTokens;
  const mutationError = revoke.error ?? retryDelivery.error ?? processQueue.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Integraciones API</h1>
          <p className="mt-1 text-sm text-slate-500">Conecta sistemas externos con tus proyectos mediante tokens y webhooks.</p>
        </div>
        <div className="flex items-center gap-2">
          <a href="#docs" className={cleanButtonClass('secondary')}><BookOpen className="h-4 w-4" />Documentación</a>
          <CleanButton icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)} aria-haspopup="dialog">Nuevo token</CleanButton>
        </div>
      </div>

      <CleanCard>
        <div className="flex flex-col gap-3 px-5 pt-4 sm:flex-row sm:items-start sm:justify-between">
          <UnderlineTabs items={tabs} value={tab} onChange={setTab} className="flex-1" />
          <CleanButton variant="secondary" size="sm" icon={<RefreshCw className={`h-3.5 w-3.5 ${processQueue.isPending ? 'animate-spin' : ''}`} />} disabled={processQueue.isPending} onClick={() => processQueue.mutate()} title="Enviar ahora las entregas de webhook pendientes">Procesar cola</CleanButton>
        </div>
        {queueMessage && <div className="px-5 pt-4"><Callout tone="emerald">{queueMessage}</Callout></div>}

        {visible.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><KeyRound className="h-5 w-5" /></span>
            <p className="mt-3 text-sm font-medium text-slate-900">{tab === 'active' ? 'Aún no hay integraciones activas' : 'No hay tokens revocados ni caducados'}</p>
            {tab === 'active' && (
              <>
                <p className="mt-1 text-xs text-slate-500">Crea un token para que otro sistema pueda registrar tickets por API.</p>
                <CleanButton size="sm" className="mt-4" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>Nuevo token</CleanButton>
              </>
            )}
          </div>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
            {visible.map((token) => (
              <TokenRow
                key={token.id}
                token={token}
                data={data}
                projectName={projectName}
                expanded={expanded === token.id}
                onToggle={() => setExpanded((current) => current === token.id ? null : token.id)}
                onRevoke={async () => { if (await confirm({ title: `Revocar "${token.name}"`, description: 'Las integraciones que lo usen dejarán de funcionar de inmediato.', confirmLabel: 'Revocar', tone: 'danger' })) revoke.mutate(token.id); }}
                revoking={revoke.isPending}
                onRetry={(id) => retryDelivery.mutate(id)}
                retrying={retryDelivery.isPending}
              />
            ))}
          </ul>
        )}
      </CleanCard>

      {mutationError && <ErrorState message={mutationError instanceof Error ? mutationError.message : 'No se pudo completar la operación.'} />}

      <Docs appUrl={data.appUrl} />

      {creating && <NewTokenModal data={data} onClose={() => setCreating(false)} onCreated={refresh} />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Fila de token
// ------------------------------------------------------------------------------------------------

function TokenRow({ token, data, projectName, expanded, onToggle, onRevoke, revoking, onRetry, retrying }: {
  token: Token;
  data: ApiTokensData;
  projectName: (id: number) => string;
  expanded: boolean;
  onToggle: () => void;
  onRevoke: () => void;
  revoking: boolean;
  onRetry: (deliveryId: number) => void;
  retrying: boolean;
}) {
  const active = !token.isRevoked && !token.isExpired;
  const status: { label: string; tone: PillTone } = token.isRevoked ? { label: 'Revocado', tone: 'slate' } : token.isExpired ? { label: 'Caducado', tone: 'amber' } : { label: 'Activo', tone: 'emerald' };
  const webhookConfigured = Boolean(token.webhookUrl);
  const webhookReady = webhookConfigured && token.webhookActive && active;
  const meta = [
    `Proyectos: ${token.projects.length === 0 ? 'todos' : token.projects.map(projectName).join(', ')}`,
    `${token.rateLimit} peticiones/min`,
    `Último uso: ${token.lastUsedAt ? formatDate(token.lastUsedAt, DATETIME) : 'nunca'}`,
    token.expiresAt ? `Caduca ${formatDate(token.expiresAt)}` : 'Sin caducidad',
    ...(token.lastUsedIp ? [`IP ${token.lastUsedIp}`] : []),
  ];

  return (
    <li className={expanded ? 'bg-slate-50/40' : ''}>
      <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"><KeyRound className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium text-slate-900">{token.name}</h3>
            <Pill tone={status.tone}>{status.label}</Pill>
            <span className="font-mono text-xs text-slate-400">{token.prefix}••••••••</span>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">{meta.join(' · ')}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {token.scopes.map((scope) => <span key={scope} className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">{scope}</span>)}
            <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Webhook className="h-3.5 w-3.5" />
              {webhookConfigured ? <Pill tone={webhookReady ? 'emerald' : 'amber'}>{webhookReady ? 'Webhook activo' : 'Webhook inactivo'}</Pill> : 'Sin webhook'}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 lg:pt-0.5">
          <CleanButton variant="ghost" size="sm" onClick={onToggle} aria-expanded={expanded} icon={<ChevronDown className={`h-3.5 w-3.5 transition ${expanded ? 'rotate-180' : ''}`} />}>Webhook y entregas</CleanButton>
          {active && <CleanButton variant="danger-ghost" size="sm" disabled={revoking} onClick={onRevoke}>Revocar</CleanButton>}
        </div>
      </div>

      {expanded && (
        <div className="grid gap-6 border-t border-slate-100 px-5 py-5 lg:grid-cols-2 lg:pl-[68px]">
          <WebhookEditor key={`${token.id}-${token.webhookUrl ?? ''}-${token.webhookEvents.join(',')}-${token.webhookActive}`} token={token} events={data.webhookEvents} defaultActive={webhookReady} />
          <div className="space-y-5">
            <div>
              <p className="mb-1.5 text-xs font-medium text-slate-700">Secreto de firma</p>
              <code className="block select-all break-all rounded-xl bg-white px-3 py-2 font-mono text-[11px] text-slate-600 ring-1 ring-inset ring-slate-200/70">{token.webhookSecret}</code>
              <p className="mt-1.5 text-[11px] text-slate-500">Cabecera <code className="font-mono">X-Vertice-Signature: sha256=HMAC_SHA256(secreto, timestamp + "." + cuerpo)</code></p>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium text-slate-700">Últimas entregas</p>
              {token.deliveries.length === 0 ? (
                <p className="text-xs text-slate-400">Aún no se ha enviado ningún evento.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500">
                        <th scope="col" className="py-2 pr-2 font-medium">Evento</th>
                        <th scope="col" className="px-2 py-2 font-medium">Estado</th>
                        <th scope="col" className="px-2 py-2 font-medium">Intentos</th>
                        <th scope="col" className="px-2 py-2 font-medium">HTTP</th>
                        <th scope="col" className="px-2 py-2 font-medium">Fecha</th>
                        <th scope="col" className="py-2 pl-2"><span className="sr-only">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {token.deliveries.map((delivery) => {
                        const meta = DELIVERY_META[delivery.status] ?? DELIVERY_META.pending;
                        return (
                          <tr key={delivery.id}>
                            <td className="py-2 pr-2 font-mono text-slate-700">{delivery.eventType}</td>
                            <td className="px-2 py-2"><Pill tone={meta.tone}>{meta.label}</Pill></td>
                            <td className="px-2 py-2 tabular-nums text-slate-500">{delivery.attempts}</td>
                            <td className="px-2 py-2 tabular-nums text-slate-500">{delivery.responseCode ?? '—'}</td>
                            <td className="whitespace-nowrap px-2 py-2 tabular-nums text-slate-500" title={delivery.responseBody ?? ''}>{formatDate(delivery.lastAttemptAt ?? delivery.createdAt, DATETIME)}</td>
                            <td className="py-2 pl-2 text-right">
                              {(delivery.status === 'failed' || delivery.status === 'pending') && <CleanButton variant="ghost" size="sm" className="h-7 px-2" disabled={retrying} onClick={() => onRetry(delivery.id)}>Reintentar</CleanButton>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </li>
  );
}

function WebhookEditor({ token, events, defaultActive }: { token: Token; events: Record<string, string>; defaultActive: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [url, setUrl] = useState(token.webhookUrl ?? '');
  const [selected, setSelected] = useState<string[]>(token.webhookEvents);
  const [active, setActive] = useState(defaultActive);
  const save = useMutation({
    mutationFn: () => apiPost<{ success: boolean }>('api-tokens.php', {
      action: 'update_webhook',
      token_id: token.id,
      webhook_url: url,
      webhook_active: active ? 1 : 0,
      webhook_events: JSON.stringify(selected),
    }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['apiTokens'] }); toast('Webhook guardado.'); },
  });

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <div>
        <FieldLabel htmlFor={`webhook-${token.id}`}>URL del webhook</FieldLabel>
        <CleanInput id={`webhook-${token.id}`} type="url" maxLength={500} value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://tu-sistema.com/webhooks/vertice" />
      </div>
      <div>
        <FieldLabel>Eventos</FieldLabel>
        <div className="grid gap-0.5 sm:grid-cols-2">
          {Object.entries(events).map(([event, label]) => <CheckRow key={event} checked={selected.includes(event)} onChange={() => setSelected((current) => toggle(current, event))} title={label} detail={event} mono />)}
        </div>
      </div>
      <Switch checked={active} onChange={setActive} label="Webhook activo" description="Si lo desactivas, los eventos no se envían." />
      {save.isError && <ErrorState message={save.error instanceof Error ? save.error.message : 'No se pudo guardar el webhook.'} />}
      <CleanButton type="submit" size="sm" disabled={save.isPending}>{save.isPending ? 'Guardando…' : 'Guardar webhook'}</CleanButton>
    </form>
  );
}

// ------------------------------------------------------------------------------------------------
// Nuevo token (modal)
// ------------------------------------------------------------------------------------------------

function NewTokenModal({ data, onClose, onCreated }: { data: ApiTokensData; onClose: () => void; onCreated: () => void }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['projects:read', 'tickets:read', 'tickets:write']);
  const [projectIds, setProjectIds] = useState<number[]>([]);
  const [rateLimit, setRateLimit] = useState('60');
  const [expires, setExpires] = useState<Expiry>('365');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEvents, setWebhookEvents] = useState<string[]>(['ticket.status_changed']);
  const [webhookActive, setWebhookActive] = useState(true);
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [everCopied, setEverCopied] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  const create = useMutation({
    mutationFn: () => apiPost<{ success: boolean; token: string; record: { name: string } }>('api-tokens.php', {
      action: 'create',
      name,
      rate_limit: rateLimit,
      expires_in_days: expires,
      webhook_url: webhookUrl,
      webhook_active: webhookActive ? 1 : 0,
      scopes: JSON.stringify(scopes),
      project_ids: JSON.stringify(projectIds),
      webhook_events: JSON.stringify(webhookEvents),
    }),
    onSuccess: (result) => { setCreated({ token: result.token, name: result.record.name }); onCreated(); toast('Token creado. Cópialo ahora.'); },
  });

  // El error aparece al final del formulario: llevarlo a la vista.
  useEffect(() => {
    if (create.isError) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [create.isError, create.error]);

  const dirty = name.trim() !== '' || webhookUrl.trim() !== '';
  // El token solo se muestra una vez: avisar antes de cerrar sin copiarlo o con el formulario a medias.
  const close = async () => {
    if (created && !everCopied && !(await confirm({ title: 'Cerrar sin copiar el token', description: 'Por seguridad no se volverá a mostrar. Si lo pierdes, tendrás que revocarlo y crear otro.', confirmLabel: 'Cerrar', cancelLabel: 'Volver', tone: 'danger' }))) return;
    if (!created && dirty && !(await confirm({ title: 'Descartar el token', description: 'Se perderán los datos introducidos.', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', tone: 'danger' }))) return;
    onClose();
  };
  const copy = async () => {
    if (!created) return;
    try { await navigator.clipboard.writeText(created.token); } catch { /* portapapeles no disponible */ }
    setCopied(true);
    setEverCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  if (created) {
    return (
      <CleanModal open onClose={() => void close()} icon={<KeyRound className="h-4 w-4" />} title={`Token creado: ${created.name}`} description="Cópialo ahora y guárdalo en tu gestor de secretos." size="md" footer={<CleanButton onClick={() => void close()}>Listo</CleanButton>}>
        <Callout tone="amber" icon={<ShieldAlert className="h-4 w-4" />} title="Solo se muestra una vez">Si lo pierdes, revócalo y crea otro.</Callout>
        <div className="mt-4 flex gap-2">
          <CleanInput readOnly value={created.token} aria-label="Token" onFocus={(event) => event.currentTarget.select()} className="font-mono text-xs" data-autofocus />
          <CleanButton variant="secondary" icon={copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />} onClick={copy}>{copied ? 'Copiado' : 'Copiar'}</CleanButton>
        </div>
      </CleanModal>
    );
  }

  return (
    <CleanModal
      open
      onClose={() => void close()}
      icon={<KeyRound className="h-4 w-4" />}
      title="Nuevo token"
      description="Da a cada integración solo los permisos y proyectos que necesita."
      footer={(
        <>
          <CleanButton variant="ghost" onClick={() => void close()}>Cancelar</CleanButton>
          <CleanButton type="submit" form="new-token-form" disabled={create.isPending || name.trim().length < 3}>{create.isPending ? 'Creando…' : 'Crear token'}</CleanButton>
        </>
      )}
    >
      <form id="new-token-form" className="space-y-6" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <div>
              <FieldLabel htmlFor="token-name">Nombre de la integración</FieldLabel>
              <CleanInput id="token-name" value={name} onChange={(event) => setName(event.target.value)} required minLength={3} maxLength={80} placeholder="Sistema de tickets Zendesk" data-autofocus />
            </div>
            <div>
              <FieldLabel>Caducidad</FieldLabel>
              <Segmented label="Caducidad" options={EXPIRY_OPTIONS} value={expires} onChange={setExpires} className="flex w-full" />
            </div>
            <div>
              <FieldLabel htmlFor="token-rate" hint="Entre 10 y 600">Límite de peticiones por minuto</FieldLabel>
              <CleanInput id="token-rate" type="number" min={10} max={600} value={rateLimit} onChange={(event) => setRateLimit(event.target.value)} className="sm:max-w-[140px]" />
            </div>
          </div>
          <Section title="Permisos" hint={<>Para registrar tickets basta con <code className="font-mono">tickets:write</code>. Añade <code className="font-mono">projects:read</code> si el sistema necesita descubrir los IDs de proyecto.</>}>
            {Object.entries(data.scopes).map(([scope, label]) => <CheckRow key={scope} checked={scopes.includes(scope)} onChange={() => setScopes((current) => toggle(current, scope))} title={label} detail={scope} mono />)}
          </Section>
        </div>

        <div className="border-t border-slate-100 pt-5">
          <Section title="Proyectos permitidos" badge={projectIds.length > 0 ? `${projectIds.length} seleccionados` : 'Todos'} hint="Sin selección, el token accede a todos los proyectos de la agencia. Para más seguridad, elige solo los necesarios.">
            {data.projects.length === 0
              ? <p className="px-3 text-sm text-slate-500">Aún no hay proyectos.</p>
              : <div className="grid max-h-48 gap-0.5 overflow-y-auto sm:grid-cols-2">{data.projects.map((project) => <CheckRow key={project.id} checked={projectIds.includes(project.id)} onChange={() => setProjectIds((current) => current.includes(project.id) ? current.filter((id) => id !== project.id) : [...current, project.id])} title={project.name} />)}</div>}
          </Section>
        </div>

        <div className="space-y-4 border-t border-slate-100 pt-5">
          <div className="flex items-center gap-2"><Webhook className="h-4 w-4 text-slate-500" /><h3 className="text-sm font-semibold text-slate-900">Webhook saliente</h3><span className="text-xs text-slate-400">opcional</span></div>
          <div>
            <FieldLabel htmlFor="token-webhook">URL</FieldLabel>
            <CleanInput id="token-webhook" type="url" maxLength={500} value={webhookUrl} onChange={(event) => setWebhookUrl(event.target.value)} placeholder="https://tu-sistema.com/webhooks/vertice" />
            <p className="mt-1.5 text-xs text-slate-500">Vértice enviará eventos firmados a esta URL. El secreto de firma aparece al desplegar el token.</p>
          </div>
          {webhookUrl.trim() !== '' && (
            <>
              <div className="grid gap-0.5 sm:grid-cols-2">
                {Object.entries(data.webhookEvents).map(([event, label]) => <CheckRow key={event} checked={webhookEvents.includes(event)} onChange={() => setWebhookEvents((current) => toggle(current, event))} title={label} detail={event} mono />)}
              </div>
              <Switch checked={webhookActive} onChange={setWebhookActive} label="Webhook activo" />
            </>
          )}
        </div>

        {create.isError && <div ref={errorRef}><ErrorState message={create.error instanceof Error ? create.error.message : 'No se pudo crear el token.'} /></div>}
      </form>
    </CleanModal>
  );
}

function Section({ title, hint, badge, children }: { title: string; hint?: ReactNode; badge?: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-xs font-medium text-slate-700">{title}</span>
        {badge && <Pill tone="slate" className="px-2 py-0 text-[11px]">{badge}</Pill>}
      </div>
      <div className="space-y-0.5 rounded-2xl border border-slate-200/70 p-1.5">{children}</div>
      {hint && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Documentación
// ------------------------------------------------------------------------------------------------

const ENDPOINTS: Array<{ method: 'GET' | 'POST' | 'PATCH'; path: string; text: string }> = [
  { method: 'GET', path: '/api/v1/projects', text: 'Proyectos permitidos por el token.' },
  { method: 'GET', path: '/api/v1/tickets', text: 'Lista filtrable por proyecto, estado, prioridad y updated_since.' },
  { method: 'POST', path: '/api/v1/tickets', text: 'Crea un ticket.' },
  { method: 'GET', path: '/api/v1/tickets/{id}', text: 'Consulta un ticket concreto.' },
  { method: 'PATCH', path: '/api/v1/tickets/{id}', text: 'Actualiza estado, prioridad o URL externa.' },
];
const METHOD_TONE: Record<string, PillTone> = { GET: 'sky', POST: 'emerald', PATCH: 'amber' };

function CodeBlock({ label, children }: { label: string; children: string }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-slate-900">
      <p className="border-b border-white/10 px-4 py-2 text-[11px] font-medium text-slate-400">{label}</p>
      <pre className="overflow-x-auto px-4 py-3 font-mono text-xs leading-relaxed text-slate-100">{children}</pre>
    </div>
  );
}

function Docs({ appUrl }: { appUrl: string }) {
  return (
    <CleanCard className="scroll-mt-6">
      <section id="docs" className="space-y-6 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 text-slate-500"><BookOpen className="h-4 w-4" /></span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Cómo conectar un sistema externo</h2>
            <p className="mt-0.5 text-xs text-slate-500">API JSON con autenticación Bearer. No requiere cookies ni CSRF.</p>
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-slate-700">Endpoints</p>
          <ul className="divide-y divide-slate-100 border-y border-slate-100">
            {ENDPOINTS.map((endpoint) => (
              <li key={`${endpoint.method} ${endpoint.path}`} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-3">
                <span className="flex items-center gap-2 sm:w-72">
                  <Pill tone={METHOD_TONE[endpoint.method]} className="w-14 justify-center font-mono text-[11px]">{endpoint.method}</Pill>
                  <code className="font-mono text-xs text-slate-800">{endpoint.path}</code>
                </span>
                <span className="text-xs text-slate-500">{endpoint.text}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <CodeBlock label="Autenticación">{`Authorization: Bearer vrt_tu_token
Accept: application/json
Content-Type: application/json`}</CodeBlock>
          <CodeBlock label="Crear ticket">{`POST ${appUrl}/api/v1/tickets
{
  "project_id": 105,
  "title": "No carga el panel",
  "description": "El cliente reporta un error al entrar.",
  "priority": "alta",
  "requester_name": "Ana Torres",
  "requester_email": "ana@empresa.com",
  "external_id": "ZD-12345",
  "source": "zendesk"
}`}</CodeBlock>
          <CodeBlock label="Webhook saliente (ejemplo)">{`POST https://tu-sistema.com/webhooks/vertice
X-Vertice-Event: ticket.status_changed
X-Vertice-Event-Id: evt_...
X-Vertice-Delivery: 123
X-Vertice-Timestamp: 1794326400
X-Vertice-Signature: sha256=...

{
  "id": "evt_...",
  "event": "ticket.status_changed",
  "data": { "id": 42, "status": "resuelto", ... },
  "previous": { "status": "abierto" }
}`}</CodeBlock>
          <div className="space-y-4 text-xs leading-relaxed text-slate-600">
            <div>
              <p className="font-medium text-slate-900">Eventos disponibles</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">{['ticket.created', 'ticket.updated', 'ticket.status_changed', 'ticket.deleted'].map((event) => <span key={event} className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">{event}</span>)}</div>
            </div>
            <div>
              <p className="font-medium text-slate-900">Verificación recomendada</p>
              <p className="mt-1">Calcula <code className="font-mono">HMAC_SHA256(secreto, timestamp + "." + cuerpo)</code> y compáralo con <code className="font-mono">X-Vertice-Signature</code>. Rechaza timestamps con más de 5 minutos.</p>
            </div>
            <div>
              <p className="font-medium text-slate-900">Reintentos</p>
              <p className="mt-1">Las entregas fallidas se reintentan automáticamente con espera exponencial (hasta 8 intentos) mediante <code className="font-mono">php database/webhooks.php</code>.</p>
            </div>
          </div>
        </div>

        <Callout tone="amber" title="Reintentos seguros">
          Si envías <code className="font-mono">external_id</code> y <code className="font-mono">source</code>, un reintento con los mismos valores devuelve el ticket existente en lugar de duplicarlo. Los errores usan códigos HTTP estándar y un cuerpo <code className="font-mono">{'{"error":{"code","message"}}'}</code>. El límite de peticiones se controla por token.
        </Callout>
      </section>
    </CleanCard>
  );
}
