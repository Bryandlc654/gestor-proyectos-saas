import { lazy, Suspense, type ComponentProps } from 'react';

// El editor (ProseMirror/Tiptap) solo se descarga al editar: leer páginas sigue siendo ligero.
const RichEditorImpl = lazy(() => import('./RichEditor').then((m) => ({ default: m.RichEditor })));

export function RichEditor(props: ComponentProps<typeof RichEditorImpl>) {
  return (
    <Suspense fallback={<div className="h-[420px] animate-pulse rounded-xl border border-slate-200 bg-slate-50" />}>
      <RichEditorImpl {...props} />
    </Suspense>
  );
}
