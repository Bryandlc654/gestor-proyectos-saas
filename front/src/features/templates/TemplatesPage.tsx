import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutTemplate } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CleanButton, CleanCard, CleanInput } from '../../components/clean';
import { ErrorState, Skeleton } from '../../components/ui';
import { useConfirm, useToast } from '../../components/feedback';
import { apiGet, apiPost } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { TemplatesData } from '../../types';

export function TemplatesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const [names, setNames] = useState<Record<number, string>>({});
  const [deadlines, setDeadlines] = useState<Record<number, string>>({});

  const { data, isLoading, error } = useQuery({ queryKey: ['templates'], queryFn: () => apiGet<TemplatesData>('templates.php') });

  const createProject = useMutation({
    mutationFn: ({ templateId, name, deadline }: { templateId: number; name: string; deadline: string }) =>
      apiPost<{ projectId: number }>('templates.php', { action: 'create_project', template_id: templateId, name, deadline }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['templates'] });
      toast('Proyecto creado desde la plantilla.');
      navigate(`/projects/${result.projectId}`);
    },
  });

  const deleteTemplate = useMutation({
    mutationFn: (templateId: number) => apiPost<{ success: boolean }>('templates.php', { action: 'delete', template_id: templateId }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['templates'] }); toast('Plantilla eliminada.'); },
  });

  if (isLoading) return <div className="space-y-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-40" />)}</div>;
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar las plantillas.'} />;

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Plantillas</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Guarda un proyecto como plantilla desde su página (menú de acciones) y reutiliza sus tareas y checklists.
          Las tareas se crean en estado pendiente y sin responsable.
        </p>
      </div>

      {data.templates.length === 0 ? (
        <CleanCard className="px-6 py-16 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><LayoutTemplate className="h-5 w-5" /></span>
          <p className="mt-3 text-sm font-medium text-slate-900">Todavía no hay plantillas</p>
          <p className="mt-1 text-xs text-slate-500">Abre un proyecto y usa “Guardar plantilla”.</p>
        </CleanCard>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data.templates.map((template) => (
            <CleanCard key={template.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-slate-900">{template.name}</h2>
                  <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                    {template.category || 'General'} · creada {formatDate(template.createdAt)}
                    {template.createdBy ? ` · ${template.createdBy}` : ''}
                  </p>
                </div>
                <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: template.color }} />
              </div>

              {template.description && <p className="mt-2 line-clamp-2 text-xs text-slate-500">{template.description}</p>}

              <form className="mt-4 space-y-3 border-t border-slate-100 pt-4" onSubmit={(event) => {
                event.preventDefault();
                createProject.mutate({ templateId: template.id, name: names[template.id] ?? '', deadline: deadlines[template.id] ?? '' });
              }}>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                  <CleanInput value={names[template.id] ?? ''} onChange={(event) => setNames({ ...names, [template.id]: event.target.value })} required placeholder="Nombre del nuevo proyecto" />
                  <CleanInput type="date" value={deadlines[template.id] ?? ''} onChange={(event) => setDeadlines({ ...deadlines, [template.id]: event.target.value })} className="tabular-nums" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <CleanButton type="submit" size="sm" disabled={createProject.isPending || !(names[template.id] ?? '').trim()}>Crear proyecto</CleanButton>
                  <CleanButton type="button" variant="danger-ghost" size="sm" disabled={deleteTemplate.isPending} onClick={async () => { if (await confirm({ title: 'Eliminar plantilla', description: template.name, confirmLabel: 'Eliminar', tone: 'danger' })) deleteTemplate.mutate(template.id); }}>Eliminar</CleanButton>
                </div>
              </form>
            </CleanCard>
          ))}
        </div>
      )}

      {(createProject.isError || deleteTemplate.isError) && (
        <ErrorState message={(() => {
          const mutationError = createProject.error ?? deleteTemplate.error;
          return mutationError instanceof Error ? mutationError.message : 'No se pudo completar la acción.';
        })()} />
      )}
    </div>
  );
}
