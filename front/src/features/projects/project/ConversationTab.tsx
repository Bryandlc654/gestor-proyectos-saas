import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckSquare, ExternalLink, Image as ImageIcon, LifeBuoy, MessageSquare, Pencil, Plus, Reply, Send, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LoadingButton, useConfirm, useToast } from '../../../components/feedback';
import { ErrorState, Select } from '../../../components/ui';
import { apiPostRoot, apiUploadRoot } from '../../../lib/api';
import { COMMENT_IMAGE_ACCEPT, commentImageError } from '../../../lib/upload';
import type { ProjectTabsData } from '../../../types';
import { Avatar, errorMessage, FieldLabel, formatDateTime, ModalActions, ModalShell, PriorityBadge, relativeTime, SegmentedControl, useProject } from './shared';
import { CleanInput as Input } from '../../../components/clean';
import { RichEditor } from '../../../components/editor/LazyRichEditor';
import { RichContent } from '../../../components/editor/RichContent';
import { isEmptyHtml } from '../../../components/editor/html';
import { InlineCommentEditor } from '../../../components/editor/InlineCommentEditor';

type Channel = 'notas' | 'tickets';
type Ticket = ProjectTabsData['tickets'][number];
type ProjectComment = ProjectTabsData['comments'][number];
/** message: HTML seguro para mostrar (editor saneado o texto plano escapado) */
interface TicketReply { id: number; author_name: string; role_label: string; message: string; raw_message: string; created_at: string; edited_at?: string | null; can_delete?: boolean }

const TICKET_STATUS: Record<string, { label: string; className: string }> = {
  abierto: { label: 'Abierto', className: 'bg-amber-50 text-amber-700' },
  en_revision: { label: 'En revisión', className: 'bg-brand-50 text-brand-700' },
  resuelto: { label: 'Resuelto', className: 'bg-emerald-50 text-emerald-700' },
  cerrado: { label: 'Cerrado', className: 'bg-slate-100 text-slate-600' },
};

/** Los endpoints clásicos responden 200 con success:false ante errores; aquí se convierten en excepciones. */
async function ensureOk<T extends { success?: boolean; message?: string }>(promise: Promise<T>): Promise<T> {
  const result = await promise;
  if (result && result.success === false) throw new Error(result.message ?? 'No se pudo completar la acción.');
  return result;
}

export function ConversationTab() {
  const { tabs } = useProject();
  const [searchParams, setSearchParams] = useSearchParams();
  const channel: Channel = searchParams.get('canal') === 'tickets' ? 'tickets' : 'notas';
  const notes = (tabs?.comments ?? []).filter((item) => item.parentId === null).length;
  const openTickets = (tabs?.tickets ?? []).filter((ticket) => ticket.status === 'abierto' || ticket.status === 'en_revision').length;

  return (
    <section className="space-y-4">
      <SegmentedControl<Channel>
        value={channel}
        onChange={(value) => { const next = new URLSearchParams(searchParams); if (value === 'notas') next.delete('canal'); else next.set('canal', value); next.delete('ticket'); setSearchParams(next, { replace: true }); }}
        options={[
          { value: 'notas', label: `Notas y acuerdos${notes ? ` · ${notes}` : ''}` },
          { value: 'tickets', label: `Tickets${openTickets ? ` · ${openTickets} abiertos` : ''}` },
        ]}
      />
      {channel === 'notas' ? <NotesPanel /> : <TicketsPanel />}
    </section>
  );
}

/* ------------------------------------------------------------------ */
function NotesPanel() {
  const { projectId, tabs, perms, refresh } = useProject();
  const toast = useToast();
  const confirm = useConfirm();
  const draftKey = `vertice_note_draft_${projectId}`;
  const [text, setText] = useState(() => { try { return localStorage.getItem(draftKey) ?? ''; } catch { return ''; } });
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [replyText, setReplyText] = useState('');
  // Cambiar la clave vacía el editor (Tiptap solo lee el contenido inicial al montarse)
  const [editorKey, setEditorKey] = useState(0);
  const [editingId, setEditingId] = useState<number | null>(null);

  useEffect(() => {
    try { if (!isEmptyHtml(text)) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey); } catch { /* sin almacenamiento */ }
  }, [text, draftKey]);

  const publish = useMutation({
    mutationFn: ({ content, parentId, file }: { content: string; parentId: number | null; file?: File | null }) => {
      const form = new FormData();
      form.set('action', 'create');
      form.set('project_id', String(projectId));
      form.set('content', content);
      form.set('format', 'html');
      form.set('parent_id', parentId ? String(parentId) : '');
      if (file) form.set('image', file);
      return ensureOk(apiUploadRoot<{ success: boolean; message?: string }>('/api/comments.php', form));
    },
    onSuccess: (_result, vars) => {
      if (vars.parentId) { setReplyTo(null); setReplyText(''); } else { setText(''); setImage(null); setPreview(null); setEditorKey((key) => key + 1); }
      refresh.tabs();
      toast(vars.parentId ? 'Respuesta publicada.' : 'Nota publicada.');
    },
    onError: (error) => toast(errorMessage(error, 'No se pudo publicar.'), 'error'),
  });
  const remove = useMutation({
    mutationFn: (commentId: number) => ensureOk(apiPostRoot<{ success: boolean; message?: string }>('/api/comments.php', { action: 'delete', project_id: projectId, comment_id: commentId })),
    onSuccess: () => { refresh.tabs(); toast('Nota eliminada.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo eliminar.'), 'error'),
  });

  const update = useMutation({
    mutationFn: ({ commentId, content }: { commentId: number; content: string }) => ensureOk(apiPostRoot<{ success: boolean; message?: string }>('/api/comments.php', { action: 'update', project_id: projectId, comment_id: commentId, content, format: 'html' })),
    onSuccess: () => { setEditingId(null); refresh.tabs(); toast('Comentario actualizado.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar el cambio.'), 'error'),
  });

  const comments = tabs?.comments ?? [];
  const threads = comments.filter((item) => item.parentId === null).reverse();
  const replies = comments.reduce<Record<number, ProjectComment[]>>((groups, item) => {
    if (item.parentId) (groups[item.parentId] ??= []).push(item);
    return groups;
  }, {});
  const pickImage = (file: File | null) => {
    const invalid = file ? commentImageError(file) : null;
    if (invalid) { toast(invalid, 'error'); return; }
    setImage(file);
    if (file) { const reader = new FileReader(); reader.onload = () => setPreview(String(reader.result ?? '')); reader.readAsDataURL(file); } else setPreview(null);
  };
  const submitNote = () => { if (!isEmptyHtml(text) || image) publish.mutate({ content: text, parentId: null, file: image }); };
  const submitReply = (parentId: number) => { if (!isEmptyHtml(replyText)) publish.mutate({ content: replyText, parentId }); };
  const canDelete = (item: ProjectComment) => perms.comment && (item.userId === tabs?.currentUserId || perms.moderate);

  return (
    <div className="space-y-4">
      {perms.comment ? (
        <form className="rounded-2xl border border-slate-200/70 bg-white p-3 shadow-2xs" onSubmit={(event) => { event.preventDefault(); submitNote(); }}>
          <RichEditor
            key={editorKey}
            compact
            minHeight={64}
            initialHtml={editorKey === 0 ? text : ''}
            onChange={setText}
            onSubmit={submitNote}
            onPasteFiles={(files) => { const pasted = files.find((file) => file.type.startsWith('image/')); if (!pasted) return false; pickImage(pasted); return true; }}
            placeholder='Escribe una nota, acuerdo o actualización… "@" para mencionar, Ctrl + Enter para publicar'
          />
          {preview && (
            <div className="relative mt-2 inline-block rounded-xl border border-slate-200 bg-slate-50 p-1.5">
              <img src={preview} alt="Vista previa" className="h-20 max-w-xs rounded-lg object-cover" />
              <button type="button" onClick={() => { setImage(null); setPreview(null); }} className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow" aria-label="Quitar imagen"><X className="h-3 w-3" /></button>
            </div>
          )}
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-brand-50 hover:text-brand-600">
              <ImageIcon className="h-4 w-4" />Imagen
              <input type="file" accept={COMMENT_IMAGE_ACCEPT} className="hidden" onChange={(event) => {
                pickImage(event.target.files?.[0] ?? null);
                event.target.value = '';
              }} />
            </label>
            <LoadingButton type="submit" pending={publish.isPending && !publish.variables?.parentId} disabled={isEmptyHtml(text) && !image} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><Send className="h-3 w-3" />Publicar</LoadingButton>
          </div>
        </form>
      ) : (
        <div className="rounded-2xl border border-amber-200/60 bg-amber-50/70 p-4 text-xs text-amber-800">Tienes acceso de solo lectura: puedes ver las notas, pero no publicar.</div>
      )}

      {threads.length === 0 && <p className="py-8 text-center text-xs italic text-slate-500">Todavía no hay notas en este proyecto.</p>}
      {threads.map((item) => {
        const thread = replies[item.id] ?? [];
        return (
          <article key={item.id} className="group rounded-2xl border border-slate-200/70 bg-white p-4 shadow-2xs">
            <div className="flex items-start gap-3">
              <Avatar name={item.user} url={item.avatarUrl} size="h-8 w-8 text-xs" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <h4 className="text-xs font-semibold text-slate-900">{item.user}</h4>
                    <span className="text-xs text-slate-500" title={formatDateTime(item.createdAt)}>{relativeTime(item.createdAt)}</span>
                    {item.editedAt && <span className="text-xs text-slate-400" title={`Editado ${formatDateTime(item.editedAt)}`}>(editado)</span>}
                    {item.taskId && item.taskTitle && <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700"><CheckSquare className="h-3 w-3" /><span className="truncate">{item.taskTitle}</span></span>}
                  </div>
                  {canDelete(item) && editingId !== item.id && (
                    <span className="flex items-center opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                      <button type="button" onClick={() => setEditingId(item.id)} className="rounded p-1 text-slate-300 hover:text-brand-600" title="Editar nota" aria-label="Editar nota"><Pencil className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar nota', description: 'La nota se eliminará del proyecto.', confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(item.id); }} className="rounded p-1 text-slate-300 hover:text-rose-600" title="Eliminar nota" aria-label="Eliminar nota"><Trash2 className="h-3.5 w-3.5" /></button>
                    </span>
                  )}
                </div>
                {editingId === item.id ? (
                  <InlineCommentEditor
                    initialHtml={item.html ?? ''}
                    allowEmpty={Boolean(item.imagePath)}
                    pending={update.isPending}
                    onSave={(content) => update.mutate({ commentId: item.id, content })}
                    onCancel={() => setEditingId(null)}
                  />
                ) : item.content && <RichContent html={item.html ?? ''} className="mt-1 text-slate-600" />}
                {item.imagePath && <a href={item.imagePath} target="_blank" rel="noreferrer"><img src={item.imagePath} alt="Imagen adjunta" className="mt-2.5 max-h-72 rounded-xl border border-slate-200" /></a>}
                {perms.comment && <button type="button" onClick={() => { setReplyTo(replyTo === item.id ? null : item.id); setReplyText(''); }} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"><Reply className="h-3 w-3" />Responder{thread.length > 0 ? ` · ${thread.length}` : ''}</button>}
              </div>
            </div>

            {thread.length > 0 && (
              <div className="ml-11 mt-3 space-y-2 border-l-2 border-slate-100 pl-4">
                {thread.map((reply) => (
                  <div key={reply.id} className="group/reply flex items-start gap-2.5">
                    <Avatar name={reply.user} url={reply.avatarUrl} size="h-6 w-6 text-[9px]" />
                    <div className="min-w-0 flex-1 rounded-xl bg-slate-50 px-3 py-2">
                      <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-800">{reply.user}</span><span className="text-xs text-slate-500" title={formatDateTime(reply.createdAt)}>{relativeTime(reply.createdAt)}{reply.editedAt && <span className="ml-1 text-slate-400" title={`Editado ${formatDateTime(reply.editedAt)}`}>(editado)</span>}</span></div>
                      {editingId === reply.id ? (
                        <InlineCommentEditor
                          initialHtml={reply.html ?? ''}
                          allowEmpty={Boolean(reply.imagePath)}
                          pending={update.isPending}
                          minHeight={44}
                          onSave={(content) => update.mutate({ commentId: reply.id, content })}
                          onCancel={() => setEditingId(null)}
                        />
                      ) : reply.content && <RichContent html={reply.html ?? ''} className="mt-0.5 !text-xs text-slate-600" />}
                      {reply.imagePath && <img src={reply.imagePath} alt="" className="mt-2 max-h-48 rounded-lg border border-slate-200" />}
                    </div>
                    {canDelete(reply) && editingId !== reply.id && (
                      <span className="flex flex-col opacity-0 transition group-hover/reply:opacity-100 focus-within:opacity-100">
                        <button type="button" onClick={() => setEditingId(reply.id)} className="rounded p-1 text-slate-300 hover:text-brand-600" title="Editar respuesta" aria-label="Editar respuesta"><Pencil className="h-3 w-3" /></button>
                        <button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar respuesta', confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(reply.id); }} className="rounded p-1 text-slate-300 hover:text-rose-600" title="Eliminar respuesta" aria-label="Eliminar respuesta"><Trash2 className="h-3 w-3" /></button>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {replyTo === item.id && (
              <form className="ml-11 mt-3 space-y-2 border-l-2 border-slate-100 pl-4" onSubmit={(event) => { event.preventDefault(); submitReply(item.id); }}>
                <RichEditor compact autoFocus minHeight={48} initialHtml="" onChange={setReplyText} onSubmit={() => submitReply(item.id)} placeholder={`Responder a ${item.user}… (Ctrl + Enter para enviar)`} />
                <div className="flex justify-end">
                <LoadingButton type="submit" pending={publish.isPending && publish.variables?.parentId === item.id} disabled={isEmptyHtml(replyText)} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><Send className="h-3 w-3" />Enviar</LoadingButton>
                </div>
              </form>
            )}
          </article>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
function TicketsPanel() {
  const { tabs, perms } = useProject();
  const [searchParams, setSearchParams] = useSearchParams();
  const [scope, setScope] = useState<'abiertos' | 'todos'>('abiertos');
  const [creating, setCreating] = useState(false);
  const tickets = tabs?.tickets ?? [];
  const visible = tickets.filter((ticket) => scope === 'todos' || ticket.status === 'abierto' || ticket.status === 'en_revision');
  const selectedId = Number(searchParams.get('ticket')) || visible[0]?.id || null;
  const selected = tickets.find((ticket) => ticket.id === selectedId) ?? null;
  const select = (ticketId: number) => { const next = new URLSearchParams(searchParams); next.set('ticket', String(ticketId)); setSearchParams(next, { replace: true }); };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl value={scope} onChange={setScope} options={[{ value: 'abiertos', label: 'Abiertos' }, { value: 'todos', label: `Todos (${tickets.length})` }]} />
        {perms.createTickets && <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><Plus className="h-3.5 w-3.5" />Nuevo ticket</button>}
      </div>

      {tickets.length === 0 ? (
        <div className="rounded-2xl p-12 text-center bg-slate-50/70">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"><LifeBuoy className="h-6 w-6" /></div>
          <h3 className="text-sm font-semibold text-slate-800">No hay tickets</h3>
          <p className="mt-1 text-xs text-slate-500">Las incidencias y solicitudes de cambio aparecerán aquí.</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xs">
            {visible.length === 0 && <p className="px-4 py-10 text-center text-xs text-slate-500">No hay tickets abiertos. 🎉</p>}
            <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto">
              {visible.map((ticket) => {
                const status = TICKET_STATUS[ticket.status] ?? TICKET_STATUS.abierto;
                const active = ticket.id === selected?.id;
                return (
                  <li key={ticket.id}>
                    <button type="button" onClick={() => select(ticket.id)} className={`w-full px-4 py-3 text-left transition ${active ? 'bg-brand-50/70' : 'hover:bg-slate-50'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-500">#TK-{ticket.id}</span>
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${status.className}`}>{status.label}</span>
                      </div>
                      <p className={`mt-1 truncate text-xs font-semibold ${active ? 'text-brand-800' : 'text-slate-800'}`}>{ticket.title}</p>
                      <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        <span>{relativeTime(ticket.createdAt)}</span>
                        {ticket.repliesCount > 0 && <span className="inline-flex items-center gap-0.5"><MessageSquare className="h-3 w-3" />{ticket.repliesCount}</span>}
                        <span className="capitalize">· {ticket.priority}</span>
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          {selected ? <TicketDetail key={selected.id} ticket={selected} /> : <div className="rounded-2xl p-10 text-center text-xs text-slate-500 bg-slate-50/70">Selecciona un ticket para ver la conversación.</div>}
        </div>
      )}

      {creating && <NewTicketModal onClose={() => setCreating(false)} onCreated={() => setScope('abiertos')} />}
    </div>
  );
}

function TicketDetail({ ticket }: { ticket: Ticket }) {
  const { projectId, perms, refresh, preview } = useProject();
  const toast = useToast();
  const confirm = useConfirm();
  const [message, setMessage] = useState('');
  const [replyEditorKey, setReplyEditorKey] = useState(0);
  const [editingReplyId, setEditingReplyId] = useState<number | null>(null);
  const [editingDescription, setEditingDescription] = useState(false);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const repliesQuery = useQuery({
    queryKey: ['ticket-replies', projectId, ticket.id],
    queryFn: () => ensureOk(apiPostRoot<{ success: boolean; replies: TicketReply[] }>('/api/tickets.php', { action: 'list_replies', project_id: projectId, ticket_id: ticket.id })).then((result) => result.replies ?? []),
  });
  const reply = useMutation({
    mutationFn: (text: string) => ensureOk(apiPostRoot<{ success: boolean }>('/api/tickets.php', { action: 'add_reply', project_id: projectId, ticket_id: ticket.id, message: text, format: 'html' })),
    onSuccess: () => { setMessage(''); setReplyEditorKey((key) => key + 1); void repliesQuery.refetch(); refresh.tabs(); },
    onError: (error) => toast(errorMessage(error, 'No se pudo enviar la respuesta.'), 'error'),
  });
  const setStatus = useMutation({
    mutationFn: (status: string) => ensureOk(apiPostRoot<{ success: boolean }>('/api/tickets.php', { action: 'update_status', project_id: projectId, ticket_id: ticket.id, status })),
    onSuccess: () => { refresh.tabs(); toast('Estado del ticket actualizado.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo cambiar el estado.'), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => ensureOk(apiPostRoot<{ success: boolean }>('/api/tickets.php', { action: 'delete', project_id: projectId, ticket_id: ticket.id })),
    onSuccess: () => { refresh.tabs(); toast('Ticket eliminado.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo eliminar el ticket.'), 'error'),
  });
  const updateTitle = useMutation({
    mutationFn: (title: string) => ensureOk(apiPostRoot<{ success: boolean }>('/api/tickets.php', { action: 'update_title', project_id: projectId, ticket_id: ticket.id, title })),
    onSuccess: () => { setTitleDraft(null); refresh.tabs(); toast('Asunto actualizado.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar el asunto.'), 'error'),
  });
  const saveTitle = () => {
    const next = (titleDraft ?? '').trim();
    if (next === '' || updateTitle.isPending) return;
    if (next === ticket.title) { setTitleDraft(null); return; }
    updateTitle.mutate(next);
  };
  const updateDescription = useMutation({
    mutationFn: (html: string) => ensureOk(apiPostRoot<{ success: boolean }>('/api/tickets.php', { action: 'update_description', project_id: projectId, ticket_id: ticket.id, description: html, format: 'html' })),
    onSuccess: () => { setEditingDescription(false); refresh.tabs(); toast('Descripción actualizada.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar la descripción.'), 'error'),
  });
  const updateReply = useMutation({
    mutationFn: ({ replyId, text }: { replyId: number; text: string }) => ensureOk(apiPostRoot<{ success: boolean }>('/api/tickets.php', { action: 'update_reply', project_id: projectId, reply_id: replyId, message: text, format: 'html' })),
    onSuccess: () => { setEditingReplyId(null); void repliesQuery.refetch(); toast('Respuesta actualizada.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar el cambio.'), 'error'),
  });
  const removeReply = useMutation({
    mutationFn: (replyId: number) => ensureOk(apiPostRoot<{ success: boolean }>('/api/tickets.php', { action: 'delete_reply', project_id: projectId, reply_id: replyId })),
    onSuccess: () => { void repliesQuery.refetch(); refresh.tabs(); toast('Respuesta eliminada.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo eliminar la respuesta.'), 'error'),
  });
  const status = TICKET_STATUS[ticket.status] ?? TICKET_STATUS.abierto;
  const sendReply = () => { if (!isEmptyHtml(message) && !reply.isPending) reply.mutate(message); };
  const submit = (event: FormEvent) => { event.preventDefault(); sendReply(); };

  return (
    <div className="flex min-h-[24rem] flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xs">
      <div className="space-y-2 border-b border-slate-100 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-xs font-semibold text-slate-500">#TK-{ticket.id}</p>
            {titleDraft !== null ? (
              <form onSubmit={(event) => { event.preventDefault(); saveTitle(); }} className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <input
                  value={titleDraft}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setTitleDraft(null); } }}
                  maxLength={200}
                  autoFocus
                  aria-label="Asunto del ticket"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-semibold text-slate-900 focus:border-brand-300 focus:outline-none"
                />
                <button type="button" onClick={() => setTitleDraft(null)} disabled={updateTitle.isPending} className="inline-flex h-7 items-center rounded-full px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-50">Cancelar</button>
                <LoadingButton type="submit" pending={updateTitle.isPending} pendingLabel="Guardando…" disabled={titleDraft.trim() === ''} className="inline-flex h-7 items-center justify-center whitespace-nowrap rounded-full bg-slate-900 px-3 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">Guardar</LoadingButton>
              </form>
            ) : (
              <div className="group/title flex items-start gap-1.5">
                <h3 className="text-base font-semibold text-slate-900">{ticket.title}</h3>
                {ticket.canEdit && !preview && <button type="button" onClick={() => setTitleDraft(ticket.title)} className="mt-0.5 rounded p-1 text-slate-300 opacity-0 transition hover:text-brand-600 group-hover/title:opacity-100 focus:opacity-100" title="Editar asunto" aria-label="Editar asunto"><Pencil className="h-3.5 w-3.5" /></button>}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {perms.changeTicketStatus ? (
              <Select value={ticket.status} disabled={setStatus.isPending} onChange={(event) => setStatus.mutate(event.target.value)} aria-label="Estado del ticket" className="text-xs font-semibold h-9">
                {Object.entries(TICKET_STATUS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
              </Select>
            ) : <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.className}`}>{status.label}</span>}
            {perms.deleteTickets && <button type="button" onClick={async () => { if (await confirm({ title: 'Eliminar ticket', description: ticket.title, confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(); }} className="rounded-full p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Eliminar ticket"><Trash2 className="h-4 w-4" /></button>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <PriorityBadge priority={ticket.priority} />
          <span>Reportado por <strong className="text-slate-600">{ticket.externalRequesterName || ticket.user || 'Sistema'}</strong></span>
          <span>{formatDateTime(ticket.createdAt)}</span>
          {ticket.externalSource && <span className="rounded-full bg-violet-50 px-2 py-0.5 font-semibold text-violet-700">API · {ticket.externalSource}</span>}
          {ticket.externalUrl && <a href={ticket.externalUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-600"><ExternalLink className="h-3 w-3" />Ver en origen</a>}
        </div>
        {editingDescription ? (
          <InlineCommentEditor
            initialHtml={ticket.descriptionHtml ?? ''}
            pending={updateDescription.isPending}
            minHeight={90}
            onSave={(html) => updateDescription.mutate(html)}
            onCancel={() => setEditingDescription(false)}
          />
        ) : (
          <div className="group/desc relative">
            <RichContent html={ticket.descriptionHtml ?? ''} className="pt-1 text-slate-600" />
            <div className="mt-1 flex items-center gap-2">
              {ticket.descriptionEditedAt && <span className="text-xs text-slate-400" title={`Editado ${formatDateTime(ticket.descriptionEditedAt)}`}>(editado)</span>}
              {ticket.canEdit && !preview && <button type="button" onClick={() => setEditingDescription(true)} className="inline-flex items-center gap-1 rounded px-1 text-xs font-medium text-slate-400 transition hover:text-brand-600" title="Editar descripción"><Pencil className="h-3 w-3" />Editar descripción</button>}
            </div>
          </div>
        )}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/50 p-5">
        {repliesQuery.isLoading && <p className="text-xs text-slate-500">Cargando conversación…</p>}
        {repliesQuery.data?.length === 0 && <p className="text-center text-xs text-slate-500">Sin respuestas todavía.</p>}
        {repliesQuery.data?.map((item) => (
          <div key={item.id} className="group/reply flex items-start gap-2.5">
            <Avatar name={item.author_name} size="h-7 w-7 text-[10px]" />
            <div className="min-w-0 flex-1 rounded-xl border border-slate-200/70 bg-white px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">{item.author_name} {item.role_label && <span className="ml-1 font-medium text-slate-400">· {item.role_label}</span>}</span>
                <span className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-500" title={formatDateTime(item.created_at)}>{relativeTime(item.created_at)}</span>
                  {item.edited_at && <span className="text-xs text-slate-400" title={`Editado ${item.edited_at}`}>(editado)</span>}
                  {item.can_delete && !preview && editingReplyId !== item.id && <button type="button" onClick={() => setEditingReplyId(item.id)} className="rounded p-0.5 text-slate-300 opacity-0 transition hover:text-brand-600 group-hover/reply:opacity-100 focus:opacity-100" title="Editar respuesta" aria-label="Editar respuesta"><Pencil className="h-3 w-3" /></button>}
                  {item.can_delete && !preview && <button type="button" disabled={removeReply.isPending} onClick={async () => { if (await confirm({ title: 'Eliminar respuesta', description: 'La respuesta se quitará de la conversación del ticket.', confirmLabel: 'Eliminar', tone: 'danger' })) removeReply.mutate(item.id); }} className="rounded p-0.5 text-slate-300 opacity-0 transition hover:text-rose-600 group-hover/reply:opacity-100 focus:opacity-100" title="Eliminar respuesta"><Trash2 className="h-3 w-3" /></button>}
                </span>
              </div>
              {editingReplyId === item.id ? (
                <InlineCommentEditor
                  initialHtml={item.message}
                  pending={updateReply.isPending}
                  minHeight={44}
                  onSave={(text) => updateReply.mutate({ replyId: item.id, text })}
                  onCancel={() => setEditingReplyId(null)}
                />
              ) : <RichContent html={item.message} className="mt-0.5 !text-xs text-slate-600" />}
            </div>
          </div>
        ))}
      </div>

      {perms.createTickets && (
        <form onSubmit={submit} className="space-y-2 border-t border-slate-100 p-3">
          <RichEditor key={replyEditorKey} compact minHeight={48} initialHtml="" onChange={setMessage} onSubmit={sendReply} placeholder='Escribe una respuesta… "@" para mencionar, Ctrl + Enter para enviar' />
          <div className="flex justify-end">
          <LoadingButton type="submit" pending={reply.isPending} disabled={isEmptyHtml(message)} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><Send className="h-3 w-3" />Enviar</LoadingButton>
          </div>
        </form>
      )}
    </div>
  );
}

function NewTicketModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { projectId, refresh } = useProject();
  const toast = useToast();
  const [description, setDescription] = useState('');
  const [descriptionMissing, setDescriptionMissing] = useState(false);
  const create = useMutation({
    mutationFn: (body: Record<string, string>) => ensureOk(apiPostRoot<{ success: boolean }>('/api/tickets.php', { action: 'create', project_id: projectId, format: 'html', ...body })),
    onSuccess: () => { refresh.tabs(); toast('Ticket creado.'); onCreated(); onClose(); },
  });
  return (
    <ModalShell title="Nuevo ticket" subtitle="Reporta una incidencia o solicitud" onClose={onClose}>
      <form className="space-y-3 p-6" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        if (isEmptyHtml(description)) { setDescriptionMissing(true); return; }
        create.mutate({ title: String(form.get('title') ?? ''), description, priority: String(form.get('priority') ?? 'media') });
      }}>
        <div><FieldLabel>Asunto *</FieldLabel><Input name="title" required maxLength={200} autoFocus  /></div>
        <div>
          <FieldLabel>Descripción *</FieldLabel>
          <RichEditor compact minHeight={110} initialHtml="" onChange={(html) => { setDescription(html); if (!isEmptyHtml(html)) setDescriptionMissing(false); }} placeholder='Describe la incidencia o el cambio… "@" para mencionar' />
          {descriptionMissing && <p className="mt-1 text-xs text-rose-600">La descripción es obligatoria.</p>}
        </div>
        <div><FieldLabel>Prioridad</FieldLabel><Select name="priority" defaultValue="media" className="w-full h-9"><option value="baja">Baja</option><option value="media">Media</option><option value="alta">Alta</option><option value="critica">Crítica</option></Select></div>
        {create.isError && <ErrorState message={errorMessage(create.error, 'No se pudo crear el ticket.')} />}
        <ModalActions onCancel={onClose}><LoadingButton type="submit" pending={create.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Crear ticket</LoadingButton></ModalActions>
      </form>
    </ModalShell>
  );
}
