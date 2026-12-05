import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive } from 'lucide-react';
import { CleanButton, CleanCard } from '../../components/clean';
import { ErrorState, Skeleton } from '../../components/ui';
import { useConfirm, useToast } from '../../components/feedback';
import { apiGet, apiPost } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { TrashData } from '../../types';

export function TrashPage() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, isLoading, error } = useQuery({ queryKey: ['trash'], queryFn: () => apiGet<TrashData>('trash.php') });

  const restore = useMutation({
    mutationFn: (projectId: number) => apiPost<{ success: boolean }>('trash.php', { action: 'restore', project_id: projectId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['trash'] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast('Proyecto restaurado.');
    },
  });

  const destroy = useMutation({
    mutationFn: (projectId: number) => apiPost<{ success: boolean }>('trash.php', { action: 'delete_forever', project_id: projectId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['trash'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast('Proyecto eliminado definitivamente.');
    },
  });

  if (isLoading) return <div className="space-y-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-16" />)}</div>;
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar la papelera.'} />;

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Papelera</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Los proyectos archivados no aparecen en dashboards, tareas ni agencias invitadas. Puedes restaurarlos o,
          si eres administrador, eliminarlos definitivamente.
        </p>
      </div>

      {data.projects.length === 0 ? (
        <CleanCard className="px-6 py-16 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Archive className="h-5 w-5" /></span>
          <p className="mt-3 text-sm font-medium text-slate-900">La papelera está vacía</p>
          <p className="mt-1 text-xs text-slate-500">Cuando archives un proyecto aparecerá aquí.</p>
        </CleanCard>
      ) : (
        <CleanCard className="overflow-hidden">
          <ul className="divide-y divide-slate-100">
            {data.projects.map((project) => (
              <li key={project.id} className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{project.name}</p>
                    <p className="truncate text-xs tabular-nums text-slate-500">
                      Archivado el {formatDate(project.archivedAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      {project.archivedBy ? ` · por ${project.archivedBy}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-shrink-0 items-center gap-2">
                  <CleanButton size="sm" disabled={restore.isPending} onClick={() => restore.mutate(project.id)}>Restaurar</CleanButton>
                  {data.isAdmin && (
                    <CleanButton
                      variant="danger-ghost"
                      size="sm"
                      disabled={destroy.isPending}
                      onClick={async () => {
                        if (await confirm({ title: 'Eliminar definitivamente', description: 'Se eliminará el proyecto y todos sus archivos. Esta acción no se puede deshacer.', confirmLabel: 'Eliminar definitivamente', tone: 'danger' })) destroy.mutate(project.id);
                      }}
                    >
                      Eliminar definitivamente
                    </CleanButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </CleanCard>
      )}

      {(restore.isError || destroy.isError) && (
        <ErrorState message={(() => {
          const mutationError = restore.error ?? destroy.error;
          return mutationError instanceof Error ? mutationError.message : 'No se pudo completar la acción.';
        })()} />
      )}
    </div>
  );
}
