import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BookOpen, ChevronRight, FilePlus2, History, LayoutTemplate, Lock, Pencil, Pin, PinOff, Search, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useConfirm, useToast } from '../../components/feedback';
import { Card, EmptyState, ErrorState, Input, Select, Skeleton } from '../../components/ui';
import { useBootstrap } from '../auth/BootstrapProvider';
import { RichEditor } from '../../components/editor/LazyRichEditor';
import { Backlinks, RichContent } from '../../components/editor/RichContent';
import { SaveTemplateModal, TemplatePicker } from '../../components/editor/TemplatePicker';
import { apiGet, apiPost } from '../../lib/api';
import type { WikiNode, WikiPageData, WikiRevision } from '../../types';
import { errorMessage, formatDateTime, ModalShell } from '../projects/project/shared';

interface TreeData { pages: WikiNode[]; canManage: boolean }

function childrenOf(pages: WikiNode[], parentId: number | null): WikiNode[] {
  return pages.filter((page) => page.parentId === parentId);
}

function breadcrumbs(pages: WikiNode[], id: number): WikiNode[] {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const trail: WikiNode[] = [];
  let cursor = byId.get(id);
  while (cursor && trail.length < 10) {
    trail.unshift(cursor);
    cursor = cursor.parentId !== null ? byId.get(cursor.parentId) : undefined;
  }
  return trail;
}

export function WikiPage() {
  const { pageId } = useParams();
  const selectedId = pageId ? Number(pageId) : null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null);
  const [newParent, setNewParent] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<{ title: string; html: string }>({ title: '', html: '' });
  const treeQuery = useQuery({ queryKey: ['wiki', 'tree'], queryFn: () => apiGet<TreeData>('wiki.php') });
  const searchQuery = useQuery({
    queryKey: ['wiki', 'search', search.trim()],
    queryFn: () => apiGet<{ results: Array<{ id: number; title: string; snippet: string }> }>('wiki.php', { q: search.trim() }),
    enabled: search.trim().length >= 2,
  });

  const pages = treeQuery.data?.pages ?? [];
  const firstPage = useMemo(() => childrenOf(pages, null)[0], [pages]);
  useEffect(() => {
    if (!selectedId && firstPage && !editing) navigate(`/wiki/${firstPage.id}`, { replace: true });
  }, [selectedId, firstPage, editing, navigate]);

  const seed = useMutation({
    mutationFn: () => apiPost<{ message: string }>('wiki.php', { action: 'seed' }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['wiki'] }); toast(result.message); },
    onError: (error) => toast(errorMessage(error, 'No se pudieron crear las páginas.'), 'error'),
  });

  if (treeQuery.isLoading) return <Skeleton className="h-96" />;
  if (treeQuery.error || !treeQuery.data) return <ErrorState message={errorMessage(treeQuery.error, 'No se pudo cargar la wiki.')} />;
  const { canManage } = treeQuery.data;

  const startNew = (parentId: number | null) => { setNewParent(parentId); setPicking(true); };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900"><BookOpen className="h-5 w-5 text-brand-600" />Wiki interna</h1>
          <p className="mt-0.5 text-xs text-slate-500">Procesos, guías y checklists del equipo. Los clientes no tienen acceso.</p>
        </div>
        <button type="button" onClick={() => startNew(null)} className="inline-flex items-center gap-1.5 self-start rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-brand-500/25 hover:bg-brand-700"><FilePlus2 className="h-3.5 w-3.5" />Nueva página</button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card className="h-fit p-3 lg:sticky lg:top-4">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar en la wiki" className="!pl-8" aria-label="Buscar en la wiki" />
          </div>
          {search.trim().length >= 2 ? (
            <ul className="space-y-1">
              {(searchQuery.data?.results ?? []).map((result) => (
                <li key={result.id}>
                  <Link to={`/wiki/${result.id}`} onClick={() => { setSearch(''); setEditing(null); }} className="block rounded-lg px-2 py-1.5 hover:bg-slate-50">
                    <p className="truncate text-xs font-medium text-slate-800">{result.title}</p>
                    <p className="line-clamp-2 text-[11px] text-slate-400">{result.snippet}</p>
                  </Link>
                </li>
              ))}
              {searchQuery.data && searchQuery.data.results.length === 0 && <li className="px-2 py-3 text-[11px] text-slate-400">Sin resultados.</li>}
            </ul>
          ) : pages.length === 0 ? (
            <p className="px-2 py-3 text-[11px] text-slate-400">Aún no hay páginas.</p>
          ) : (
            <TreeList pages={pages} parentId={null} selectedId={selectedId} depth={0} onSelect={() => setEditing(null)} />
          )}
        </Card>

        <div className="min-w-0">
          {editing === 'new' ? (
            <WikiEditor key={`new-${draft.title}-${draft.html.length}`} pages={pages} canManage={canManage} page={null} draft={draft} defaultParent={newParent} onDone={(id) => { setEditing(null); if (id) navigate(`/wiki/${id}`); }} />
          ) : pages.length === 0 ? (
            <EmptyState
              title="Empieza la wiki de tu agencia"
              description="Documenta cómo trabajáis para que nadie dependa de preguntar: onboarding, checklists, guías de marca…"
              action={(
                <div className="flex flex-wrap justify-center gap-2">
                  {canManage && <button type="button" disabled={seed.isPending} onClick={() => seed.mutate()} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"><Sparkles className="h-3.5 w-3.5" />Crear páginas de ejemplo</button>}
                  <button type="button" onClick={() => startNew(null)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700">Página en blanco</button>
                </div>
              )}
            />
          ) : selectedId ? (
            <PageView key={selectedId} id={selectedId} pages={pages} canManage={canManage} editing={editing === 'edit'} setEditing={(value) => setEditing(value ? 'edit' : null)} onAddChild={() => startNew(selectedId)} />
          ) : null}
        </div>
      </div>
      {picking && <TemplatePicker scope="wiki" onClose={() => setPicking(false)} onPick={(result) => { setDraft(result); setPicking(false); setEditing('new'); }} />}
    </div>
  );
}

function TreeList({ pages, parentId, selectedId, depth, onSelect }: { pages: WikiNode[]; parentId: number | null; selectedId: number | null; depth: number; onSelect: () => void }) {
  const items = childrenOf(pages, parentId);
  if (items.length === 0) return null;
  return (
    <ul className={depth > 0 ? 'ml-3 border-l border-slate-100 pl-1.5' : ''}>
      {items.map((page) => (
        <li key={page.id}>
          <Link to={`/wiki/${page.id}`} onClick={onSelect} className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs ${page.id === selectedId ? 'bg-brand-50 font-semibold text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}>
            <span className="min-w-0 flex-1 truncate">{page.title}</span>
            {page.pinned && <Pin className="h-3 w-3 shrink-0 text-amber-500" />}
            {page.visibility === 'managers' && <Lock className="h-3 w-3 shrink-0 text-slate-400" />}
          </Link>
          <TreeList pages={pages} parentId={page.id} selectedId={selectedId} depth={depth + 1} onSelect={onSelect} />
        </li>
      ))}
    </ul>
  );
}

function PageView({ id, pages, canManage, editing, setEditing, onAddChild }: { id: number; pages: WikiNode[]; canManage: boolean; editing: boolean; setEditing: (value: boolean) => void; onAddChild: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const bootstrap = useBootstrap();
  const [showHistory, setShowHistory] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const query = useQuery({ queryKey: ['wiki', 'page', id], queryFn: () => apiGet<{ page: WikiPageData }>('wiki.php', { page_id: id }) });

  const action = useMutation({
    mutationFn: (body: Record<string, string | number>) => apiPost<{ message?: string }>('wiki.php', { ...body, page_id: id }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['wiki'] }); if (result.message) toast(result.message); },
    onError: (error) => toast(errorMessage(error, 'No se pudo completar la acción.'), 'error'),
  });

  if (query.isLoading) return <Skeleton className="h-96" />;
  if (query.error || !query.data) return <ErrorState message={errorMessage(query.error, 'No se pudo cargar la página.')} />;
  const page = query.data.page;
  if (editing) return <WikiEditor pages={pages} canManage={canManage} page={page} defaultParent={page.parentId} onDone={() => setEditing(false)} />;

  const remove = async () => {
    if (await confirm({ title: `Eliminar "${page.title}"`, description: 'Sus subpáginas pasarán al nivel superior. Esta acción no se puede deshacer.', confirmLabel: 'Eliminar', tone: 'danger' })) {
      action.mutate({ action: 'delete' }, { onSuccess: () => navigate('/wiki', { replace: true }) });
    }
  };
  const canDelete = canManage || page.createdById === bootstrap.user.id;

  return (
    <Card className="p-5 sm:p-7">
      <nav className="mb-3 flex flex-wrap items-center gap-1 text-[11px] text-slate-400" aria-label="Ruta">
        {breadcrumbs(pages, page.id).map((crumb, index, list) => (
          <span key={crumb.id} className="inline-flex items-center gap-1">
            {index > 0 && <ChevronRight className="h-3 w-3" />}
            {index === list.length - 1 ? <span className="text-slate-600">{crumb.title}</span> : <Link to={`/wiki/${crumb.id}`} className="hover:text-brand-600">{crumb.title}</Link>}
          </span>
        ))}
      </nav>
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-slate-900">{page.title}{page.visibility === 'managers' && <Lock className="h-4 w-4 text-slate-400" aria-label="Solo administradores y PM" />}</h2>
          <p className="mt-1 text-[11px] text-slate-400">Actualizada {formatDateTime(page.updatedAt)}{page.updatedBy ? ` por ${page.updatedBy}` : ''} · versión {page.revision}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-brand-700"><Pencil className="h-3 w-3" />Editar</button>
          <button type="button" onClick={onAddChild} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"><FilePlus2 className="h-3 w-3" />Subpágina</button>
          <button type="button" onClick={() => setShowHistory(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"><History className="h-3 w-3" />Historial</button>
          {canManage && page.html.trim() !== '' && <button type="button" onClick={() => setSavingTemplate(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50" title="Usar esta página como plantilla para otras"><LayoutTemplate className="h-3 w-3" />Plantilla</button>}
          {canManage && (
            <>
              <button type="button" onClick={() => action.mutate({ action: 'pin', pinned: page.pinned ? 0 : 1 })} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50" title={page.pinned ? 'Desfijar' : 'Fijar arriba'}>{page.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}</button>
              <button type="button" onClick={() => action.mutate({ action: 'move', direction: 'up' })} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50" title="Subir en el índice"><ArrowUp className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={() => action.mutate({ action: 'move', direction: 'down' })} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50" title="Bajar en el índice"><ArrowDown className="h-3.5 w-3.5" /></button>
            </>
          )}
          {canDelete && <button type="button" onClick={() => void remove()} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50" title="Eliminar"><Trash2 className="h-3.5 w-3.5" /></button>}
        </div>
      </div>
      {page.html.trim() === ''
        ? <p className="py-10 text-center text-xs text-slate-400">Esta página está vacía. Pulsa Editar para escribir.</p>
        : <RichContent html={page.html} className="mt-5" />}
      {childrenOf(pages, page.id).length > 0 && (
        <div className="mt-8 border-t border-slate-100 pt-4">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Subpáginas</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {childrenOf(pages, page.id).map((child) => <Link key={child.id} to={`/wiki/${child.id}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:border-brand-300 hover:text-brand-700">{child.title}</Link>)}
          </div>
        </div>
      )}
      <Backlinks target={`wiki:${page.id}`} />
      {showHistory && <HistoryModal page={page} onClose={() => setShowHistory(false)} />}
      {savingTemplate && <SaveTemplateModal html={page.html} defaultName={page.title} defaultScope="wiki" onClose={() => setSavingTemplate(false)} />}
    </Card>
  );
}

function HistoryModal({ page, onClose }: { page: WikiPageData; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [openId, setOpenId] = useState<number | null>(null);
  const query = useQuery({ queryKey: ['wiki', 'revisions', page.id], queryFn: () => apiGet<{ revisions: WikiRevision[] }>('wiki.php', { revisions: page.id }) });
  const restore = useMutation({
    mutationFn: (revisionId: number) => apiPost<{ message: string }>('wiki.php', { action: 'restore', page_id: page.id, revision_id: revisionId }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['wiki'] }); toast(result.message); onClose(); },
    onError: (error) => toast(errorMessage(error, 'No se pudo restaurar.'), 'error'),
  });

  return (
    <ModalShell title="Historial de versiones" subtitle={page.title} onClose={onClose} wide>
      <div className="p-4">
        {query.isLoading && <Skeleton className="h-40" />}
        {query.data && query.data.revisions.length === 0 && <p className="py-8 text-center text-xs text-slate-400">Todavía no hay versiones anteriores.</p>}
        <ul className="space-y-2">
          {query.data?.revisions.map((revision) => (
            <li key={revision.id} className="rounded-xl border border-slate-200">
              <div className="flex items-center gap-2 px-3 py-2">
                <button type="button" onClick={() => setOpenId(openId === revision.id ? null : revision.id)} className="min-w-0 flex-1 text-left">
                  <p className="truncate text-xs font-medium text-slate-800">Versión {revision.revision} · {revision.title}</p>
                  <p className="text-[11px] text-slate-400">{formatDateTime(revision.createdAt)}{revision.user ? ` · ${revision.user}` : ''}</p>
                </button>
                <button type="button" disabled={restore.isPending} onClick={async () => { if (await confirm({ title: `Restaurar la versión ${revision.revision}`, description: 'La versión actual se guardará en el historial, así que podrás volver a ella.', confirmLabel: 'Restaurar' })) restore.mutate(revision.id); }} className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50">Restaurar</button>
              </div>
              {openId === revision.id && <RichContent html={revision.html} className="border-t border-slate-100 px-4 py-3" />}
            </li>
          ))}
        </ul>
      </div>
    </ModalShell>
  );
}

function WikiEditor({ pages, canManage, page, draft, defaultParent, onDone }: { pages: WikiNode[]; canManage: boolean; page: WikiPageData | null; draft?: { title: string; html: string }; defaultParent: number | null; onDone: (id?: number) => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const initialTitle = page?.title ?? draft?.title ?? '';
  const initialHtml = page?.html ?? draft?.html ?? '';
  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialHtml);
  const [visibility, setVisibility] = useState(page?.visibility ?? 'team');
  const [parentId, setParentId] = useState<number>(defaultParent ?? 0);

  // No se puede mover una página dentro de sí misma ni de sus descendientes.
  const blocked = useMemo(() => {
    const set = new Set<number>();
    if (!page) return set;
    const walk = (id: number) => { set.add(id); pages.filter((item) => item.parentId === id).forEach((child) => walk(child.id)); };
    walk(page.id);
    return set;
  }, [page, pages]);

  const save = useMutation({
    mutationFn: () => apiPost<{ id?: number; message: string }>('wiki.php', page
      ? { action: 'update', page_id: page.id, revision: page.revision, title, content, format: 'html', visibility, parent_id: parentId }
      : { action: 'create', title, content, format: 'html', visibility, parent_id: parentId }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['wiki'] }); void queryClient.invalidateQueries({ queryKey: ['backlinks'] }); toast(result.message); onDone(result.id); },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar.'), 'error'),
  });

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (title.trim() === '') { toast('Escribe un título para la página.', 'error'); return; }
    if (!save.isPending) save.mutate();
  };
  const dirty = title !== initialTitle || content !== initialHtml;

  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  return (
    <Card className="p-5 sm:p-6">
      <form onSubmit={submit} className="space-y-4">
        <input required maxLength={180} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título de la página" aria-label="Título" className="w-full border-0 bg-transparent px-0 text-2xl font-semibold tracking-tight text-slate-900 placeholder:text-slate-300 focus:outline-none" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select value={parentId} onChange={(e) => setParentId(Number(e.target.value))} aria-label="Página superior">
            <option value={0}>Sin página superior (raíz)</option>
            {pages.filter((item) => !blocked.has(item.id)).map((item) => <option key={item.id} value={item.id}>{breadcrumbs(pages, item.id).map((crumb) => crumb.title).join(' › ')}</option>)}
          </Select>
          <Select value={visibility} onChange={(e) => setVisibility(e.target.value as 'team' | 'managers')} disabled={!canManage} aria-label="Visibilidad">
            <option value="team">Visible para todo el equipo</option>
            <option value="managers">Solo administradores y PM</option>
          </Select>
        </div>
        <RichEditor initialHtml={initialHtml} onChange={setContent} onSave={() => submit()} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-400">Ctrl+S para guardar · "/" bloques · "@" menciones</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => onDone()} className="rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100">Cancelar</button>
            <button type="submit" disabled={save.isPending} className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{save.isPending ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </div>
      </form>
    </Card>
  );
}
