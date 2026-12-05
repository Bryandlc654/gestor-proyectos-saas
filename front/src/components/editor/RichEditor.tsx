import { Editor, EditorContent, Extension, ReactRenderer, useEditor, type Range } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { Placeholder } from '@tiptap/extension-placeholder';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Highlight from '@tiptap/extension-highlight';
import Mention from '@tiptap/extension-mention';
import Suggestion, { type SuggestionOptions, type SuggestionProps, type SuggestionKeyDownProps } from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import {
  AtSign, Bold, Code2, Columns3, Heading1, Heading2, Heading3, Highlighter, Italic, Link2, List, ListChecks, ListOrdered,
  Minus, Quote, Rows3, Strikethrough, Table2, Trash2, Type, Underline as UnderlineIcon, Unlink,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { apiGet } from '../../lib/api';
import { SuggestionMenu, type SuggestionMenuHandle, type SuggestionMenuItem } from './SuggestionMenu';
import { MENTION_KIND_LABEL, type MentionItem } from './mentions';

// ------------------------------------------------------------------------------------------------
// Menú flotante reutilizable para "/" y "@"
// ------------------------------------------------------------------------------------------------

/** Menús "/" y "@" abiertos: mientras haya alguno, Enter elige una opción en lugar de enviar. */
let openSuggestionMenus = 0;

function popupRenderer<I>(toMenu: (item: I) => SuggestionMenuItem, empty: string) {
  return () => {
    let component: ReactRenderer<SuggestionMenuHandle, Parameters<typeof SuggestionMenu>[0]> | null = null;
    let container: HTMLDivElement | null = null;

    const place = (clientRect?: (() => DOMRect | null) | null) => {
      const rect = clientRect?.();
      if (!rect || !container) return;
      const top = rect.bottom + 6 + 300 > window.innerHeight ? Math.max(8, rect.top - 306) : rect.bottom + 6;
      container.style.top = `${top}px`;
      container.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 300))}px`;
    };
    const menuProps = (props: SuggestionProps<I>) => ({
      items: props.items.map(toMenu),
      empty,
      command: (menuItem: SuggestionMenuItem) => {
        const original = props.items.find((item) => toMenu(item).key === menuItem.key);
        if (original) props.command(original as never);
      },
    });

    return {
      onStart: (props: SuggestionProps<I>) => {
        openSuggestionMenus++;
        container = document.createElement('div');
        container.style.position = 'fixed';
        container.style.zIndex = '70';
        document.body.appendChild(container);
        component = new ReactRenderer(SuggestionMenu, { props: menuProps(props), editor: props.editor });
        container.appendChild(component.element);
        place(props.clientRect);
      },
      onUpdate: (props: SuggestionProps<I>) => {
        component?.updateProps(menuProps(props));
        place(props.clientRect);
      },
      onKeyDown: (props: SuggestionKeyDownProps) => {
        if (props.event.key === 'Escape') {
          if (container) container.style.display = 'none';
          return true;
        }
        return component?.ref?.onKeyDown(props.event) ?? false;
      },
      onExit: () => {
        openSuggestionMenus = Math.max(0, openSuggestionMenus - 1);
        component?.destroy();
        container?.remove();
        component = null;
        container = null;
      },
    };
  };
}

// ------------------------------------------------------------------------------------------------
// Comandos "/"
// ------------------------------------------------------------------------------------------------

interface SlashItem { key: string; title: string; hint: string; icon: ReactNode; aliases: string; run: (editor: Editor, range: Range) => void }

const SLASH_ITEMS: SlashItem[] = [
  { key: 'p', title: 'Texto', hint: 'Párrafo normal', icon: <Type className="h-3.5 w-3.5" />, aliases: 'texto parrafo', run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { key: 'h1', title: 'Título 1', hint: 'Encabezado grande', icon: <Heading1 className="h-3.5 w-3.5" />, aliases: 'titulo h1 encabezado', run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
  { key: 'h2', title: 'Título 2', hint: 'Encabezado de sección', icon: <Heading2 className="h-3.5 w-3.5" />, aliases: 'titulo h2 subtitulo', run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
  { key: 'h3', title: 'Título 3', hint: 'Encabezado pequeño', icon: <Heading3 className="h-3.5 w-3.5" />, aliases: 'titulo h3', run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
  { key: 'ul', title: 'Lista', hint: 'Lista con viñetas', icon: <List className="h-3.5 w-3.5" />, aliases: 'lista vinetas bullet', run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { key: 'ol', title: 'Lista numerada', hint: '1, 2, 3…', icon: <ListOrdered className="h-3.5 w-3.5" />, aliases: 'lista numerada numeros', run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { key: 'todo', title: 'Lista de tareas', hint: 'Casillas para marcar', icon: <ListChecks className="h-3.5 w-3.5" />, aliases: 'tareas checklist casillas todo', run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { key: 'quote', title: 'Cita / aviso', hint: 'Bloque destacado', icon: <Quote className="h-3.5 w-3.5" />, aliases: 'cita aviso nota destacado', run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { key: 'code', title: 'Código', hint: 'Bloque de código', icon: <Code2 className="h-3.5 w-3.5" />, aliases: 'codigo code', run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { key: 'table', title: 'Tabla', hint: '3 × 3 con encabezado', icon: <Table2 className="h-3.5 w-3.5" />, aliases: 'tabla table', run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { key: 'hr', title: 'Separador', hint: 'Línea horizontal', icon: <Minus className="h-3.5 w-3.5" />, aliases: 'separador linea divisor', run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
  { key: 'mention', title: 'Mencionar', hint: 'Persona, proyecto, tarea…', icon: <AtSign className="h-3.5 w-3.5" />, aliases: 'mencion arroba persona', run: (e, r) => e.chain().focus().deleteRange(r).insertContent('@').run() },
];

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

const SlashCommand = Extension.create({
  name: 'slashCommand',
  addProseMirrorPlugins() {
    const options: Omit<SuggestionOptions<SlashItem>, 'editor'> = {
      char: '/',
      pluginKey: new PluginKey('slashCommand'),
      startOfLine: false,
      allowSpaces: false,
      items: ({ query }) => {
        const q = normalize(query);
        return SLASH_ITEMS.filter((item) => !q || normalize(item.title).includes(q) || item.aliases.includes(q));
      },
      command: ({ editor, range, props }) => props.run(editor, range),
      render: popupRenderer<SlashItem>((item) => ({ key: item.key, title: item.title, hint: item.hint, icon: item.icon }), 'Sin coincidencias'),
    };
    return [Suggestion({ editor: this.editor, ...options })];
  },
});

// ------------------------------------------------------------------------------------------------
// Editor
// ------------------------------------------------------------------------------------------------

const MENTION_ICON: Record<string, string> = { user: '👤', project: '📁', task: '☑️', wiki: '📄', company: '🏢', deal: '🤝' };

export function RichEditor({ initialHtml, onChange, onSave, onSubmit, submitOnEnter = false, onPasteFiles, placeholder, minHeight = 360, compact = false, autoFocus = false }: {
  initialHtml: string;
  onChange: (html: string) => void;
  onSave?: () => void;
  /** Ctrl/Cmd + Enter (comentarios) */
  onSubmit?: () => void;
  /** Como en un chat: Enter envía (onSubmit) y Shift + Enter hace un salto de línea */
  submitOnEnter?: boolean;
  /** Archivos pegados (p. ej. una captura); devuelve true si los gestiona */
  onPasteFiles?: (files: File[]) => boolean;
  placeholder?: string;
  minHeight?: number;
  /** Versión para comentarios: barra reducida (sin títulos ni tablas) y menos alto */
  compact?: boolean;
  autoFocus?: boolean;
}) {
  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true, protocols: ['mailto'], HTMLAttributes: { rel: 'noopener noreferrer nofollow' } },
      }),
      Highlight,
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder: placeholder ?? 'Escribe "/" para insertar bloques o "@" para mencionar…' }),
      Mention.configure({
        renderHTML: ({ node }) => ['span', { 'data-type': 'mention', 'data-id': node.attrs.id, 'data-label': node.attrs.label, class: 'mention' }, `@${node.attrs.label ?? ''}`],
        renderText: ({ node }) => `@${node.attrs.label ?? ''}`,
        suggestion: {
          char: '@',
          items: async ({ query }) => {
            try {
              return (await apiGet<{ items: MentionItem[] }>('mentions.php', { q: query })).items;
            } catch {
              return [];
            }
          },
          render: popupRenderer<MentionItem>((item) => ({
            key: item.id,
            title: item.label,
            hint: item.hint || MENTION_KIND_LABEL[item.kind],
            icon: <span className="text-xs" aria-hidden="true">{MENTION_ICON[item.kind] ?? '@'}</span>,
          }), 'Sin resultados'),
        },
      }),
      SlashCommand,
    ],
    content: initialHtml || '',
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: { class: 'rich-content md-content focus:outline-none', style: `min-height:${minHeight}px` },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          onSave?.();
          return true;
        }
        if (onSubmit && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          onSubmit();
          return true;
        }
        if (onSubmit && submitOnEnter && event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.isComposing && openSuggestionMenus === 0) {
          event.preventDefault();
          onSubmit();
          return true;
        }
        return false;
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (files.length > 0 && onPasteFiles) return onPasteFiles(files);
        return false;
      },
    },
    onUpdate: ({ editor: current }) => onChange(current.isEmpty ? '' : current.getHTML()),
  });

  if (!editor) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-500/10">
      <Toolbar editor={editor} compact={compact} />
      <div className={compact ? 'px-3 py-2' : 'px-4 py-3 sm:px-5'}>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

function ToolButton({ active, onClick, title, children, disabled }: { active?: boolean; onClick: () => void; title: string; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`rounded-md p-1.5 transition disabled:opacity-30 ${active ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor, compact = false }: { editor: Editor; compact?: boolean }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const chain = () => editor.chain().focus();
  const inTable = editor.isActive('table');

  const applyLink = () => {
    let href = linkValue.trim();
    if (href === '') {
      chain().extendMarkRange('link').unsetLink().run();
    } else {
      if (!/^(https?:\/\/|mailto:|\/app\/)/i.test(href)) href = `https://${href}`;
      chain().extendMarkRange('link').setLink({ href }).run();
    }
    setLinkOpen(false);
  };

  const sep = <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden="true" />;

  return (
    <div className="sticky top-0 z-10 rounded-t-xl border-b border-slate-100 bg-white/95 px-2 py-1.5 backdrop-blur">
      <div className="flex flex-wrap items-center gap-0.5">
        <ToolButton title="Negrita (Ctrl+B)" active={editor.isActive('bold')} onClick={() => chain().toggleBold().run()}><Bold className="h-3.5 w-3.5" /></ToolButton>
        <ToolButton title="Cursiva (Ctrl+I)" active={editor.isActive('italic')} onClick={() => chain().toggleItalic().run()}><Italic className="h-3.5 w-3.5" /></ToolButton>
        <ToolButton title="Subrayado (Ctrl+U)" active={editor.isActive('underline')} onClick={() => chain().toggleUnderline().run()}><UnderlineIcon className="h-3.5 w-3.5" /></ToolButton>
        <ToolButton title="Tachado" active={editor.isActive('strike')} onClick={() => chain().toggleStrike().run()}><Strikethrough className="h-3.5 w-3.5" /></ToolButton>
        <ToolButton title="Resaltar" active={editor.isActive('highlight')} onClick={() => chain().toggleHighlight().run()}><Highlighter className="h-3.5 w-3.5" /></ToolButton>
        {sep}
        {!compact && <ToolButton title="Título 2" active={editor.isActive('heading', { level: 2 })} onClick={() => chain().toggleHeading({ level: 2 }).run()}><Heading2 className="h-3.5 w-3.5" /></ToolButton>}
        {!compact && <ToolButton title="Título 3" active={editor.isActive('heading', { level: 3 })} onClick={() => chain().toggleHeading({ level: 3 }).run()}><Heading3 className="h-3.5 w-3.5" /></ToolButton>}
        <ToolButton title="Lista" active={editor.isActive('bulletList')} onClick={() => chain().toggleBulletList().run()}><List className="h-3.5 w-3.5" /></ToolButton>
        <ToolButton title="Lista numerada" active={editor.isActive('orderedList')} onClick={() => chain().toggleOrderedList().run()}><ListOrdered className="h-3.5 w-3.5" /></ToolButton>
        <ToolButton title="Lista de tareas" active={editor.isActive('taskList')} onClick={() => chain().toggleTaskList().run()}><ListChecks className="h-3.5 w-3.5" /></ToolButton>
        <ToolButton title="Cita / aviso" active={editor.isActive('blockquote')} onClick={() => chain().toggleBlockquote().run()}><Quote className="h-3.5 w-3.5" /></ToolButton>
        <ToolButton title="Bloque de código" active={editor.isActive('codeBlock')} onClick={() => chain().toggleCodeBlock().run()}><Code2 className="h-3.5 w-3.5" /></ToolButton>
        {sep}
        <ToolButton title="Enlace" active={editor.isActive('link')} onClick={() => { setLinkValue(String(editor.getAttributes('link').href ?? '')); setLinkOpen((value) => !value); }}><Link2 className="h-3.5 w-3.5" /></ToolButton>
        {editor.isActive('link') && <ToolButton title="Quitar enlace" onClick={() => chain().extendMarkRange('link').unsetLink().run()}><Unlink className="h-3.5 w-3.5" /></ToolButton>}
        <ToolButton title="Mencionar (@)" onClick={() => chain().insertContent('@').run()}><AtSign className="h-3.5 w-3.5" /></ToolButton>
        {!compact && <ToolButton title="Insertar tabla" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 className="h-3.5 w-3.5" /></ToolButton>}
        {inTable && (
          <>
            {sep}
            <ToolButton title="Añadir fila" onClick={() => chain().addRowAfter().run()}><Rows3 className="h-3.5 w-3.5" /></ToolButton>
            <ToolButton title="Añadir columna" onClick={() => chain().addColumnAfter().run()}><Columns3 className="h-3.5 w-3.5" /></ToolButton>
            <ToolButton title="Eliminar fila" onClick={() => chain().deleteRow().run()}><Minus className="h-3.5 w-3.5" /></ToolButton>
            <ToolButton title="Eliminar tabla" onClick={() => chain().deleteTable().run()}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
          </>
        )}
      </div>
      {linkOpen && (
        <div className="mt-1.5 flex items-center gap-1.5">
          <input
            autoFocus
            value={linkValue}
            onChange={(event) => setLinkValue(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyLink(); } if (event.key === 'Escape') setLinkOpen(false); }}
            placeholder="https://… (vacío para quitar el enlace)"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs focus:border-brand-500 focus:outline-none"
          />
          <button type="button" onClick={applyLink} className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white">Aplicar</button>
        </div>
      )}
    </div>
  );
}
