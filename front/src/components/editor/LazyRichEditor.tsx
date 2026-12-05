import { lazy, Suspense, type ComponentProps } from 'react';

// El editor (ProseMirror/Tiptap) solo se descarga al editar: leer páginas sigue siendo ligero.
const RichEditorImpl = lazy(() => import('./RichEditor').then((m) => ({ default: m.RichEditor })));

export function RichEditor(props: ComponentProps<typeof RichEditorImpl>) {
  const height = (props.minHeight ?? 360) + (props.compact ? 44 : 60);
  return (
    <Suspense fallback={<div style={{ height }} className="animate-pulse rounded-xl border border-slate-200 bg-slate-50" />}>
      <RichEditorImpl {...props} />
    </Suspense>
  );
}
