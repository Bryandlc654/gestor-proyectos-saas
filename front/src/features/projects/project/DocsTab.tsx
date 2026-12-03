import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FilePlus2, FileText, LayoutTemplate, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useConfirm, useToast } from '../../../components/feedback';
import { ErrorState, Skeleton } from '../../../components/ui';
import { CleanCard as Card } from '../../../components/clean';
import { RichEditor } from '../../../components/editor/LazyRichEditor';
import { Backlinks, RichContent, type Backlink } from '../../../components/editor/RichContent';
import { SaveTemplateModal, TemplatePicker } from '../../../components/editor/TemplatePicker';
import { apiGet, apiPost } from '../../../lib/api';
import { useBootstrap } from '../../auth/BootstrapProvider';
import { errorMessage, formatDateTime, useProject } from './shared';

interface DocSummary { id: number; title: string; excerpt: string; createdById: number | null; updatedBy: string | null; updatedAt: string }
interface DocDetail { id: number; title: string; html: string; revision: number; createdById: number | null; createdBy: string | null; updatedBy: string | null; createdAt: string; updatedAt: string }
interface DocsData { docs: DocSummary[]; backlinks: Backlink[]; canManage: boolean }

/** Documentos internos del proyecto (solo equipo): actas, briefs, informes… con el editor por bloques. */
export function DocsTab() {
  const { projectId } = useProject();
  const [searchParams, setSearchParams] = useSearchParams();
  const docParam = searchParams.get('doc');
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<{ title: string; html: string } | null>(null);
  const query = useQuery({ queryKey: ['project-docs', projectId], queryFn: () => apiGet<DocsData>('project-docs.php', { project_id: projectId }) });

  const openDoc = (id: number | null) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set('doc', String(id)); else next.delete('doc');
    setSearchParams(next);
  };

  if (query.isLoading) return <Skeleton className="h-72" />;
  if (query.error || !query.data) return <ErrorState message={errorMessage(query.error, 'No se pudieron cargar los documentos.')} />;
  const data = query.data;

  if (draft) {
    return <DocEditor projectId={projectId} doc={null} draft={draft} onDone={(id) => { setDraft(null); if (id) openDoc(id); }} />;
  }
  if (docParam) {
    return <DocView key={docParam} projectId={projectId} docId={Number(docParam)} canManage={data.canManage} onBack={() => openDoc(null)} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">Documentos internos del equipo: briefs, actas, informes… Los clientes no los ven.</p>
        <button type="button" onClick={() => setPicking(true)} className="self-start inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs"><FilePlus2 className="h-3.5 w-3.5" />Nuevo documento</button>
      </div>
      {data.docs.length === 0 ? (
        <Card className="p-10 text-center">
          <FileText className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-800">Aún no hay documentos</p>
          <p className="mt-1 text-xs text-slate-500">Empieza con una plantilla: brief interno, acta de reunión, informe mensual o checklist de lanzamiento.</p>
          <button type="button" onClick={() => setPicking(true)} className="mt-4 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Crear documento</button>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.docs.map((doc) => (
            <button key={doc.id} type="button" onClick={() => openDoc(doc.id)} className="rounded-2xl border border-slate-200/70 bg-white p-4 text-left shadow-2xs transition hover:border-brand-300 hover:shadow-sm">
              <p className="flex items-center gap-2 truncate text-sm font-semibold text-slate-900"><FileText className="h-4 w-4 shrink-0 text-brand-600" />{doc.title}</p>
              <p className="mt-1.5 line-clamp-2 min-h-[2.2em] text-xs text-slate-500">{doc.excerpt || 'Sin contenido'}</p>
              <p className="mt-2 text-xs text-slate-500">{formatDateTime(doc.updatedAt)}{doc.updatedBy ? ` · ${doc.updatedBy}` : ''}</p>
            </button>
          ))}
        </div>
      )}
      <Card className="px-4 pb-4">
        <Backlinks items={data.backlinks} title="Este proyecto se menciona en" />
        {data.backlinks.length === 0 && <p className="pt-4 text-xs text-slate-500">Cuando alguien mencione este proyecto con "@" en la wiki u otros documentos, aparecerá aquí.</p>}
      </Card>
      {picking && <TemplatePicker scope="doc" projectId={projectId} onClose={() => setPicking(false)} onPick={(result) => { setPicking(false); setDraft(result); }} />}
    </div>
  );
}

function DocView({ projectId, docId, canManage, onBack }: { projectId: number; docId: number; canManage: boolean; onBack: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const bootstrap = useBootstrap();
  const [editing, setEditing] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const query = useQuery({ queryKey: ['project-doc', projectId, docId], queryFn: () => apiGet<{ doc: DocDetail }>('project-docs.php', { project_id: projectId, doc_id: docId }) });
  const remove = useMutation({
    mutationFn: () => apiPost<{ message: string }>('project-docs.php', { action: 'delete', project_id: projectId, doc_id: docId }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['project-docs', projectId] }); toast(result.message); onBack(); },
    onError: (error) => toast(errorMessage(error, 'No se pudo eliminar.'), 'error'),
  });

  if (query.isLoading) return <Skeleton className="h-72" />;
  if (query.error || !query.data) return <ErrorState message={errorMessage(query.error, 'No se pudo cargar el documento.')} />;
  const doc = query.data.doc;
  if (editing) return <DocEditor projectId={projectId} doc={doc} onDone={() => setEditing(false)} />;

  const isManagerRole = bootstrap.user.role === 'admin' || bootstrap.user.role === 'project_manager';
  const canDelete = canManage || doc.createdById === bootstrap.user.id;

  return (
    <Card className="p-5 sm:p-7">
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-brand-600"><ArrowLeft className="h-3.5 w-3.5" />Todos los documentos</button>
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">{doc.title}</h2>
          <p className="mt-1 text-xs text-slate-500">Actualizado {formatDateTime(doc.updatedAt)}{doc.updatedBy ? ` por ${doc.updatedBy}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-7 px-2.5 text-xs"><Pencil className="h-3 w-3" />Editar</button>
          {isManagerRole && doc.html.trim() !== '' && <button type="button" onClick={() => setSavingTemplate(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"><LayoutTemplate className="h-3 w-3" />Plantilla</button>}
          {canDelete && <button type="button" disabled={remove.isPending} onClick={async () => { if (await confirm({ title: `Eliminar "${doc.title}"`, description: 'No se puede deshacer.', confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(); }} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50" title="Eliminar"><Trash2 className="h-3.5 w-3.5" /></button>}
        </div>
      </div>
      {doc.html.trim() === '' ? <p className="py-10 text-center text-xs text-slate-500">Documento vacío. Pulsa Editar para escribir.</p> : <RichContent html={doc.html} className="mt-5" />}
      {savingTemplate && <SaveTemplateModal html={doc.html} defaultName={doc.title} defaultScope="doc" onClose={() => setSavingTemplate(false)} />}
    </Card>
  );
}

function DocEditor({ projectId, doc, draft, onDone }: { projectId: number; doc: DocDetail | null; draft?: { title: string; html: string }; onDone: (id?: number) => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const initialTitle = doc?.title ?? draft?.title ?? '';
  const initialHtml = doc?.html ?? draft?.html ?? '';
  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialHtml);
  const save = useMutation({
    mutationFn: () => apiPost<{ id?: number; message: string }>('project-docs.php', doc
      ? { action: 'update', project_id: projectId, doc_id: doc.id, revision: doc.revision, title, content }
      : { action: 'create', project_id: projectId, title, content }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['project-docs', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['project-doc', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['backlinks'] });
      toast(result.message);
      onDone(result.id);
    },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar.'), 'error'),
  });
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (title.trim() === '') { toast('Escribe un título para el documento.', 'error'); return; }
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
        <input required maxLength={180} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título del documento" aria-label="Título" className="w-full border-0 bg-transparent px-0 text-2xl font-semibold tracking-tight text-slate-900 placeholder:text-slate-300 focus:outline-none" />
        <RichEditor initialHtml={initialHtml} onChange={setContent} onSave={() => submit()} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-slate-500">Ctrl+S para guardar · "/" bloques · "@" menciones</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => onDone()} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Cancelar</button>
            <button type="submit" disabled={save.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">{save.isPending ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </div>
      </form>
    </Card>
  );
}
