import { FileUp, Link2, ListChecks, MessageSquare, Paperclip, Plus, Trash2, X } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { apiPostRoot, apiUploadRoot } from '../../lib/api';

/**
 * Extras que se pueden preparar al crear una tarea: checklists, archivos, enlaces y un comentario inicial.
 * Se guardan con los mismos endpoints que el detalle de tarea, justo después de crearla.
 */
export interface DraftChecklist { key: number; title: string; items: string[] }
export interface DraftLink { key: number; title: string; url: string }
export interface TaskExtrasValue { checklists: DraftChecklist[]; files: File[]; links: DraftLink[]; comment: string }

export const EMPTY_EXTRAS: TaskExtrasValue = { checklists: [], files: [], links: [], comment: '' };

// Mismas reglas que App\Upload\AttachmentStorage (50 MB y extensiones permitidas).
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'key', 'pages', 'numbers',
  'txt', 'csv', 'md', 'rtf', 'json', 'xml',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'tif', 'tiff', 'bmp',
  'zip', 'rar', '7z', 'tar', 'gz',
  'mp3', 'wav', 'm4a', 'ogg', 'aac', 'mp4', 'mov', 'webm', 'avi', 'mkv', 'm4v',
  'fig', 'psd', 'ai', 'sketch', 'xd', 'eps', 'indd',
]);

export function extrasCount(value: TaskExtrasValue): number {
  return value.checklists.length + value.files.length + value.links.length + (value.comment.trim() ? 1 : 0);
}

function fileError(file: File): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_EXTENSIONS.has(extension)) return `"${file.name}": tipo de archivo no permitido.`;
  if (file.size > MAX_FILE_BYTES) return `"${file.name}" supera el límite de 50 MB.`;
  return null;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function normalizeUrl(value: string): string {
  const url = value.trim();
  return url === '' || /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

async function ensureSuccess<T>(promise: Promise<T>): Promise<T> {
  const result = await promise as T & { success?: boolean; message?: string };
  if (result && result.success === false) throw new Error(result.message || 'No se pudo completar la acción.');
  return result;
}

/** Guarda los extras de una tarea recién creada. No lanza: devuelve lo que falló para avisar. */
export async function saveTaskExtras(projectId: number, taskId: number, value: TaskExtrasValue): Promise<string[]> {
  const failed: string[] = [];
  const attempt = async (label: string, action: () => Promise<unknown>) => {
    try { await action(); } catch (error) { failed.push(`${label}: ${error instanceof Error ? error.message : 'error'}`); }
  };

  for (const checklist of value.checklists) {
    const title = checklist.title.trim() || 'Checklist';
    await attempt(`Checklist "${title}"`, async () => {
      const result = await ensureSuccess(apiPostRoot<{ success: boolean; checklist?: { id: number } }>('/api/checklists.php', { action: 'create_checklist', project_id: projectId, task_id: taskId, title }));
      const checklistId = result.checklist?.id;
      if (!checklistId) throw new Error('No se recibió la checklist creada.');
      for (const item of checklist.items) {
        await ensureSuccess(apiPostRoot('/api/checklists.php', { action: 'add_item', project_id: projectId, checklist_id: checklistId, title: item }));
      }
    });
  }

  for (const file of value.files) {
    await attempt(`Archivo "${file.name}"`, () => {
      const data = new FormData();
      data.set('action', 'upload');
      data.set('project_id', String(projectId));
      data.set('task_id', String(taskId));
      data.set('attachment', file);
      return ensureSuccess(apiUploadRoot('/api/files.php', data));
    });
  }

  for (const link of value.links) {
    await attempt(`Enlace "${link.title}"`, () => ensureSuccess(apiPostRoot('/api/links.php', { action: 'create', project_id: projectId, task_id: taskId, title: link.title, url: link.url })));
  }

  if (value.comment.trim() !== '') {
    await attempt('Comentario', () => {
      const data = new FormData();
      data.set('action', 'create');
      data.set('project_id', String(projectId));
      data.set('task_id', String(taskId));
      data.set('content', value.comment.trim());
      return ensureSuccess(apiUploadRoot('/api/comments.php', data));
    });
  }

  return failed;
}

// ------------------------------------------------------------------------------------------------
// Interfaz
// ------------------------------------------------------------------------------------------------

type Section = 'checklist' | 'files' | 'links' | 'comment';

export function TaskExtras({ value, onChange, onError }: { value: TaskExtrasValue; onChange: (value: TaskExtrasValue) => void; onError: (message: string) => void }) {
  const [open, setOpen] = useState<Set<Section>>(new Set());
  const keyRef = useRef(1);
  const nextKey = () => keyRef.current++;
  const fileInput = useRef<HTMLInputElement>(null);

  const show = (section: Section) => setOpen((current) => new Set(current).add(section));
  const hide = (section: Section) => setOpen((current) => { const next = new Set(current); next.delete(section); return next; });

  const addChecklist = () => {
    onChange({ ...value, checklists: [...value.checklists, { key: nextKey(), title: value.checklists.length === 0 ? 'Checklist' : `Checklist ${value.checklists.length + 1}`, items: [] }] });
    show('checklist');
  };
  const updateChecklist = (key: number, patch: Partial<DraftChecklist>) => onChange({ ...value, checklists: value.checklists.map((item) => item.key === key ? { ...item, ...patch } : item) });
  const removeChecklist = (key: number) => {
    const checklists = value.checklists.filter((item) => item.key !== key);
    onChange({ ...value, checklists });
    if (checklists.length === 0) hide('checklist');
  };

  const addFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const accepted: File[] = [];
    Array.from(list).forEach((file) => {
      const error = fileError(file);
      if (error) onError(error); else accepted.push(file);
    });
    if (accepted.length > 0) onChange({ ...value, files: [...value.files, ...accepted] });
    show('files');
  };

  const sections: Array<{ key: Section; label: string; icon: ReactNode; onClick: () => void; count: number }> = [
    { key: 'checklist', label: 'Checklist', icon: <ListChecks className="h-3.5 w-3.5" />, onClick: addChecklist, count: value.checklists.length },
    { key: 'files', label: 'Archivos', icon: <Paperclip className="h-3.5 w-3.5" />, onClick: () => { show('files'); fileInput.current?.click(); }, count: value.files.length },
    { key: 'links', label: 'Enlace', icon: <Link2 className="h-3.5 w-3.5" />, onClick: () => show('links'), count: value.links.length },
    { key: 'comment', label: 'Comentario', icon: <MessageSquare className="h-3.5 w-3.5" />, onClick: () => show('comment'), count: value.comment.trim() ? 1 : 0 },
  ];

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-2 text-xs font-medium text-slate-700">Añadir a la tarea</p>
        <div className="flex flex-wrap gap-1.5">
          {sections.map((section) => (
            <button
              key={section.key}
              type="button"
              onClick={section.onClick}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 ${section.count > 0 ? 'border-brand-200 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`}
            >
              {section.icon}
              {section.label}
              {section.count > 0 ? <span className="tabular-nums">· {section.count}</span> : <Plus className="h-3 w-3 opacity-60" />}
            </button>
          ))}
        </div>
        <input ref={fileInput} type="file" multiple className="hidden" onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
      </div>

      {open.has('checklist') && value.checklists.map((checklist) => (
        <ChecklistDraft key={checklist.key} checklist={checklist} onChange={(patch) => updateChecklist(checklist.key, patch)} onRemove={() => removeChecklist(checklist.key)} />
      ))}
      {open.has('checklist') && value.checklists.length > 0 && (
        <button type="button" onClick={addChecklist} className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"><Plus className="h-3.5 w-3.5" />Otra checklist</button>
      )}

      {open.has('files') && (
        <Block icon={<Paperclip className="h-3.5 w-3.5" />} title="Archivos" onClose={() => { onChange({ ...value, files: [] }); hide('files'); }}>
          <div
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }}
            onDrop={(event) => { event.preventDefault(); addFiles(event.dataTransfer.files); }}
            className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-4 text-center"
          >
            <FileUp className="h-5 w-5 text-slate-400" />
            <p className="text-xs text-slate-600">Arrastra archivos aquí o <button type="button" onClick={() => fileInput.current?.click()} className="font-medium text-brand-600 hover:underline">elígelos</button></p>
            <p className="text-[11px] text-slate-400">Hasta 50 MB por archivo</p>
          </div>
          {value.files.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-100">
              {value.files.map((file, index) => (
                <li key={`${file.name}-${index}`} className="flex items-center gap-2 py-1.5 text-xs">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1 truncate text-slate-700">{file.name}</span>
                  <span className="tabular-nums text-slate-400">{formatSize(file.size)}</span>
                  <RemoveButton label={`Quitar ${file.name}`} onClick={() => onChange({ ...value, files: value.files.filter((_, position) => position !== index) })} />
                </li>
              ))}
            </ul>
          )}
        </Block>
      )}

      {open.has('links') && (
        <Block icon={<Link2 className="h-3.5 w-3.5" />} title="Enlaces" onClose={() => { onChange({ ...value, links: [] }); hide('links'); }}>
          <LinkDraft onAdd={(link) => onChange({ ...value, links: [...value.links, { key: nextKey(), ...link }] })} onError={onError} />
          {value.links.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-100">
              {value.links.map((link) => (
                <li key={link.key} className="flex items-center gap-2 py-1.5 text-xs">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1 truncate"><span className="text-slate-700">{link.title}</span> <span className="text-slate-400">{link.url}</span></span>
                  <RemoveButton label={`Quitar ${link.title}`} onClick={() => onChange({ ...value, links: value.links.filter((item) => item.key !== link.key) })} />
                </li>
              ))}
            </ul>
          )}
        </Block>
      )}

      {open.has('comment') && (
        <Block icon={<MessageSquare className="h-3.5 w-3.5" />} title="Comentario inicial" onClose={() => { onChange({ ...value, comment: '' }); hide('comment'); }}>
          <textarea
            autoFocus
            rows={3}
            maxLength={5000}
            value={value.comment}
            onChange={(event) => onChange({ ...value, comment: event.target.value })}
            placeholder="Contexto, instrucciones o preguntas para el equipo…"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15"
          />
        </Block>
      )}
    </div>
  );
}

function Block({ icon, title, onClose, children }: { icon: ReactNode; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white p-3">
      <div className="mb-2 flex items-center gap-2 text-slate-500">
        {icon}
        <span className="flex-1 text-xs font-medium text-slate-700">{title}</span>
        <button type="button" onClick={onClose} aria-label={`Quitar ${title.toLowerCase()}`} title="Quitar" className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-3.5 w-3.5" /></button>
      </div>
      {children}
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label={label} title="Quitar" className="rounded-full p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-500"><Trash2 className="h-3.5 w-3.5" /></button>;
}

function ChecklistDraft({ checklist, onChange, onRemove }: { checklist: DraftChecklist; onChange: (patch: Partial<DraftChecklist>) => void; onRemove: () => void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const title = draft.trim();
    if (title === '') return;
    onChange({ items: [...checklist.items, title] });
    setDraft('');
  };
  // Enter añade el paso sin enviar el formulario de la tarea.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') { event.preventDefault(); add(); } };

  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white p-3">
      <div className="mb-2 flex items-center gap-2">
        <ListChecks className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        <input value={checklist.title} onChange={(event) => onChange({ title: event.target.value })} maxLength={150} aria-label="Título de la checklist" className="min-w-0 flex-1 rounded-md border-0 bg-transparent px-1 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus:bg-slate-50 focus:outline-none" />
        <button type="button" onClick={onRemove} aria-label="Quitar checklist" title="Quitar checklist" className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-3.5 w-3.5" /></button>
      </div>
      {checklist.items.length > 0 && (
        <ul className="mb-2 space-y-0.5">
          {checklist.items.map((item, index) => (
            <li key={`${item}-${index}`} className="group flex items-center gap-2 rounded-lg px-1 py-1 text-sm text-slate-700 hover:bg-slate-50">
              <span className="h-3.5 w-3.5 shrink-0 rounded border border-slate-300" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{item}</span>
              <RemoveButton label={`Quitar ${item}`} onClick={() => onChange({ items: checklist.items.filter((_, position) => position !== index) })} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <input value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} maxLength={255} placeholder="Añadir un paso y pulsar Enter" aria-label="Nuevo paso" className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 text-xs focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" />
        <button type="button" onClick={add} disabled={draft.trim() === ''} className="h-8 rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40">Añadir</button>
      </div>
    </div>
  );
}

function LinkDraft({ onAdd, onError }: { onAdd: (link: { title: string; url: string }) => void; onError: (message: string) => void }) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const add = () => {
    const normalized = normalizeUrl(url);
    if (normalized === '') return;
    try { new URL(normalized); } catch { onError('La URL no es válida.'); return; }
    onAdd({ title: title.trim() || new URL(normalized).hostname, url: normalized });
    setTitle('');
    setUrl('');
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') { event.preventDefault(); add(); } };

  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
      <input value={title} onChange={(event) => setTitle(event.target.value)} onKeyDown={onKeyDown} maxLength={150} placeholder="Título (opcional)" aria-label="Título del enlace" className="h-8 rounded-lg border border-slate-200 px-2.5 text-xs focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" />
      <input value={url} onChange={(event) => setUrl(event.target.value)} onKeyDown={onKeyDown} inputMode="url" placeholder="https://…" aria-label="URL del enlace" className="h-8 rounded-lg border border-slate-200 px-2.5 text-xs focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" />
      <button type="button" onClick={add} disabled={url.trim() === ''} className="h-8 rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40">Añadir</button>
    </div>
  );
}
