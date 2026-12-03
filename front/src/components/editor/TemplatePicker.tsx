import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, LayoutTemplate, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useConfirm, useToast } from '../feedback';
import { Input, Select } from '../ui';
import { apiGet, apiPost } from '../../lib/api';
import { errorMessage, FieldLabel, ModalActions, ModalShell } from '../../features/projects/project/shared';

interface TemplateSummary { key: string; name: string; description: string; scope: 'wiki' | 'doc' | 'both'; custom: boolean; title: string }
interface TemplatesData { templates: TemplateSummary[]; canManage: boolean; variables: string[] }

/** Elegir una plantilla (o página en blanco). Devuelve título y HTML con las variables rellenadas. */
export function TemplatePicker({ scope, projectId, onPick, onClose }: {
  scope: 'wiki' | 'doc';
  projectId?: number;
  onPick: (result: { title: string; html: string }) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['doc-templates', scope], queryFn: () => apiGet<TemplatesData>('doc-templates.php', { scope }) });
  const use = useMutation({
    mutationFn: (key: string) => apiGet<{ title: string; html: string }>('doc-templates.php', { render: key, project_id: projectId }),
    onSuccess: (result) => onPick(result),
    onError: (error) => toast(errorMessage(error, 'No se pudo cargar la plantilla.'), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiPost<{ message: string }>('doc-templates.php', { action: 'delete', template_id: id }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['doc-templates'] }); toast(result.message); },
    onError: (error) => toast(errorMessage(error, 'No se pudo eliminar.'), 'error'),
  });

  return (
    <ModalShell title="Nueva página" subtitle="Empieza en blanco o desde una plantilla" onClose={onClose} wide>
      <div className="space-y-2 p-5">
        <button type="button" onClick={() => onPick({ title: '', html: '' })} className="flex w-full items-center gap-3 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-left hover:border-brand-400 hover:bg-brand-50/40">
          <FileText className="h-4 w-4 text-slate-400" />
          <span className="text-xs font-semibold text-slate-700">Página en blanco</span>
        </button>
        {query.isLoading && <p className="py-4 text-center text-xs text-slate-400">Cargando plantillas…</p>}
        {query.data?.templates.map((template) => (
          <div key={template.key} className="flex items-center gap-2 rounded-xl border border-slate-200 hover:border-brand-300 hover:bg-brand-50/30">
            <button type="button" disabled={use.isPending} onClick={() => use.mutate(template.key)} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left">
              <LayoutTemplate className={`h-4 w-4 shrink-0 ${template.custom ? 'text-violet-500' : 'text-brand-600'}`} />
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold text-slate-800">{template.name}{template.custom && <span className="ml-1.5 rounded bg-violet-50 px-1.5 py-0.5 text-[9px] font-semibold text-violet-600">Propia</span>}</span>
                {template.description && <span className="block truncate text-[11px] text-slate-400">{template.description}</span>}
              </span>
            </button>
            {template.custom && query.data?.canManage && (
              <button type="button" onClick={async () => { if (await confirm({ title: `Eliminar la plantilla "${template.name}"`, description: 'Las páginas ya creadas con ella no cambian.', confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(template.key.replace('custom:', '')); }} className="mr-2 rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-500" aria-label="Eliminar plantilla"><Trash2 className="h-3.5 w-3.5" /></button>
            )}
          </div>
        ))}
        <p className="pt-1 text-[10px] text-slate-400">Las plantillas rellenan solas la fecha, el autor, la agencia y, en proyectos, el proyecto y el cliente.</p>
      </div>
    </ModalShell>
  );
}

/** Guardar el contenido actual como plantilla de la agencia (admin y PM). */
export function SaveTemplateModal({ html, defaultName, defaultScope, onClose }: { html: string; defaultName: string; defaultScope: 'wiki' | 'doc'; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState('');
  const [scope, setScope] = useState<'wiki' | 'doc' | 'both'>(defaultScope);
  const save = useMutation({
    mutationFn: () => apiPost<{ message: string }>('doc-templates.php', { action: 'save', name, description, scope, content: html }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['doc-templates'] }); toast(result.message); onClose(); },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar la plantilla.'), 'error'),
  });
  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };

  return (
    <ModalShell title="Guardar como plantilla" subtitle="Puedes usar {{fecha}}, {{proyecto}}, {{cliente}}, {{autor}} y {{agencia}} en el texto." onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-6">
        <div><FieldLabel>Nombre</FieldLabel><Input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><FieldLabel>Descripción (opcional)</FieldLabel><Input maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div>
          <FieldLabel>Disponible en</FieldLabel>
          <Select value={scope} onChange={(e) => setScope(e.target.value as 'wiki' | 'doc' | 'both')}>
            <option value="both">Wiki y documentos de proyecto</option>
            <option value="wiki">Solo wiki</option>
            <option value="doc">Solo documentos de proyecto</option>
          </Select>
        </div>
        <ModalActions onCancel={onClose}>
          <button type="submit" disabled={save.isPending} className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60">Guardar plantilla</button>
        </ModalActions>
      </form>
    </ModalShell>
  );
}
