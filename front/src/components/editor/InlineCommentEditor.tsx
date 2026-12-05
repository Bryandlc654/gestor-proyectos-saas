import { useState } from 'react';
import { LoadingButton } from '../feedback';
import { isEmptyHtml } from './html';
import { RichEditor } from './LazyRichEditor';

/**
 * Edición en línea de un comentario con el editor compacto.
 * Ctrl/Cmd + Enter guarda; Esc (fuera del menú de sugerencias) cancela.
 */
export function InlineCommentEditor({ initialHtml, pending, allowEmpty = false, onSave, onCancel, minHeight = 56 }: {
  initialHtml: string;
  pending: boolean;
  /** Un comentario con imagen puede quedarse sin texto */
  allowEmpty?: boolean;
  onSave: (html: string) => void;
  onCancel: () => void;
  minHeight?: number;
}) {
  const [html, setHtml] = useState(initialHtml);
  const unchanged = html === initialHtml;
  const canSave = !pending && !unchanged && (allowEmpty || !isEmptyHtml(html));
  const save = () => { if (canSave) onSave(isEmptyHtml(html) ? '' : html); };

  return (
    <div className="mt-1.5 space-y-2" onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); onCancel(); } }}>
      <RichEditor compact autoFocus minHeight={minHeight} initialHtml={initialHtml} onChange={setHtml} onSubmit={save} placeholder="Escribe el comentario… (Ctrl + Enter para guardar, Esc para cancelar)" />
      <div className="flex items-center justify-end gap-1.5">
        <button type="button" onClick={onCancel} disabled={pending} className="inline-flex h-7 items-center rounded-full px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50">Cancelar</button>
        <LoadingButton type="button" onClick={save} pending={pending} pendingLabel="Guardando…" disabled={!canSave} className="inline-flex h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 px-3 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">Guardar</LoadingButton>
      </div>
    </div>
  );
}
