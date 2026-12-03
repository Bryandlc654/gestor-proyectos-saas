import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Handshake, Inbox, Link2, RefreshCw, Send } from 'lucide-react';
import { useState } from 'react';
import { ErrorState, Skeleton } from '../../components/ui';
import { Avatar, Callout, CleanButton, CleanCard, CleanInput, FieldLabel, UnderlineTabs, type TabItem } from '../../components/clean';
import { useConfirm, useToast } from '../../components/feedback';
import { apiGet, apiPost } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { ConnectionsData } from '../../types';

type Connection = ConnectionsData['connected'][number];
type TabKey = 'connected' | 'incoming' | 'outgoing';

export function ConnectionsPage() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<TabKey | null>(null);

  const { data, isLoading, error } = useQuery({ queryKey: ['connections'], queryFn: () => apiGet<ConnectionsData>('connections.php') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['connections'] });

  const request = useMutation({
    mutationFn: (value: string) => apiPost<{ success: boolean }>('connections.php', { action: 'request', code: value }),
    onSuccess: () => { setCode(''); setTab('outgoing'); refresh(); toast('Solicitud de conexión enviada.'); },
  });
  const accept = useMutation({
    mutationFn: (id: number) => apiPost<{ success: boolean }>('connections.php', { action: 'accept', connection_id: id }),
    onSuccess: () => { refresh(); toast('Agencia conectada.'); },
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiPost<{ success: boolean }>('connections.php', { action: 'remove', connection_id: id }),
    onSuccess: () => { refresh(); toast('Conexión actualizada.'); },
  });
  const regenerate = useMutation({
    mutationFn: () => apiPost<{ success: boolean; code: string }>('connections.php', { action: 'regenerate_code' }),
    onSuccess: () => { refresh(); toast('Código regenerado.'); },
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-40 rounded-2xl" /></div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar las conexiones.'} />;

  const connectCode = regenerate.data?.code ?? data.code;
  const busy = accept.isPending || remove.isPending;
  // Si hay solicitudes por responder, se abre esa pestaña primero.
  const activeTab: TabKey = tab ?? (data.incoming.length > 0 ? 'incoming' : 'connected');
  const tabs: Array<TabItem<TabKey>> = [
    { key: 'connected', label: 'Conectadas', count: data.connected.length },
    { key: 'incoming', label: 'Recibidas', count: data.incoming.length },
    { key: 'outgoing', label: 'Enviadas', count: data.outgoing.length },
  ];
  const rows = activeTab === 'connected' ? data.connected : activeTab === 'incoming' ? data.incoming : data.outgoing;

  const copyCode = async () => {
    try { await navigator.clipboard.writeText(connectCode); } catch { /* portapapeles no disponible */ }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  const confirmRemove = async (title: string, description: string, label: string, id: number) => {
    if (await confirm({ title, description, confirmLabel: label, tone: 'danger' })) remove.mutate(id);
  };
  const mutationError = accept.error ?? remove.error ?? regenerate.error;

  const actionsFor = (connection: Connection) => {
    if (activeTab === 'incoming') {
      return (
        <>
          <CleanButton variant="ghost" size="sm" disabled={busy} onClick={() => void confirmRemove(`Rechazar a ${connection.agencyName}`, 'No se conectarán. Podrán volver a enviarte una solicitud.', 'Rechazar', connection.id)}>Rechazar</CleanButton>
          <CleanButton size="sm" disabled={busy} icon={<Check className="h-3.5 w-3.5" />} onClick={() => accept.mutate(connection.id)}>Aceptar</CleanButton>
        </>
      );
    }
    if (activeTab === 'outgoing') {
      return <CleanButton variant="ghost" size="sm" disabled={busy} onClick={() => void confirmRemove('Cancelar solicitud', `Se retirará la solicitud a ${connection.agencyName}.`, 'Cancelar solicitud', connection.id)}>Cancelar</CleanButton>;
    }
    return <CleanButton variant="danger-ghost" size="sm" disabled={busy} onClick={() => void confirmRemove(`Desconectar de ${connection.agencyName}`, 'Dejaréis de poder compartir proyectos nuevos entre vosotras.', 'Desconectar', connection.id)}>Desconectar</CleanButton>;
  };
  const metaFor = (connection: Connection) => {
    if (activeTab === 'connected') return `Conectadas desde ${formatDate(connection.acceptedAt)}`;
    if (activeTab === 'incoming') return `Quiere conectarse · ${formatDate(connection.createdAt)}`;
    return `Pendiente de respuesta · ${formatDate(connection.createdAt)}`;
  };
  const emptyText: Record<TabKey, { title: string; text: string }> = {
    connected: { title: 'Aún no estás conectado con ninguna agencia', text: 'Comparte tu código o introduce el de otra agencia para empezar.' },
    incoming: { title: 'No tienes solicitudes pendientes', text: 'Cuando otra agencia use tu código, aparecerá aquí para que la aceptes.' },
    outgoing: { title: 'No has enviado solicitudes', text: 'Introduce el código de otra agencia en "Conectar con otra agencia".' },
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Agencias conectadas</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">Trabaja con otras agencias en proyectos compartidos. Conectarse no comparte nada por sí solo: cada agencia sigue viendo solo lo suyo hasta que decida compartir un proyecto.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <CleanCard className="p-5">
          <div className="flex items-center gap-2 text-slate-500"><Link2 className="h-4 w-4" /><h2 className="text-sm font-semibold text-slate-900">Tu código de agencia</h2></div>
          <p className="mt-1 text-xs text-slate-500">Compártelo con la agencia que quieras conectar.</p>
          <div className="mt-4 flex items-center gap-2">
            <span className="flex h-11 flex-1 items-center justify-center rounded-xl bg-slate-50 font-mono text-xl font-semibold tracking-[0.25em] text-slate-900 ring-1 ring-inset ring-slate-200/70">{connectCode}</span>
            <CleanButton variant="secondary" icon={copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />} onClick={copyCode}>{copied ? 'Copiado' : 'Copiar'}</CleanButton>
          </div>
          <CleanButton
            variant="ghost"
            size="sm"
            className="-ml-3 mt-3"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            disabled={regenerate.isPending}
            onClick={async () => { if (await confirm({ title: 'Generar código nuevo', description: 'El código actual dejará de servir para nuevas solicitudes. Las conexiones existentes se mantienen.', confirmLabel: 'Generar' })) regenerate.mutate(); }}
          >
            Generar un código nuevo
          </CleanButton>
        </CleanCard>

        <CleanCard className="p-5">
          <div className="flex items-center gap-2 text-slate-500"><Handshake className="h-4 w-4" /><h2 className="text-sm font-semibold text-slate-900">Conectar con otra agencia</h2></div>
          <p className="mt-1 text-xs text-slate-500">Introduce su código. La otra agencia tendrá que aceptar la solicitud.</p>
          <form className="mt-4" onSubmit={(event) => { event.preventDefault(); request.mutate(code); }}>
            <FieldLabel htmlFor="connect-code">Código de la agencia</FieldLabel>
            <div className="flex items-center gap-2">
              <CleanInput id="connect-code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} required maxLength={12} autoComplete="off" placeholder="ABCD-2345" className="h-11 font-mono uppercase tracking-widest" />
              <CleanButton type="submit" className="h-11" disabled={request.isPending || code.trim() === ''} icon={<Send className="h-4 w-4" />}>{request.isPending ? 'Enviando…' : 'Conectar'}</CleanButton>
            </div>
          </form>
          {request.isError && <div className="mt-3"><ErrorState message={request.error instanceof Error ? request.error.message : 'No se pudo enviar la solicitud.'} /></div>}
        </CleanCard>
      </div>

      <CleanCard>
        <div className="px-5 pt-4">
          <UnderlineTabs items={tabs} value={activeTab} onChange={setTab} />
        </div>
        {activeTab === 'incoming' && data.incoming.length > 0 && (
          <div className="px-5 pt-4"><Callout tone="brand" icon={<Inbox className="h-4 w-4" />}>Estas agencias quieren conectarse contigo. Al aceptar podréis compartir proyectos, pero nada se comparte automáticamente.</Callout></div>
        )}
        {rows.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Handshake className="h-5 w-5" /></span>
            <p className="mt-3 text-sm font-medium text-slate-900">{emptyText[activeTab].title}</p>
            <p className="mt-1 text-xs text-slate-500">{emptyText[activeTab].text}</p>
          </div>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
            {rows.map((connection) => (
              <li key={connection.id} className="flex flex-col gap-3 px-5 py-3.5 transition hover:bg-slate-50/60 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {connection.agencyLogo
                    ? <img src={connection.agencyLogo} alt="" className="h-9 w-9 shrink-0 rounded-full bg-white object-contain ring-1 ring-slate-200/70" />
                    : <Avatar name={connection.agencyName} />}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{connection.agencyName}</p>
                    <p className="truncate text-xs text-slate-500">{metaFor(connection)}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center justify-end gap-1.5">{actionsFor(connection)}</div>
              </li>
            ))}
          </ul>
        )}
      </CleanCard>

      {mutationError && <ErrorState message={mutationError instanceof Error ? mutationError.message : 'No se pudo completar la acción.'} />}
    </div>
  );
}
