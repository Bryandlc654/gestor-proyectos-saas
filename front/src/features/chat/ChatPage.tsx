import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Archive, ArrowDown, ArrowLeft, Download, ExternalLink, Eye, FileText, Hash, Lock, LogOut, MessagesSquare, Paperclip, Pencil, Plus, Send, Trash2, Upload, UserPlus, Users, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Avatar, CleanButton, CleanInput, CleanModal, FieldLabel, SearchField, Segmented } from '../../components/clean';
import { isEmptyHtml } from '../../components/editor/html';
import { InlineCommentEditor } from '../../components/editor/InlineCommentEditor';
import { RichEditor } from '../../components/editor/LazyRichEditor';
import { RichContent } from '../../components/editor/RichContent';
import { LoadingButton, useConfirm, useToast } from '../../components/feedback';
import { ErrorState } from '../../components/ui';
import { ApiError, apiGet, apiPost, apiUploadWithProgress } from '../../lib/api';
import { useRealtimeConnected } from '../../lib/realtime';
import {
  attachmentError, channelLabel, dayKey, dayLabel, formatFileSize, MAX_FILES_PER_MESSAGE, messageFullDate, messageTime,
  type ChatAttachment, type ChatBootstrap, type ChatChannel, type ChatChannelDetail, type ChatMember, type ChatMessage, type ChatMessagesResponse, type ChatPerson,
} from './types';

const errorText = (error: unknown, fallback: string) => (error instanceof ApiError || error instanceof Error ? error.message : fallback);

export function ChatPage() {
  const { channelId: channelParam } = useParams();
  const channelId = channelParam ? Number(channelParam) : null;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const connected = useRealtimeConnected();
  const [modal, setModal] = useState<'create' | 'direct' | 'project' | null>(null);

  const bootstrap = useQuery({
    queryKey: ['chat-bootstrap'],
    queryFn: () => apiGet<ChatBootstrap>('chat.php', { action: 'bootstrap' }),
    refetchInterval: connected ? 120_000 : 30_000,
  });

  // /chat?project=ID → abre (o crea) el canal del proyecto
  const projectParam = searchParams.get('project');
  useEffect(() => {
    if (!projectParam) return;
    apiPost<{ channelId: number }>('chat.php', { action: 'open_project', project_id: projectParam })
      .then((result) => { void queryClient.invalidateQueries({ queryKey: ['chat-bootstrap'] }); navigate(`/chat/${result.channelId}`, { replace: true }); })
      .catch((error) => { toast(errorText(error, 'No se pudo abrir el canal del proyecto.'), 'error'); navigate('/chat', { replace: true }); });
  }, [projectParam, navigate, queryClient, toast]);

  const openChannel = (id: number) => {
    setModal(null);
    void queryClient.invalidateQueries({ queryKey: ['chat-bootstrap'] });
    navigate(`/chat/${id}`);
  };

  if (bootstrap.isError) return <ErrorState message={errorText(bootstrap.error, 'No se pudo cargar el chat.')} />;

  return (
    <div className="-m-4 flex h-[calc(100dvh-11rem)] min-h-[26rem] overflow-hidden border-slate-200/70 bg-white sm:-m-8 md:m-0 md:h-[calc(100dvh-9rem)] md:rounded-2xl md:border md:shadow-2xs">
      <aside className={clsx('w-full flex-col border-r border-slate-100 bg-slate-50/60 md:flex md:w-72 md:shrink-0', channelId ? 'hidden' : 'flex')}>
        <ChannelList data={bootstrap.data} loading={bootstrap.isLoading} activeId={channelId} onNew={setModal} />
      </aside>
      <section className={clsx('min-w-0 flex-1 flex-col', channelId ? 'flex' : 'hidden md:flex')}>
        {channelId && bootstrap.data
          ? <Conversation key={channelId} channelId={channelId} me={bootstrap.data.me} staff={bootstrap.data.staff} isAdmin={bootstrap.data.isAdmin} />
          : <Welcome onNew={setModal} />}
      </section>

      {bootstrap.data && modal === 'create' && <CreateChannelModal staff={bootstrap.data.staff} onClose={() => setModal(null)} onCreated={openChannel} />}
      {bootstrap.data && modal === 'direct' && <DirectModal staff={bootstrap.data.staff} onClose={() => setModal(null)} onOpened={openChannel} />}
      {modal === 'project' && <ProjectChannelModal onClose={() => setModal(null)} onOpened={openChannel} />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Lista de canales
// ------------------------------------------------------------------------------------------------

function ChannelList({ data, loading, activeId, onNew }: { data?: ChatBootstrap; loading: boolean; activeId: number | null; onNew: (modal: 'create' | 'direct' | 'project') => void }) {
  const [filter, setFilter] = useState('');
  const groups = useMemo(() => {
    const term = filter.trim().toLowerCase();
    const channels = (data?.channels ?? []).filter((channel) => !term || channelLabel(channel).toLowerCase().includes(term));
    const byName = (a: ChatChannel, b: ChatChannel) => channelLabel(a).localeCompare(channelLabel(b), 'es');
    return {
      channels: channels.filter((c) => c.type === 'public' || c.type === 'private').sort(byName),
      projects: channels.filter((c) => c.type === 'project'),
      direct: channels.filter((c) => c.type === 'dm'),
    };
  }, [data?.channels, filter]);

  return (
    <>
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
        <h1 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><MessagesSquare className="h-4 w-4 text-slate-500" />Chat</h1>
      </div>
      <div className="px-3 pb-2"><SearchField value={filter} onChange={setFilter} placeholder="Buscar conversación" /></div>
      <div className="flex-1 space-y-4 overflow-y-auto px-2 pb-4">
        {loading && <p className="px-3 py-2 text-xs text-slate-500">Cargando…</p>}
        <ChannelGroup title="Canales" onAdd={() => onNew('create')} addLabel="Crear canal" items={groups.channels} activeId={activeId} empty="Crea el primer canal del equipo." />
        <ChannelGroup title="Proyectos" onAdd={() => onNew('project')} addLabel="Abrir el canal de un proyecto" items={groups.projects} activeId={activeId} empty="Abre el canal de un proyecto con +." />
        <ChannelGroup title="Mensajes directos" onAdd={() => onNew('direct')} addLabel="Nuevo mensaje directo" items={groups.direct} activeId={activeId} empty="Escribe a alguien del equipo con +." />
      </div>
    </>
  );
}

function ChannelGroup({ title, onAdd, addLabel, items, activeId, empty }: { title: string; onAdd: () => void; addLabel: string; items: ChatChannel[]; activeId: number | null; empty: string }) {
  return (
    <div>
      <div className="flex items-center justify-between px-3 py-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</span>
        <button type="button" onClick={onAdd} className="rounded-md p-1 text-slate-400 transition hover:bg-white hover:text-slate-700" title={addLabel} aria-label={addLabel}><Plus className="h-3.5 w-3.5" /></button>
      </div>
      {items.length === 0 && <p className="px-3 py-1 text-xs text-slate-400">{empty}</p>}
      <ul className="space-y-0.5">
        {items.map((channel) => {
          const unread = channel.unread > 0 && !channel.muted;
          return (
            <li key={channel.id}>
              <Link
                to={`/chat/${channel.id}`}
                className={clsx(
                  'flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition',
                  activeId === channel.id ? 'bg-white font-medium text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]' : 'text-slate-600 hover:bg-white/70 hover:text-slate-900',
                  unread && activeId !== channel.id && 'font-semibold text-slate-900',
                  channel.type === 'public' && !channel.isMember && 'opacity-70',
                )}
              >
                <ChannelIcon channel={channel} />
                <span className="min-w-0 flex-1 truncate">{channelLabel(channel)}</span>
                {unread && activeId !== channel.id && <span className="rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold leading-4 text-white">{channel.unread > 99 ? '99+' : channel.unread}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ChannelIcon({ channel }: { channel: Pick<ChatChannel, 'type' | 'projectColor' | 'dmUserName'> }) {
  if (channel.type === 'private') return <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />;
  if (channel.type === 'project') return <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: channel.projectColor ?? '#94a3b8' }} />;
  if (channel.type === 'dm') return <Avatar name={channel.dmUserName ?? '?'} size="sm" />;
  return <Hash className="h-3.5 w-3.5 shrink-0 text-slate-400" />;
}

function Welcome({ onNew }: { onNew: (modal: 'create' | 'direct' | 'project') => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500"><MessagesSquare className="h-6 w-6" /></span>
      <h2 className="text-base font-semibold text-slate-900">Chat del equipo</h2>
      <p className="max-w-sm text-sm text-slate-500">Elige una conversación de la lista o empieza una nueva.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <CleanButton size="sm" variant="secondary" icon={<Hash className="h-3.5 w-3.5" />} onClick={() => onNew('create')}>Crear canal</CleanButton>
        <CleanButton size="sm" variant="secondary" icon={<UserPlus className="h-3.5 w-3.5" />} onClick={() => onNew('direct')}>Mensaje directo</CleanButton>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Conversación
// ------------------------------------------------------------------------------------------------

function Conversation({ channelId, me, staff, isAdmin }: { channelId: number; me: ChatBootstrap['me']; staff: ChatPerson[]; isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const connected = useRealtimeConnected();
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const lastMarked = useRef(0);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [showNewBelow, setShowNewBelow] = useState(false);
  const [panel, setPanel] = useState<'members' | 'edit' | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const pendingScrollRestore = useRef<number | null>(null);

  const query = useQuery({
    queryKey: ['chat-messages', channelId],
    queryFn: () => apiGet<ChatMessagesResponse>('chat.php', { action: 'messages', channel: channelId }),
    refetchInterval: () => (connected ? 60_000 : document.visibilityState === 'visible' ? 5_000 : 60_000),
  });
  const channel = query.data?.channel;

  const messages = useMemo(() => {
    const byId = new Map<number, ChatMessage>();
    for (const message of [...older, ...(query.data?.messages ?? [])]) byId.set(message.id, message);
    return [...byId.values()].sort((a, b) => a.id - b.id);
  }, [older, query.data?.messages]);
  const lastId = messages.length > 0 ? messages[messages.length - 1].id : 0;
  const moreOlder = hasMoreOlder ?? query.data?.hasMore ?? false;

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    setShowNewBelow(false);
  }, []);

  // Al llegar mensajes: bajar si se estaba abajo; si no, avisar. Al cargar anteriores: mantener la posición.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (pendingScrollRestore.current !== null) {
      el.scrollTop = el.scrollHeight - pendingScrollRestore.current;
      pendingScrollRestore.current = null;
      return;
    }
    if (nearBottom.current) scrollToBottom();
    else if (lastId > 0) setShowNewBelow(true);
  }, [lastId, messages.length, scrollToBottom]);

  // Marcar como leído al ver lo último (pestaña visible y abajo del todo)
  const markRead = useCallback(() => {
    if (lastId <= lastMarked.current || document.visibilityState !== 'visible' || !nearBottom.current) return;
    lastMarked.current = lastId;
    apiPost('chat.php', { action: 'mark_read', channel: channelId, message_id: lastId })
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ['chat-unread'] });
        queryClient.setQueryData<ChatBootstrap>(['chat-bootstrap'], (current) => current && ({
          ...current,
          channels: current.channels.map((c) => (c.id === channelId ? { ...c, unread: 0 } : c)),
        }));
      })
      .catch(() => { lastMarked.current = 0; });
  }, [channelId, lastId, queryClient]);
  useEffect(() => { markRead(); }, [markRead]);
  useEffect(() => {
    const onVisible = () => markRead();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [markRead]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (nearBottom.current) {
      setShowNewBelow(false);
      markRead();
    }
    if (el.scrollTop < 80 && moreOlder && !loadingOlder) void loadOlder();
  };

  const loadOlder = async () => {
    const first = messages[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const result = await apiGet<ChatMessagesResponse>('chat.php', { action: 'messages', channel: channelId, before: first.id });
      pendingScrollRestore.current = (scrollRef.current?.scrollHeight ?? 0) - (scrollRef.current?.scrollTop ?? 0);
      setOlder((current) => [...result.messages, ...current]);
      setHasMoreOlder(result.hasMore);
    } catch (error) {
      toast(errorText(error, 'No se pudieron cargar los mensajes anteriores.'), 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  const onSent = (message: ChatMessage) => {
    nearBottom.current = true;
    queryClient.setQueryData<ChatMessagesResponse>(['chat-messages', channelId], (current) => current && ({
      ...current,
      messages: current.messages.some((m) => m.id === message.id) ? current.messages : [...current.messages, message],
    }));
    void queryClient.invalidateQueries({ queryKey: ['chat-bootstrap'] });
  };

  // Edición y borrado: se actualiza tanto la última página (caché) como las anteriores ya cargadas
  const replaceMessage = (message: ChatMessage) => {
    queryClient.setQueryData<ChatMessagesResponse>(['chat-messages', channelId], (current) => current && ({
      ...current,
      messages: current.messages.map((m) => (m.id === message.id ? message : m)),
    }));
    setOlder((current) => current.map((m) => (m.id === message.id ? message : m)));
  };
  const removeMessage = (messageId: number) => {
    queryClient.setQueryData<ChatMessagesResponse>(['chat-messages', channelId], (current) => current && ({
      ...current,
      messages: current.messages.filter((m) => m.id !== messageId),
    }));
    setOlder((current) => current.filter((m) => m.id !== messageId));
  };

  const canWrite = query.data?.channel.access === 'write';
  const dropHandlers = canWrite ? {
    onDragEnter: (event: React.DragEvent) => { if (!event.dataTransfer.types.includes('Files')) return; dragDepth.current += 1; setDragging(true); },
    onDragLeave: () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDragging(false); },
    onDragOver: (event: React.DragEvent) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); },
    onDrop: (event: React.DragEvent) => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      setFiles((current) => {
        const incoming = Array.from(event.dataTransfer.files).filter((file) => {
          const problem = attachmentError(file);
          if (problem) toast(problem, 'error');
          return !problem;
        });
        const next = [...current, ...incoming];
        if (next.length > MAX_FILES_PER_MESSAGE) toast(`Puedes adjuntar hasta ${MAX_FILES_PER_MESSAGE} archivos por mensaje.`, 'error');
        return next.slice(0, MAX_FILES_PER_MESSAGE);
      });
    },
  } : {};

  const channelAction = useMutation({
    mutationFn: (action: 'join' | 'leave' | 'archive') => apiPost('chat.php', { action, channel: channelId }),
    onSuccess: (_result, action) => {
      void queryClient.invalidateQueries({ queryKey: ['chat-bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['chat-messages', channelId] });
      if (action === 'join') toast('Te uniste al canal.');
      if (action !== 'join') navigate('/chat');
      if (action === 'archive') toast('Canal archivado.');
    },
    onError: (error) => toast(errorText(error, 'No se pudo completar la acción.'), 'error'),
  });

  if (query.isError) {
    return (
      <div className="flex flex-1 flex-col">
        <ConversationHeaderShell onBack={() => navigate('/chat')}><span className="text-sm text-slate-500">Conversación</span></ConversationHeaderShell>
        <div className="p-6"><ErrorState message={errorText(query.error, 'No se pudo abrir la conversación.')} /></div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" {...dropHandlers}>
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand-400 bg-brand-50/90 text-sm font-medium text-brand-800">
          <Upload className="h-6 w-6" />Suelta los archivos para adjuntarlos
        </div>
      )}
      <ConversationHeaderShell onBack={() => navigate('/chat')}>
        {channel ? (
          <>
            <div className="min-w-0 flex-1">
              <h2 className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900">
                {channel.type === 'public' && <Hash className="h-4 w-4 shrink-0 text-slate-400" />}
                {channel.type === 'private' && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                <span className="truncate">{channel.title}</span>
              </h2>
              {channel.description && <p className="truncate text-xs text-slate-500">{channel.description}</p>}
              {!channel.description && channel.type === 'project' && <p className="text-xs text-slate-500">Canal del proyecto</p>}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {channel.type === 'project' && channel.projectId && <HeaderButton to={`/projects/${channel.projectId}`} label="Abrir proyecto"><ExternalLink className="h-4 w-4" /></HeaderButton>}
              {channel.type === 'private' && <HeaderButton onClick={() => setPanel('members')} label={`Miembros (${channel.members.length})`}><Users className="h-4 w-4" /><span className="text-xs">{channel.members.length}</span></HeaderButton>}
              {channel.canManage && <HeaderButton onClick={() => setPanel('edit')} label="Editar canal"><Pencil className="h-4 w-4" /></HeaderButton>}
              {channel.canManage && <HeaderButton onClick={async () => { if (await confirm({ title: 'Archivar canal', description: 'Desaparecerá de la lista de todas las personas. Los mensajes quedan guardados.', confirmLabel: 'Archivar', tone: 'danger' })) channelAction.mutate('archive'); }} label="Archivar canal"><Archive className="h-4 w-4" /></HeaderButton>}
              {(channel.type === 'public' || channel.type === 'private') && channel.isMember && <HeaderButton onClick={async () => { if (await confirm({ title: 'Salir del canal', description: channel.type === 'private' ? 'Para volver tendrán que añadirte de nuevo.' : 'Podrás volver a unirte cuando quieras.', confirmLabel: 'Salir' })) channelAction.mutate('leave'); }} label="Salir del canal"><LogOut className="h-4 w-4" /></HeaderButton>}
            </div>
          </>
        ) : <span className="h-4 w-40 animate-pulse rounded bg-slate-100" />}
      </ConversationHeaderShell>

      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-6">
        {query.isLoading && <p className="py-6 text-center text-xs text-slate-500">Cargando mensajes…</p>}
        {moreOlder && (
          <div className="py-2 text-center">
            <button type="button" onClick={() => void loadOlder()} disabled={loadingOlder} className="text-xs font-medium text-brand-600 hover:underline disabled:opacity-50">{loadingOlder ? 'Cargando…' : 'Ver mensajes anteriores'}</button>
          </div>
        )}
        {!query.isLoading && messages.length === 0 && channel && (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-slate-700">Aún no hay mensajes</p>
            <p className="mt-1 text-xs text-slate-500">{channel.type === 'dm' ? `Empieza la conversación con ${channel.title}.` : 'Escribe el primer mensaje.'}</p>
          </div>
        )}
        <MessageList messages={messages} meId={me.id} canWrite={canWrite} canModerate={isAdmin || (channel?.canManage ?? false)} onReplace={replaceMessage} onRemove={removeMessage} />
      </div>

      {showNewBelow && (
        <button type="button" onClick={() => { nearBottom.current = true; scrollToBottom(); markRead(); }} className="absolute bottom-28 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
          <ArrowDown className="h-3.5 w-3.5" />Mensajes nuevos
        </button>
      )}

      {channel && channel.type === 'public' && !channel.isMember && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-600">
          <span>No te has unido a este canal. Al escribir te unirás.</span>
          <CleanButton size="sm" variant="secondary" onClick={() => channelAction.mutate('join')} disabled={channelAction.isPending}>Unirme</CleanButton>
        </div>
      )}
      {channel && channel.access === 'write' && <Composer channelId={channelId} channel={channel} files={files} onFilesChange={setFiles} onSent={onSent} />}
      {channel && channel.access === 'read' && <p className="border-t border-slate-100 px-4 py-3 text-center text-xs text-slate-500">Tu agencia tiene acceso de solo lectura a este proyecto.</p>}

      {channel && panel === 'members' && <MembersModal channel={channel} staff={staff} meId={me.id} onClose={() => setPanel(null)} />}
      {channel && panel === 'edit' && <EditChannelModal channel={channel} onClose={() => setPanel(null)} />}
    </div>
  );
}

function ConversationHeaderShell({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
      <button type="button" onClick={onBack} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Volver a la lista"><ArrowLeft className="h-4 w-4" /></button>
      {children}
    </div>
  );
}

function HeaderButton({ to, onClick, label, children }: { to?: string; onClick?: () => void; label: string; children: ReactNode }) {
  const className = 'inline-flex items-center gap-1 rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800';
  if (to) return <Link to={to} className={className} title={label} aria-label={label}>{children}</Link>;
  return <button type="button" onClick={onClick} className={className} title={label} aria-label={label}>{children}</button>;
}

/** Mensajes agrupados por día y por autor (seguidos y con menos de 5 minutos entre ellos). */
function MessageList({ messages, meId, canWrite, canModerate, onReplace, onRemove }: {
  messages: ChatMessage[];
  meId: number;
  canWrite: boolean;
  /** Quien gestiona el canal o la administración puede borrar mensajes ajenos */
  canModerate: boolean;
  onReplace: (message: ChatMessage) => void;
  onRemove: (messageId: number) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [editingId, setEditingId] = useState<number | null>(null);
  const edit = useMutation({
    mutationFn: ({ id, html }: { id: number; html: string }) => apiPost<{ message: ChatMessage }>('chat.php', { action: 'edit_message', message_id: id, content: html }),
    onSuccess: (result) => { onReplace(result.message); setEditingId(null); },
    onError: (error) => toast(errorText(error, 'No se pudo guardar el mensaje.'), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiPost('chat.php', { action: 'delete_message', message_id: id }),
    onSuccess: (_result, id) => { onRemove(id); toast('Mensaje borrado.'); },
    onError: (error) => toast(errorText(error, 'No se pudo borrar el mensaje.'), 'error'),
  });
  const askDelete = async (message: ChatMessage) => {
    const ok = await confirm({ title: 'Borrar mensaje', description: message.userId === meId ? 'Desaparecerá para todas las personas del canal, con sus archivos.' : `Vas a borrar un mensaje de ${message.userName}. Desaparecerá para todo el canal.`, confirmLabel: 'Borrar' });
    if (ok) remove.mutate(message.id);
  };

  return (
    <div className="space-y-0.5">
      {messages.map((message, index) => {
        const previous = messages[index - 1];
        const newDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt);
        const grouped = !newDay && previous && previous.userId === message.userId
          && new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < 5 * 60_000;
        const mine = message.userId === meId;
        const canEdit = mine && canWrite;
        const canDelete = (mine && canWrite) || canModerate;
        const editing = editingId === message.id;
        return (
          <div key={message.id}>
            {newDay && (
              <div className="relative my-4 flex items-center justify-center">
                <span className="absolute inset-x-0 top-1/2 border-t border-slate-100" />
                <span className="relative rounded-full border border-slate-200 bg-white px-3 py-0.5 text-[11px] font-medium text-slate-500">{dayLabel(message.createdAt)}</span>
              </div>
            )}
            <div className={clsx('group relative flex gap-3 rounded-lg px-2 py-0.5', editing ? 'bg-amber-50/60' : 'hover:bg-slate-50', !grouped && 'mt-2')}>
              <div className="w-9 shrink-0">
                {grouped
                  ? <span className="hidden pt-1 text-[10px] text-slate-400 group-hover:block" title={messageFullDate(message.createdAt)}>{messageTime(message.createdAt)}</span>
                  : <Avatar name={message.userName} />}
              </div>
              <div className="min-w-0 flex-1">
                {!grouped && (
                  <div className="flex items-baseline gap-2">
                    <span className={clsx('text-sm font-semibold', mine ? 'text-brand-700' : 'text-slate-900')}>{message.userName}</span>
                    <span className="text-[11px] text-slate-400" title={messageFullDate(message.createdAt)}>{messageTime(message.createdAt)}</span>
                  </div>
                )}
                {editing ? (
                  <div className="py-1">
                    <InlineCommentEditor
                      initialHtml={message.html}
                      pending={edit.isPending}
                      allowEmpty={message.attachments.length > 0}
                      minHeight={40}
                      onSave={(html) => edit.mutate({ id: message.id, html })}
                      onCancel={() => setEditingId(null)}
                    />
                  </div>
                ) : (
                  <>
                    {!isEmptyHtml(message.html) && <RichContent html={message.html} className="text-sm text-slate-700" />}
                    {message.editedAt && <span className="text-[10px] text-slate-400" title={messageFullDate(message.editedAt)}>(editado)</span>}
                  </>
                )}
                {message.attachments.length > 0 && <MessageAttachments files={message.attachments} />}
              </div>
              {!editing && (canEdit || canDelete) && (
                <div className="absolute -top-3 right-2 hidden items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm group-hover:flex group-focus-within:flex">
                  {canEdit && <button type="button" onClick={() => setEditingId(message.id)} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800" title="Editar mensaje" aria-label="Editar mensaje"><Pencil className="h-3.5 w-3.5" /></button>}
                  {canDelete && <button type="button" onClick={() => void askDelete(message)} disabled={remove.isPending} className="rounded-md p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600" title="Borrar mensaje" aria-label="Borrar mensaje"><Trash2 className="h-3.5 w-3.5" /></button>}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Imágenes en miniatura (se abren a tamaño completo) y el resto como fichas descargables. */
function MessageAttachments({ files }: { files: ChatAttachment[] }) {
  const images = files.filter((file) => file.isImage);
  const others = files.filter((file) => !file.isImage);
  return (
    <div className="mt-1.5 space-y-1.5">
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((file) => (
            <a key={file.id} href={file.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200 bg-slate-50" title={file.name}>
              <img src={file.url} alt={file.name} loading="lazy" className="max-h-48 max-w-[16rem] object-cover" />
            </a>
          ))}
        </div>
      )}
      {others.map((file) => (
        <div key={file.id} className="flex max-w-sm items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2">
          <FileText className="h-5 w-5 shrink-0 text-slate-400" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-800">{file.name}</p>
            <p className="text-[11px] text-slate-500">{formatFileSize(file.size)}</p>
          </div>
          {file.canPreview && <a href={file.url} target="_blank" rel="noreferrer" className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800" title="Ver" aria-label={`Ver ${file.name}`}><Eye className="h-4 w-4" /></a>}
          <a href={`${file.url}&download=1`} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800" title="Descargar" aria-label={`Descargar ${file.name}`}><Download className="h-4 w-4" /></a>
        </div>
      ))}
    </div>
  );
}

function Composer({ channelId, channel, files, onFilesChange, onSent }: {
  channelId: number;
  channel: ChatChannelDetail;
  files: File[];
  onFilesChange: (files: File[]) => void;
  onSent: (message: ChatMessage) => void;
}) {
  const toast = useToast();
  const [html, setHtml] = useState('');
  const [editorKey, setEditorKey] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const htmlRef = useRef('');
  const filesRef = useRef(files);
  filesRef.current = files;
  const inputRef = useRef<HTMLInputElement>(null);

  const send = useMutation({
    mutationFn: async ({ content, attachments }: { content: string; attachments: File[] }) => {
      if (attachments.length === 0) {
        return apiPost<{ message: ChatMessage }>('chat.php', { action: 'send', channel: channelId, content, format: 'html' });
      }
      const form = new FormData();
      form.set('action', 'send');
      form.set('channel', String(channelId));
      form.set('content', content);
      form.set('format', 'html');
      attachments.forEach((file) => form.append('files[]', file));
      setProgress(0);
      try {
        return await apiUploadWithProgress<{ message: ChatMessage }>('/api/app/chat.php', form, (loaded, total) => setProgress(Math.round((loaded / total) * 100)));
      } finally {
        setProgress(null);
      }
    },
    onSuccess: (result) => {
      htmlRef.current = '';
      setHtml('');
      setEditorKey((key) => key + 1);
      onFilesChange([]);
      onSent(result.message);
    },
    onError: (error) => toast(errorText(error, 'No se pudo enviar el mensaje.'), 'error'),
  });
  const pendingRef = useRef(false);
  pendingRef.current = send.isPending;

  // Con refs para que Enter (que el editor captura una vez) envíe siempre lo actual
  const submit = useCallback(() => {
    const content = htmlRef.current;
    const attachments = filesRef.current;
    if ((isEmptyHtml(content) && attachments.length === 0) || pendingRef.current) return;
    send.mutate({ content: isEmptyHtml(content) ? '' : content, attachments });
  }, [send]);

  const addFiles = (list: FileList | File[]) => {
    const incoming = Array.from(list);
    const valid: File[] = [];
    for (const file of incoming) {
      const problem = attachmentError(file);
      if (problem) toast(problem, 'error');
      else valid.push(file);
    }
    const next = [...files, ...valid];
    if (next.length > MAX_FILES_PER_MESSAGE) toast(`Puedes adjuntar hasta ${MAX_FILES_PER_MESSAGE} archivos por mensaje.`, 'error');
    onFilesChange(next.slice(0, MAX_FILES_PER_MESSAGE));
  };

  const placeholder = channel.type === 'dm'
    ? `Mensaje para ${channel.title}… (Enter envía, Shift + Enter salto de línea)`
    : `Mensaje en ${channel.type === 'project' ? channel.title : `#${channel.title}`}… (Enter envía, Shift + Enter salto de línea)`;

  return (
    <form
      onSubmit={(event: FormEvent) => { event.preventDefault(); submit(); }}
      onPasteCapture={(event) => {
        // Pegar una captura de pantalla la adjunta (el texto se pega normal en el editor)
        const pasted = Array.from(event.clipboardData.files);
        if (pasted.length > 0) { event.preventDefault(); event.stopPropagation(); addFiles(pasted); }
      }}
      className="border-t border-slate-100 p-3"
    >
      {files.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`} className="flex max-w-[14rem] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1 pl-2 pr-1 text-xs text-slate-700">
              <Paperclip className="h-3 w-3 shrink-0 text-slate-400" />
              <span className="min-w-0 truncate">{file.name}</span>
              <span className="shrink-0 text-slate-400">{formatFileSize(file.size)}</span>
              <button type="button" onClick={() => onFilesChange(files.filter((_, i) => i !== index))} disabled={send.isPending} className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-rose-600" aria-label={`Quitar ${file.name}`}><X className="h-3 w-3" /></button>
            </li>
          ))}
        </ul>
      )}
      {progress !== null && (
        <div className="mb-2 h-1 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Subiendo archivos">
          <div className="h-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
      <div className="flex items-end gap-2">
        <input ref={inputRef} type="file" multiple className="hidden" onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = ''; }} />
        <button type="button" onClick={() => inputRef.current?.click()} disabled={send.isPending} className="mb-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40" title="Adjuntar archivos (también puedes arrastrarlos o pegarlos)" aria-label="Adjuntar archivos">
          <Paperclip className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <RichEditor
            key={editorKey}
            compact
            autoFocus
            submitOnEnter
            minHeight={40}
            initialHtml=""
            onChange={(value) => { htmlRef.current = value; setHtml(value); }}
            onSubmit={submit}
            placeholder={placeholder}
          />
        </div>
        <LoadingButton type="submit" pending={send.isPending} pendingLabel="" disabled={isEmptyHtml(html) && files.length === 0} className="mb-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40" aria-label="Enviar">
          <Send className="h-4 w-4" />
        </LoadingButton>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------------------------------------
// Modales
// ------------------------------------------------------------------------------------------------

function PersonPicker({ people, selected, onToggle, single = false }: { people: ChatPerson[]; selected: number[]; onToggle: (id: number) => void; single?: boolean }) {
  const [filter, setFilter] = useState('');
  const visible = people.filter((person) => person.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div className="space-y-2">
      <SearchField value={filter} onChange={setFilter} placeholder="Buscar persona" />
      <ul className="max-h-64 space-y-0.5 overflow-y-auto">
        {visible.length === 0 && <li className="px-2 py-3 text-xs text-slate-500">No hay personas que coincidan.</li>}
        {visible.map((person) => {
          const active = selected.includes(person.id);
          return (
            <li key={person.id}>
              <button type="button" onClick={() => onToggle(person.id)} className={clsx('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition', active ? 'bg-brand-50 text-brand-900' : 'hover:bg-slate-50')}>
                <Avatar name={person.name} size="sm" />
                <span className="min-w-0 flex-1 truncate">{person.name}</span>
                {!single && <input type="checkbox" readOnly checked={active} className="h-4 w-4 rounded border-slate-300" tabIndex={-1} aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CreateChannelModal({ staff, onClose, onCreated }: { staff: ChatPerson[]; onClose: () => void; onCreated: (id: number) => void }) {
  const toast = useToast();
  const [type, setType] = useState<'public' | 'private'>('public');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [members, setMembers] = useState<number[]>([]);
  const create = useMutation({
    mutationFn: () => apiPost<{ channelId: number }>('chat.php', { action: 'create_channel', type, name, description, member_ids: type === 'private' ? members.join(',') : '' }),
    onSuccess: (result) => { toast('Canal creado.'); onCreated(result.channelId); },
    onError: (error) => toast(errorText(error, 'No se pudo crear el canal.'), 'error'),
  });
  return (
    <CleanModal open onClose={onClose} size="md" icon={<Hash className="h-4 w-4" />} title="Crear canal" description="Un espacio para un tema o un equipo."
      footer={<><CleanButton variant="ghost" onClick={onClose}>Cancelar</CleanButton><LoadingButton type="button" pending={create.isPending} disabled={name.trim() === ''} onClick={() => create.mutate()} className="inline-flex h-9 items-center justify-center rounded-full bg-slate-900 px-4 text-sm font-medium text-white shadow-sm hover:bg-slate-800 disabled:opacity-50">Crear canal</LoadingButton></>}>
      <div className="space-y-4">
        <div>
          <FieldLabel htmlFor="chat-name">Nombre</FieldLabel>
          <CleanInput id="chat-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="p. ej. diseño, ventas, general" autoFocus onKeyDown={(event) => { if (event.key === 'Enter' && name.trim()) create.mutate(); }} />
        </div>
        <div>
          <FieldLabel htmlFor="chat-description" hint="Opcional">Descripción</FieldLabel>
          <CleanInput id="chat-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={255} placeholder="¿De qué se habla aquí?" />
        </div>
        <div>
          <FieldLabel>Visibilidad</FieldLabel>
          <Segmented label="Visibilidad del canal" value={type} onChange={setType} options={[{ key: 'public', label: 'Público' }, { key: 'private', label: 'Privado' }]} />
          <p className="mt-1.5 text-xs text-slate-500">{type === 'public' ? 'Todo el equipo puede verlo y unirse.' : 'Solo lo ven las personas que añadas.'}</p>
        </div>
        {type === 'private' && (
          <div>
            <FieldLabel hint={`${members.length} seleccionadas`}>Personas</FieldLabel>
            <PersonPicker people={staff} selected={members} onToggle={(id) => setMembers((current) => (current.includes(id) ? current.filter((m) => m !== id) : [...current, id]))} />
          </div>
        )}
      </div>
    </CleanModal>
  );
}

function DirectModal({ staff, onClose, onOpened }: { staff: ChatPerson[]; onClose: () => void; onOpened: (id: number) => void }) {
  const toast = useToast();
  const open = useMutation({
    mutationFn: (userId: number) => apiPost<{ channelId: number }>('chat.php', { action: 'open_dm', user_id: userId }),
    onSuccess: (result) => onOpened(result.channelId),
    onError: (error) => toast(errorText(error, 'No se pudo abrir la conversación.'), 'error'),
  });
  return (
    <CleanModal open onClose={onClose} size="md" icon={<UserPlus className="h-4 w-4" />} title="Nuevo mensaje directo" description="Una conversación privada entre tú y otra persona del equipo.">
      {staff.length === 0
        ? <p className="text-sm text-slate-500">No hay otras personas en tu equipo todavía.</p>
        : <PersonPicker single people={staff} selected={[]} onToggle={(id) => { if (!open.isPending) open.mutate(id); }} />}
    </CleanModal>
  );
}

function ProjectChannelModal({ onClose, onOpened }: { onClose: () => void; onOpened: (id: number) => void }) {
  const toast = useToast();
  const [filter, setFilter] = useState('');
  const projects = useQuery({ queryKey: ['chat-projects'], queryFn: () => apiGet<{ projects: Array<{ id: number; name: string; color: string | null }> }>('chat.php', { action: 'projects' }) });
  const open = useMutation({
    mutationFn: (projectId: number) => apiPost<{ channelId: number }>('chat.php', { action: 'open_project', project_id: projectId }),
    onSuccess: (result) => onOpened(result.channelId),
    onError: (error) => toast(errorText(error, 'No se pudo abrir el canal del proyecto.'), 'error'),
  });
  const visible = (projects.data?.projects ?? []).filter((project) => project.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <CleanModal open onClose={onClose} size="md" icon={<MessagesSquare className="h-4 w-4" />} title="Canal de un proyecto" description="Lo ve todo el que tiene acceso al proyecto.">
      <div className="space-y-2">
        <SearchField value={filter} onChange={setFilter} placeholder="Buscar proyecto" />
        {projects.isLoading && <p className="px-2 py-3 text-xs text-slate-500">Cargando proyectos…</p>}
        <ul className="max-h-72 space-y-0.5 overflow-y-auto">
          {!projects.isLoading && visible.length === 0 && <li className="px-2 py-3 text-xs text-slate-500">No hay proyectos que coincidan.</li>}
          {visible.map((project) => (
            <li key={project.id}>
              <button type="button" disabled={open.isPending} onClick={() => open.mutate(project.id)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm transition hover:bg-slate-50 disabled:opacity-50">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: project.color ?? '#94a3b8' }} />
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </CleanModal>
  );
}

function MembersModal({ channel, staff, meId, onClose }: { channel: ChatChannelDetail; staff: ChatPerson[]; meId: number; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [members, setMembers] = useState<ChatMember[]>(channel.members);
  const [adding, setAdding] = useState<number[]>([]);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['chat-messages', channel.id] });
  const add = useMutation({
    mutationFn: () => apiPost<{ members: ChatMember[] }>('chat.php', { action: 'add_members', channel: channel.id, user_ids: adding.join(',') }),
    onSuccess: (result) => { setMembers(result.members); setAdding([]); refresh(); toast('Personas añadidas.'); },
    onError: (error) => toast(errorText(error, 'No se pudieron añadir.'), 'error'),
  });
  const remove = useMutation({
    mutationFn: (userId: number) => apiPost<{ members: ChatMember[] }>('chat.php', { action: 'remove_member', channel: channel.id, user_id: userId }),
    onSuccess: (result) => { setMembers(result.members); refresh(); },
    onError: (error) => toast(errorText(error, 'No se pudo quitar a la persona.'), 'error'),
  });
  const candidates = staff.filter((person) => !members.some((member) => member.id === person.id));
  return (
    <CleanModal open onClose={onClose} size="md" icon={<Users className="h-4 w-4" />} title={`Miembros de ${channel.title}`} description={`${members.length} personas`}>
      <ul className="space-y-1">
        {members.map((member) => (
          <li key={member.id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
            <Avatar name={member.name} size="sm" />
            <span className="min-w-0 flex-1 truncate text-sm">{member.name}{member.id === meId && <span className="text-slate-400"> (tú)</span>}</span>
            {member.isOwner && <span className="text-[11px] text-slate-400">Gestiona</span>}
            {channel.canManage && member.id !== meId && <button type="button" onClick={() => remove.mutate(member.id)} disabled={remove.isPending} className="rounded p-1 text-slate-300 hover:text-rose-600" title={`Quitar a ${member.name}`} aria-label={`Quitar a ${member.name}`}><X className="h-3.5 w-3.5" /></button>}
          </li>
        ))}
      </ul>
      {channel.canManage && candidates.length > 0 && (
        <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
          <FieldLabel hint={adding.length > 0 ? `${adding.length} seleccionadas` : undefined}>Añadir personas</FieldLabel>
          <PersonPicker people={candidates} selected={adding} onToggle={(id) => setAdding((current) => (current.includes(id) ? current.filter((m) => m !== id) : [...current, id]))} />
          <div className="flex justify-end">
            <LoadingButton type="button" pending={add.isPending} disabled={adding.length === 0} onClick={() => add.mutate()} className="inline-flex h-8 items-center justify-center rounded-full bg-slate-900 px-3 text-xs font-medium text-white shadow-sm hover:bg-slate-800 disabled:opacity-50">Añadir</LoadingButton>
          </div>
        </div>
      )}
    </CleanModal>
  );
}

function EditChannelModal({ channel, onClose }: { channel: ChatChannelDetail; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState(channel.title);
  const [description, setDescription] = useState(channel.description ?? '');
  const save = useMutation({
    mutationFn: () => apiPost('chat.php', { action: 'update_channel', channel: channel.id, name, description }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['chat-bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['chat-messages', channel.id] });
      toast('Canal actualizado.');
      onClose();
    },
    onError: (error) => toast(errorText(error, 'No se pudo guardar.'), 'error'),
  });
  return (
    <CleanModal open onClose={onClose} size="md" icon={<Pencil className="h-4 w-4" />} title="Editar canal"
      footer={<><CleanButton variant="ghost" onClick={onClose}>Cancelar</CleanButton><LoadingButton type="button" pending={save.isPending} disabled={name.trim() === ''} onClick={() => save.mutate()} className="inline-flex h-9 items-center justify-center rounded-full bg-slate-900 px-4 text-sm font-medium text-white shadow-sm hover:bg-slate-800 disabled:opacity-50">Guardar</LoadingButton></>}>
      <div className="space-y-4">
        <div>
          <FieldLabel htmlFor="chat-edit-name">Nombre</FieldLabel>
          <CleanInput id="chat-edit-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoFocus />
        </div>
        <div>
          <FieldLabel htmlFor="chat-edit-description" hint="Opcional">Descripción</FieldLabel>
          <CleanInput id="chat-edit-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={255} />
        </div>
      </div>
    </CleanModal>
  );
}
