import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Calendar, Check, ChevronDown, ChevronUp, ExternalLink, GripVertical, List, Lock, Plus, Search, Trash2, X } from 'lucide-react';
import { Fragment, useDeferredValue, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { CleanCard as Card } from '../../components/clean';
import { ExportButton } from '../../components/ExportButton';
import { useConfirm, useToast } from '../../components/feedback';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { apiGet, apiPost, apiPostRoot } from '../../lib/api';
import { formatDate, initials, isOverdue } from '../../lib/format';
import type { Task, TasksResponse } from '../../types';
import { useBootstrap } from '../auth/BootstrapProvider';
import { TaskDetailModal } from './TaskDetailModal';
import { AssigneeAvatars, taskAssigneeIds } from './AssigneePicker';
import { EMPTY_EXTRAS, extrasCount, saveTaskExtras, TaskExtras, type TaskExtrasValue } from './TaskExtras';
import { CleanButton, cleanButtonClass, CleanCard, CleanInput, CleanModal, Segmented, UnderlineTabs, type TabItem } from '../../components/clean';

const PRIORITY_DOTS: Record<string, string> = {
  urgente: 'bg-rose-500',
  alta: 'bg-amber-500',
  media: 'bg-indigo-500',
  baja: 'bg-slate-300',
};

const KIND_DOTS: Record<string, string> = { open: 'bg-slate-400', in_progress: 'bg-amber-500', done: 'bg-emerald-500' };

export function TasksPage() {
  const queryClient = useQueryClient();
  const bootstrap = useBootstrap();
  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  const [projectId, setProjectId] = useState('');
  const [priority, setPriority] = useState('todas');
  const [assigned, setAssigned] = useState('todos');
  const [search, setSearch] = useState('');
  const [quickFilter, setQuickFilter] = useState<'all' | 'mine' | 'overdue' | 'unassigned' | 'week' | 'done'>('all');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('vertice_task_groups_collapsed') ?? '{}') as Record<string, boolean>; } catch { return {}; }
  });
  const [showCreate, setShowCreate] = useState(false);
  const [createDirty, setCreateDirty] = useState(false);
  const [createDefaults, setCreateDefaults] = useState<{ status?: string; projectId?: string }>({});
  const [createExtras, setCreateExtras] = useState<TaskExtrasValue>(EMPTY_EXTRAS);
  // Proyecto elegido en el formulario de alta ('' = tarea general sin proyecto)
  const [createProjectId, setCreateProjectId] = useState('');
  const [expandedColumns, setExpandedColumns] = useState<Record<string, boolean>>({});
  const [showAllDoneList, setShowAllDoneList] = useState(false);
  const [draggingTaskId, setDraggingTaskId] = useState<number | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<number | null>(null);
  const [detailTask, setDetailTask] = useState<{ id: number; projectId: number | null; projectName: string | null } | null>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try { localStorage.setItem('vertice_task_groups_collapsed', JSON.stringify(collapsedGroups)); } catch { /* almacenamiento no disponible */ }
  }, [collapsedGroups]);

  const openCreate = (defaults: { status?: string; projectId?: string } = {}) => {
    setCreateDefaults(defaults);
    const defaultProject = defaults.projectId ?? projectId;
    setCreateProjectId(defaultProject === 'none' ? '' : defaultProject);
    setCreateDirty(false);
    setCreateExtras(EMPTY_EXTRAS);
    setShowCreate(true);
  };
  const closeCreate = async () => {
    if (createTask.isPending) return;
    if ((createDirty || extrasCount(createExtras) > 0) && !(await confirm({ title: 'Descartar tarea', description: 'Se perderán los datos introducidos.', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', tone: 'danger' }))) return;
    setCreateDirty(false);
    setShowCreate(false);
    setCreateDefaults({});
  };
  useUnsavedChanges(showCreate && createDirty, 'Tienes datos sin guardar de la nueva tarea.');
  const deferredSearch = useDeferredValue(search);

  useEffect(() => {
    setSelectedIds([]);
  }, [quickFilter, projectId, priority, assigned, deferredSearch]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['tasks', projectId, priority, assigned, deferredSearch],
    queryFn: () => apiGet<TasksResponse>('tasks.php', {
      project_id: projectId,
      priority,
      assigned_to: assigned,
      search: deferredSearch,
    }),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['project'] });
    void queryClient.invalidateQueries({ queryKey: ['project-tabs'] });
    void queryClient.invalidateQueries({ queryKey: ['project-insights'] });
  };

  const updateStatus = useMutation({
    mutationFn: ({ taskId, nextStatus, taskProjectId }: { taskId: number; nextStatus: string; taskProjectId: number | null; silent?: boolean }) =>
      apiPost<{ success: boolean }>('tasks.php', { action: 'update_status', project_id: taskProjectId ?? '', task_id: taskId, status: nextStatus }),
    onMutate: async ({ taskId, nextStatus }) => {
      await queryClient.cancelQueries({ queryKey: ['tasks'] });
      const previous = queryClient.getQueriesData<TasksResponse>({ queryKey: ['tasks'] });
      let previousStatus: string | undefined;
      previous.forEach(([, value]) => {
        const task = value?.tasks.find((item) => item.id === taskId);
        if (task && previousStatus === undefined) previousStatus = task.status;
      });
      queryClient.setQueriesData<TasksResponse>({ queryKey: ['tasks'] }, (old) => {
        if (!old) return old;
        const statusLabel = old.statuses.find((status) => status.key === nextStatus)?.label ?? nextStatus;
        const tasks = old.tasks.map((task) => task.id === taskId ? { ...task, status: nextStatus, statusLabel } : task);
        const statusCounts: Record<string, number> = {};
        tasks.forEach((task) => { statusCounts[task.status] = (statusCounts[task.status] ?? 0) + 1; });
        return { ...old, tasks, statusCounts };
      });
      return { previous, previousStatus };
    },
    onError: (mutationError, _variables, context) => {
      context?.previous.forEach(([key, value]) => queryClient.setQueryData(key, value));
      toast(mutationError instanceof Error ? mutationError.message : 'No se pudo cambiar el estado de la tarea.', 'error');
    },
    onSuccess: (_result, variables, context) => {
      if (variables.silent) return;
      const label = data?.statuses.find((status) => status.key === variables.nextStatus)?.label ?? variables.nextStatus;
      const canUndo = context?.previousStatus !== undefined && context.previousStatus !== variables.nextStatus;
      toast(`Tarea movida a ${label}`, 'success', canUndo ? {
        action: {
          label: 'Deshacer',
          onClick: () => updateStatus.mutate({ taskId: variables.taskId, nextStatus: context!.previousStatus!, taskProjectId: variables.taskProjectId, silent: true }),
        },
      } : undefined);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const createTask = useMutation({
    mutationFn: async (body: Record<string, string>) => {
      const result = await apiPost<{ success: boolean; id: number }>('tasks.php', { action: 'create', ...body });
      // La tarea ya existe: los extras que fallen se avisan, pero no deshacen la creación.
      const failed = body.project_id && extrasCount(createExtras) > 0 ? await saveTaskExtras(Number(body.project_id), result.id, createExtras) : [];
      return { failed };
    },
    onSuccess: ({ failed }) => {
      const withExtras = extrasCount(createExtras) > 0;
      setCreateDirty(false);
      setShowCreate(false);
      setCreateDefaults({});
      setCreateExtras(EMPTY_EXTRAS);
      refresh();
      if (failed.length > 0) toast(`Tarea creada, pero no se pudo guardar: ${failed.join(' · ')}`, 'error');
      else toast(withExtras ? 'Tarea creada con sus adjuntos.' : 'Tarea creada correctamente.');
    },
  });

  const bulkStatus = useMutation({
    mutationFn: (status: string) => apiPost<{ success: boolean }>('tasks.php', { action: 'bulk_status', task_ids: JSON.stringify(selectedIds), status }),
    onSuccess: () => {
      setSelectedIds([]);
      setSelectionMode(false);
      refresh();
      toast('Tareas actualizadas.');
    },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudieron actualizar las tareas.', 'error'),
  });

  const bulkAssign = useMutation({
    mutationFn: (assignedUserId: string) => apiPost<{ success: boolean }>('tasks.php', { action: 'bulk_assign', task_ids: JSON.stringify(selectedIds), assigned_user_id: assignedUserId }),
    onSuccess: () => {
      setSelectedIds([]);
      setSelectionMode(false);
      refresh();
      toast('Responsable actualizado.');
    },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo asignar el responsable.', 'error'),
  });

  const bulkDelete = useMutation({
    mutationFn: () => apiPost<{ success: boolean }>('tasks.php', { action: 'bulk_delete', task_ids: JSON.stringify(selectedIds) }),
    onSuccess: () => {
      setSelectedIds([]);
      setSelectionMode(false);
      refresh();
      toast('Tareas eliminadas.');
    },
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudieron eliminar las tareas.', 'error'),
  });

  const reorderTask = useMutation({
    mutationFn: ({ taskId, projectId: taskProjectId, status, orderedIds }: { taskId: number; projectId: number | null; status: string; orderedIds: number[] }) =>
      apiPostRoot<{ success: boolean }>('/api/tasks.php', {
        action: 'reorder',
        project_id: taskProjectId ?? '',
        task_id: taskId,
        status,
        ordered_ids: JSON.stringify(orderedIds),
      }),
    onError: (mutationError) => toast(mutationError instanceof Error ? mutationError.message : 'No se pudo reordenar la tarea.', 'error'),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const allTasks = data?.tasks ?? [];
  const doneKeys = new Set((data?.statuses ?? []).filter((status) => status.kind === 'done').map((status) => status.key));
  const today = new Date().toISOString().slice(0, 10);
  const weekEnd = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const quickCounts = {
    all: allTasks.length,
    mine: allTasks.filter((task) => taskAssigneeIds(task).includes(bootstrap.user.id)).length,
    overdue: allTasks.filter((task) => !!task.dueDate && task.dueDate < today && !doneKeys.has(task.status)).length,
    unassigned: allTasks.filter((task) => !task.assignee).length,
    week: allTasks.filter((task) => !!task.dueDate && task.dueDate >= today && task.dueDate <= weekEnd && !doneKeys.has(task.status)).length,
    done: allTasks.filter((task) => doneKeys.has(task.status)).length,
  };
  const quickFilteredTasks = allTasks.filter((task) => {
    if (quickFilter === 'mine') return taskAssigneeIds(task).includes(bootstrap.user.id);
    if (quickFilter === 'overdue') return !!task.dueDate && task.dueDate < today && !doneKeys.has(task.status);
    if (quickFilter === 'unassigned') return !task.assignee;
    if (quickFilter === 'week') return !!task.dueDate && task.dueDate >= today && task.dueDate <= weekEnd && !doneKeys.has(task.status);
    if (quickFilter === 'done') return doneKeys.has(task.status);
    return true;
  });
  const tasksByStatus = (() => {
    const map: Record<string, Task[]> = {};
    quickFilteredTasks.forEach((task) => { (map[task.status] ??= []).push(task); });
    return map;
  })();
  const hasFilters = search !== '' || projectId !== '' || priority !== 'todas' || assigned !== 'todos' || quickFilter !== 'all';
  const priorityRank: Record<string, number> = { urgente: 0, alta: 1, media: 2, baja: 3 };
  const byPriority = (a: Task, b: Task) =>
    (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9)
    || (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31')
    || b.id - a.id;
  const activeInList = quickFilteredTasks.filter((task) => !doneKeys.has(task.status)).sort(byPriority);
  const completedInList = quickFilteredTasks.filter((task) => doneKeys.has(task.status)).sort((a, b) => (b.dueDate ?? '').localeCompare(a.dueDate ?? '') || b.id - a.id);
  const listTasks = [...activeInList, ...(showAllDoneList ? completedInList : completedInList.slice(0, 6))];
  const hiddenCompletedInList = showAllDoneList ? 0 : Math.max(0, completedInList.length - 6);
  const agencyGroups = (() => {
    const agencies = new Map<number, { id: number; name: string; tasks: Task[]; projects: Map<number, { id: number; name: string; color: string; tasks: Task[] }> }>();
    listTasks.forEach((task) => {
      const agencyId = task.agencyId ?? 0;
      let agency = agencies.get(agencyId);
      if (!agency) {
        agency = { id: agencyId, name: task.agencyName ?? 'Mi agencia', tasks: [], projects: new Map() };
        agencies.set(agencyId, agency);
      }
      agency.tasks.push(task);
      // Las tareas sin proyecto se agrupan en "Sin proyecto" (id 0), al final de la agencia.
      const groupId = task.projectId ?? 0;
      let project = agency.projects.get(groupId);
      if (!project) {
        project = { id: groupId, name: task.projectName ?? 'Sin proyecto', color: task.projectColor, tasks: [] };
        agency.projects.set(groupId, project);
      }
      project.tasks.push(task);
    });
    return Array.from(agencies.values())
      .map((agency) => ({ ...agency, projects: Array.from(agency.projects.values()).sort((a, b) => (a.id === 0 ? 1 : 0) - (b.id === 0 ? 1 : 0) || a.name.localeCompare(b.name, 'es')) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  })();
  const multipleAgencies = agencyGroups.length > 1;
  const statusDot = (statusKey: string) => KIND_DOTS[(data?.statuses.find((status) => status.key === statusKey)?.kind) ?? 'open'];

  const toggleSelection = (taskId: number) => setSelectedIds((current) => current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId]);
  const toggleGroup = (key: string) => setCollapsedGroups((current) => ({ ...current, [key]: !current[key] }));

  const moveTask = (draggedId: number, targetStatus: string, targetTask?: Task) => {
    const draggedTask = allTasks.find((task) => task.id === draggedId);
    if (!draggedTask || !draggedTask.editable) return;
    setDragOverStatus(null);
    setDragOverTaskId(null);
    setDraggingTaskId(null);

    if (targetTask && targetTask.id !== draggedId && targetTask.projectId === draggedTask.projectId) {
      const ordered = allTasks
        .filter((task) => task.projectId === draggedTask.projectId && task.status === targetStatus && task.id !== draggedId)
        .map((task) => task.id);
      const targetIndex = ordered.indexOf(targetTask.id);
      if (targetIndex >= 0) ordered.splice(targetIndex, 0, draggedId);
      else ordered.push(draggedId);
      reorderTask.mutate({ taskId: draggedId, projectId: draggedTask.projectId, status: targetStatus, orderedIds: ordered });
      return;
    }

    if (draggedTask.status !== targetStatus) {
      updateStatus.mutate({ taskId: draggedId, nextStatus: targetStatus, taskProjectId: draggedTask.projectId });
    }
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null;
      if (element?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (showCreate || detailTask) return;
      if (event.key.toLowerCase() === 'n' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        openCreate({});
      } else if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [showCreate, detailTask]);

  type QuickKey = typeof quickFilter;
  const quickTabs: Array<TabItem<QuickKey>> = [
    { key: 'all', label: 'Todas', count: quickCounts.all },
    { key: 'mine', label: 'Mis tareas', count: quickCounts.mine },
    { key: 'overdue', label: 'Vencidas', count: quickCounts.overdue },
    { key: 'unassigned', label: 'Sin asignar', count: quickCounts.unassigned },
    { key: 'week', label: 'Esta semana', count: quickCounts.week },
    { key: 'done', label: 'Completadas', count: quickCounts.done },
  ];
  const filterSelect = 'h-9 rounded-full border-slate-200 bg-white';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Tareas</h1>
          <p className="mt-1 text-sm text-slate-500">{quickFilteredTasks.length} de {allTasks.length} tareas · vista global de tus proyectos</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Vista" value={view} onChange={setView} options={[{ key: 'kanban', label: 'Tablero' }, { key: 'list', label: 'Lista' }]} />
          <ExportButton url={`/export.php?type=tasks&format=csv${projectId && projectId !== 'none' ? `&project_id=${projectId}` : ''}`} format="csv" className={`${cleanButtonClass('ghost', 'sm')} hidden sm:inline-flex`} title="Exportar tareas a CSV">CSV</ExportButton>
          <ExportButton url={`/export.php?type=tasks&format=pdf${projectId && projectId !== 'none' ? `&project_id=${projectId}` : ''}`} format="pdf" className={`${cleanButtonClass('ghost', 'sm')} hidden sm:inline-flex`} title="Exportar tareas a PDF">PDF</ExportButton>
          <CleanButton
            variant="secondary"
            icon={<Check className="h-4 w-4" />}
            aria-pressed={selectionMode}
            onClick={() => { setSelectionMode((current) => !current); setSelectedIds([]); }}
            className={selectionMode ? 'border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-200 hover:bg-brand-50' : ''}
            title="Seleccionar varias tareas"
          >
            <span className="hidden sm:inline">{selectionMode ? 'Seleccionando' : 'Seleccionar'}</span>
          </CleanButton>
          <CleanButton icon={<Plus className="h-4 w-4" />} onClick={() => openCreate({})} title="Nueva tarea (N)" aria-haspopup="dialog">Nueva tarea</CleanButton>
        </div>
      </div>

      <CleanCard>
        <div className="px-5 pt-4">
          <UnderlineTabs items={quickTabs} value={quickFilter} onChange={setQuickFilter} />
        </div>
        <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <CleanInput id="tasks-search" ref={searchRef} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar tarea, proyecto o descripción" aria-label="Buscar tareas" className="pl-9 pr-10" />
            <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-500">/</kbd>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:items-center">
            <Select value={projectId} onChange={(event) => setProjectId(event.target.value)} aria-label="Filtrar por proyecto" className={filterSelect}><option value="">Todos los proyectos</option>{data?.canCreateWithoutProject && <option value="none">Sin proyecto</option>}{data?.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</Select>
            <Select value={priority} onChange={(event) => setPriority(event.target.value)} aria-label="Filtrar por prioridad" className={filterSelect}><option value="todas">Todas las prioridades</option><option value="urgente">Urgente</option><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></Select>
            <Select value={assigned} onChange={(event) => setAssigned(event.target.value)} aria-label="Filtrar por responsable" className={filterSelect}><option value="todos">Todos los miembros</option><option value="sin_asignar">Sin asignar</option>{data?.collaborators.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</Select>
          </div>
          {hasFilters && <CleanButton variant="ghost" size="sm" icon={<X className="h-3.5 w-3.5" />} onClick={() => { setSearch(''); setProjectId(''); setPriority('todas'); setAssigned('todos'); setQuickFilter('all'); }}>Limpiar</CleanButton>}
        </div>
        {view === 'kanban' && <p className="hidden items-center gap-1.5 border-t border-slate-100 px-5 py-2.5 text-xs text-slate-500 sm:flex"><GripVertical className="h-3.5 w-3.5" />Arrastra las tarjetas para cambiarlas de columna o reordenarlas</p>}
      </CleanCard>

      {isLoading ? (
        <div className="grid gap-5 md:grid-cols-3">{Array.from({ length: 3 }).map((_, column) => <div key={column} className="space-y-3">{Array.from({ length: 3 }).map((_, card) => <Skeleton key={card} className="h-32 rounded-xl" />)}</div>)}</div>
      ) : error ? <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar las tareas.'} /> : !data || data.tasks.length === 0 || quickFilteredTasks.length === 0 ? (
        <CleanCard className="px-5 py-16 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><List className="h-5 w-5" /></span>
          <p className="mt-3 text-sm font-medium text-slate-900">No hay tareas que mostrar</p>
          <p className="mt-1 text-xs text-slate-500">{hasFilters ? 'Prueba con otra pestaña o limpia los filtros.' : 'Aún no hay tareas registradas en tus proyectos.'}</p>
          {hasFilters
            ? <CleanButton variant="secondary" size="sm" className="mt-4" onClick={() => { setSearch(''); setProjectId(''); setPriority('todas'); setAssigned('todos'); setQuickFilter('all'); }}>Ver todas</CleanButton>
            : <CleanButton size="sm" className="mt-4" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => openCreate({})}>Nueva tarea</CleanButton>}
        </CleanCard>
      ) : view === 'kanban' ? (
        <div className="flex items-start gap-4 overflow-x-auto pb-4">
          {data.statuses.map((status) => {
            const columnTasks = tasksByStatus[status.key] ?? [];
            const expanded = expandedColumns[status.key] ?? false;
            const displayedTasks = expanded ? columnTasks : columnTasks.slice(0, 6);
            const hiddenTasks = columnTasks.length - displayedTasks.length;
            const scrollable = expanded && displayedTasks.length > 6;
            return (
              <div key={status.key} className="w-[300px] flex-shrink-0 space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${KIND_DOTS[status.kind] ?? 'bg-slate-400'}`} /><h3 className="text-xs font-medium text-slate-900">{status.label}</h3></div>
                  <div className="flex items-center gap-1">
                    <span className="rounded-full bg-slate-200/60 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">{columnTasks.length}</span>
                    <button type="button" onClick={() => openCreate({ status: status.key, projectId: projectId || undefined })} className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-white hover:text-slate-900" title={`Nueva tarea en ${status.label}`}><Plus className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
                <div
                  className={`min-h-[280px] space-y-2.5 rounded-2xl p-2.5 transition-colors ${dragOverStatus === status.key ? 'bg-brand-50/60 ring-2 ring-brand-300' : 'bg-slate-100/40 ring-1 ring-inset ring-slate-200/40'} ${scrollable ? 'max-h-[calc(100vh-22rem)] overflow-y-auto' : ''}`}
                  onDragOver={(event) => {
                    if (draggingTaskId === null) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    if (dragOverStatus !== status.key) setDragOverStatus(status.key);
                  }}
                  onDragLeave={(event) => {
                    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    setDragOverStatus((current) => current === status.key ? null : current);
                    setDragOverTaskId(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const droppedId = Number(event.dataTransfer.getData('text/plain')) || draggingTaskId;
                    if (droppedId) moveTask(droppedId, status.key);
                    else {
                      setDragOverStatus(null);
                      setDragOverTaskId(null);
                      setDraggingTaskId(null);
                    }
                  }}
                >
                  {columnTasks.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">Sin tareas</p>
                  ) : displayedTasks.map((task) => (
                    <article
                      key={task.id}
                      onClick={(event) => { if ((event.target as HTMLElement).closest('a,button,select,input,textarea')) return; setDetailTask({ id: task.id, projectId: task.projectId, projectName: task.projectName }); }}
                      onDragOver={(event) => {
                        if (draggingTaskId === null || draggingTaskId === task.id) return;
                        event.preventDefault();
                        event.stopPropagation();
                        event.dataTransfer.dropEffect = 'move';
                        setDragOverStatus(status.key);
                        setDragOverTaskId(task.id);
                      }}
                      onDragLeave={() => setDragOverTaskId((current) => current === task.id ? null : current)}
                      onDrop={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const droppedId = Number(event.dataTransfer.getData('text/plain')) || draggingTaskId;
                        if (droppedId) moveTask(droppedId, status.key, task);
                      }}
                      className={`group cursor-pointer rounded-2xl border bg-white p-3.5 shadow-2xs transition ${dragOverTaskId === task.id ? 'border-brand-300 ring-2 ring-brand-300 ring-offset-1' : 'border-slate-200/70 hover:border-slate-300 hover:shadow-sm'} ${draggingTaskId === task.id ? 'opacity-40' : ''}`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1">
                          {selectionMode && (
                            <input type="checkbox" checked={selectedIds.includes(task.id)} onChange={() => toggleSelection(task.id)} onClick={(event) => event.stopPropagation()} className="h-3.5 w-3.5 flex-shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500" aria-label={`Seleccionar ${task.title}`} />
                          )}
                          {task.editable && (
                            <span
                              draggable
                              onDragStart={(event) => {
                                event.dataTransfer.effectAllowed = 'move';
                                event.dataTransfer.setData('text/plain', String(task.id));
                                setDraggingTaskId(task.id);
                              }}
                              onDragEnd={() => { setDraggingTaskId(null); setDragOverStatus(null); setDragOverTaskId(null); }}
                              className="-ml-1 cursor-grab rounded p-0.5 text-slate-300 opacity-0 transition hover:text-slate-500 group-hover:opacity-100 active:cursor-grabbing"
                              title="Arrastrar para mover o reordenar"
                            >
                              <GripVertical className="h-3.5 w-3.5" />
                            </span>
                          )}
                          {task.projectId !== null ? (
                            <Link to={`/projects/${task.projectId}`} draggable={false} className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-brand-600" title={task.projectName ?? undefined}>
                              <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full" style={{ backgroundColor: task.projectColor }} />
                              <span className="truncate">{task.projectName}</span>
                            </Link>
                          ) : (
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-slate-400">
                              <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full" style={{ backgroundColor: task.projectColor }} />
                              <span className="truncate">Sin proyecto</span>
                            </span>
                          )}
                        </div>
                        {task.clientHidden && <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800" title="Tarea interna: el cliente no la ve"><Lock className="h-2.5 w-2.5" />Interna</span>}
                        <span className="inline-flex flex-shrink-0 items-center gap-1 text-xs capitalize text-slate-500" title={`Prioridad ${task.priority}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${PRIORITY_DOTS[task.priority] ?? PRIORITY_DOTS.baja}`} />
                          {task.priority}
                        </span>
                      </div>
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={doneKeys.has(task.status)}
                          disabled={!task.editable || updateStatus.isPending}
                          onChange={() => {
                            const next = doneKeys.has(task.status)
                              ? data.statuses.find((option) => option.kind === 'open')?.key
                              : data.statuses.find((option) => option.kind === 'done')?.key;
                            if (next) updateStatus.mutate({ taskId: task.id, nextStatus: next, taskProjectId: task.projectId });
                          }}
                          onClick={(event) => event.stopPropagation()}
                          className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 cursor-pointer rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
                          title={doneKeys.has(task.status) ? 'Marcar como pendiente' : 'Marcar como completada'}
                        />
                        <h4 className={`min-w-0 flex-1 text-xs font-semibold leading-snug transition group-hover:text-brand-600 sm:text-[13px] ${doneKeys.has(task.status) ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                          <button type="button" onClick={(event) => { event.stopPropagation(); setDetailTask({ id: task.id, projectId: task.projectId, projectName: task.projectName }); }} className="text-left">{task.title}</button>
                        </h4>
                      </div>
                      {task.parentTaskId && <p className="mt-1 text-xs font-medium text-slate-500">Subtarea</p>}
                      {task.description && <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{task.description}</p>}
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                        <div className="flex min-w-0 items-center gap-2">
                          {task.assignees && task.assignees.length > 0 ? (
                            <span className="inline-flex max-w-[130px] text-xs font-medium text-slate-600"><AssigneeAvatars people={task.assignees} size="xs" showName /></span>
                          ) : task.assignee ? (
                            <span className="inline-flex max-w-[110px] items-center gap-1.5 truncate text-xs font-medium text-slate-600" title={task.assignee}>
                              <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-[7px] font-semibold text-brand-700">{initials(task.assignee)}</span>
                              <span className="truncate">{task.assignee}</span>
                            </span>
                          ) : <span className="text-xs text-slate-300">Sin asignar</span>}
                          {task.dueDate && <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs ${isOverdue(task.dueDate) ? 'font-semibold text-rose-600' : 'text-slate-400'}`}><Calendar className="h-3 w-3" />{formatDate(task.dueDate)}</span>}
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-1">
                          {task.editable ? (
                            <div className="relative inline-flex items-center">
                              <span className={`pointer-events-none absolute left-2 h-1.5 w-1.5 rounded-full ${statusDot(task.status)}`} />
                              <Select value={task.status} disabled={updateStatus.isPending} onChange={(event) => updateStatus.mutate({ taskId: task.id, nextStatus: event.target.value, taskProjectId: task.projectId })} className="h-7 cursor-pointer rounded-full border-transparent bg-slate-100 pl-5 pr-7 text-xs font-medium text-slate-700 hover:bg-slate-200/70">
                                {data.statuses.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                              </Select>
                            </div>
                          ) : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{task.statusLabel}</span>}
                          {task.projectId !== null && <Link to={`/projects/${task.projectId}`} className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" title="Ver en proyecto"><ExternalLink className="h-3.5 w-3.5" /></Link>}
                        </div>
                      </div>
                    </article>
                  ))}
                  {hiddenTasks > 0 && (
                    <button type="button" onClick={() => setExpandedColumns((current) => ({ ...current, [status.key]: true }))} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-full text-xs font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25">
                      Ver {hiddenTasks} {status.kind === 'done' ? 'completadas' : 'tareas'} más <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {expanded && columnTasks.length > 6 && (
                    <button type="button" onClick={() => setExpandedColumns((current) => ({ ...current, [status.key]: false }))} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-full text-xs font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25">
                      Mostrar menos <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto lg:overflow-visible">
            <table className="w-full text-left text-xs text-slate-600">
              <thead className="border-b border-slate-100 text-xs text-slate-500">
                <tr><th className="px-5 py-3 font-medium">Tarea</th><th className="px-3 py-3 font-medium">Responsable</th><th className="px-3 py-3 font-medium">Prioridad</th><th className="px-3 py-3 font-medium">Vencimiento</th><th className="px-3 py-3 font-medium">Estado</th><th className="px-5 py-3 text-right font-medium"></th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agencyGroups.map((agency) => (
                  <Fragment key={`agency-${agency.id}`}>
                    {multipleAgencies && (() => {
                      const agencyKey = `agency-${agency.id}`;
                      const agencyCollapsed = collapsedGroups[agencyKey] ?? false;
                      return (
                        <tr className="bg-slate-50">
                          <td colSpan={6} className="px-5 py-2.5">
                            <button type="button" onClick={() => toggleGroup(agencyKey)} aria-expanded={!agencyCollapsed} className="flex w-full flex-wrap items-center gap-2 text-left">
                              <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition-transform ${agencyCollapsed ? '-rotate-90' : ''}`} />
                              <Building2 className="h-3.5 w-3.5 text-slate-400" />
                              <span className="text-xs font-medium text-slate-600">{agency.name}</span>
                              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">{agency.tasks.length} tarea{agency.tasks.length === 1 ? '' : 's'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })()}
                    {!collapsedGroups[`agency-${agency.id}`] && agency.projects.map((project) => {
                      const groupKey = `project-${agency.id}-${project.id}`;
                      const collapsed = collapsedGroups[groupKey] ?? false;
                      const done = project.tasks.filter((task) => doneKeys.has(task.status)).length;
                      const progress = project.tasks.length > 0 ? Math.round((done / project.tasks.length) * 100) : 0;
                      return (
                        <Fragment key={`project-${agency.id}-${project.id}`}>
                          <tr className="bg-slate-50/90">
                            <td colSpan={6} className="sticky top-14 z-[5] bg-slate-50/95 px-5 py-2 backdrop-blur">
                              <div className="flex flex-wrap items-center gap-2">
                                <button type="button" onClick={() => toggleGroup(groupKey)} aria-expanded={!collapsed} className="flex min-w-0 items-center gap-2 text-left">
                                  <ChevronDown className={`h-3.5 w-3.5 flex-shrink-0 text-slate-400 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
                                  <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
                                  <span className="truncate text-xs font-medium text-slate-900">{project.name}</span>
                                </button>
                                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">{project.tasks.length} tarea{project.tasks.length === 1 ? '' : 's'}</span>
                                <div className="hidden w-24 sm:block"><div className="flex items-center gap-1.5"><div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-brand-500" style={{ width: `${progress}%` }} /></div><span className="text-xs font-semibold tabular-nums text-slate-500">{progress}%</span></div></div>
                                {!multipleAgencies && <span className="text-xs text-slate-500">· {agency.name}</span>}
                                <button type="button" onClick={() => openCreate({ projectId: project.id > 0 ? String(project.id) : '' })} className="ml-auto flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-white hover:text-slate-900" title={project.id > 0 ? `Nueva tarea en ${project.name}` : 'Nueva tarea sin proyecto'}><Plus className="h-3.5 w-3.5" /></button>
                              </div>
                            </td>
                          </tr>
                          {!collapsed && project.tasks.map((task) => (
                            <tr key={task.id} onClick={(event) => { if ((event.target as HTMLElement).closest('a,button,select,input,textarea')) return; setDetailTask({ id: task.id, projectId: task.projectId, projectName: task.projectName }); }} className="cursor-pointer transition hover:bg-slate-50/60">
                              <td className="px-5 py-3">
                                <div className="flex items-start gap-2">
                                  {selectionMode && <input type="checkbox" checked={selectedIds.includes(task.id)} onChange={() => toggleSelection(task.id)} onClick={(event) => event.stopPropagation()} className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500" aria-label={`Seleccionar ${task.title}`} />}
                                  <div className="min-w-0">
                                    <button type="button" onClick={(event) => { event.stopPropagation(); setDetailTask({ id: task.id, projectId: task.projectId, projectName: task.projectName }); }} className={`text-left font-medium transition hover:text-brand-600 ${doneKeys.has(task.status) ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{task.title}</button>
                                    {task.description && <div className="mt-0.5 max-w-sm truncate text-xs text-slate-500">{task.description}</div>}
                                  </div>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                {task.assignees && task.assignees.length > 0 ? <span className="inline-flex max-w-[180px] text-xs text-slate-600"><AssigneeAvatars people={task.assignees} showName /></span> : task.assignee ? <span className="inline-flex items-center gap-1.5 text-xs text-slate-600"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-50 text-[8px] font-semibold text-brand-700">{initials(task.assignee)}</span>{task.assignee}</span> : <span className="text-xs text-slate-300">Sin asignar</span>}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3"><span className="inline-flex items-center gap-1.5 text-xs capitalize text-slate-500"><span className={`h-1.5 w-1.5 rounded-full ${PRIORITY_DOTS[task.priority] ?? PRIORITY_DOTS.baja}`} />{task.priority}</span></td>
                              <td className={`whitespace-nowrap px-3 py-3 text-xs ${isOverdue(task.dueDate) ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>{task.dueDate ? formatDate(task.dueDate) : '—'}</td>
                              <td className="whitespace-nowrap px-3 py-3">
                                {task.editable ? (
                                  <div className="relative inline-flex items-center">
                                    <span className={`pointer-events-none absolute left-2.5 h-1.5 w-1.5 rounded-full ${statusDot(task.status)}`} />
                                    <Select value={task.status} disabled={updateStatus.isPending} onChange={(event) => updateStatus.mutate({ taskId: task.id, nextStatus: event.target.value, taskProjectId: task.projectId })} className="h-7 cursor-pointer rounded-full border-transparent bg-slate-100 pl-6 pr-7 text-xs font-medium text-slate-700 hover:bg-slate-200/70">{data.statuses.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</Select>
                                  </div>
                                ) : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{task.statusLabel}</span>}
                              </td>
                              <td className="whitespace-nowrap px-5 py-3 text-right">{task.projectId !== null && <Link to={`/projects/${task.projectId}`} className="inline-flex rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" title="Ver en proyecto"><ExternalLink className="h-3.5 w-3.5" /></Link>}</td>
                            </tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {(hiddenCompletedInList > 0 || (showAllDoneList && completedInList.length > 6)) && (
            <div className="border-t border-slate-100 p-3 text-center">
              {hiddenCompletedInList > 0 ? (
                <button type="button" onClick={() => setShowAllDoneList(true)} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-800">
                  Ver {hiddenCompletedInList} completadas más <ChevronDown className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button type="button" onClick={() => setShowAllDoneList(false)} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-800">
                  Mostrar menos <ChevronUp className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </Card>
      )}

      {updateStatus.isError && <ErrorState message={updateStatus.error instanceof Error ? updateStatus.error.message : 'No se pudo actualizar la tarea.'} />}

      {selectionMode && (
        <div className="fixed bottom-20 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-3xl -translate-x-1/2 rounded-2xl border border-slate-200/70 bg-white px-4 py-2.5 sm:rounded-full shadow-xl md:bottom-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700">{selectedIds.length} seleccionada{selectedIds.length === 1 ? '' : 's'}</span>
            <button type="button" onClick={() => setSelectedIds(selectedIds.length === quickFilteredTasks.length ? [] : quickFilteredTasks.map((task) => task.id))} className="text-xs font-medium text-slate-500 transition hover:text-slate-800">{selectedIds.length === quickFilteredTasks.length ? 'Quitar selección' : 'Seleccionar visibles'}</button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Select value="" disabled={selectedIds.length === 0 || bulkStatus.isPending} onChange={(event) => { if (event.target.value) bulkStatus.mutate(event.target.value); }} className="h-8 w-[130px] rounded-full text-xs">
                <option value="">Cambiar estado…</option>
                {data?.statuses.map((status) => <option key={status.key} value={status.key}>{status.label}</option>)}
              </Select>
              <Select value="" disabled={selectedIds.length === 0 || bulkAssign.isPending} onChange={(event) => bulkAssign.mutate(event.target.value)} className="h-8 w-[140px] rounded-full text-xs">
                <option value="">Asignar a…</option>
                <option value="0">Sin asignar</option>
                {data?.collaborators.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </Select>
              <button type="button" disabled={selectedIds.length === 0 || bulkDelete.isPending} onClick={async () => { if (await confirm({ title: 'Eliminar tareas', description: `Se eliminarán ${selectedIds.length} tarea${selectedIds.length === 1 ? '' : 's'}.`, confirmLabel: 'Eliminar', tone: 'danger' })) bulkDelete.mutate(); }} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25"><Trash2 className="h-3.5 w-3.5" /> Eliminar</button>
              <button type="button" onClick={() => { setSelectionMode(false); setSelectedIds([]); }} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" title="Salir de selección"><X className="h-4 w-4" /></button>
            </div>
          </div>
        </div>
      )}

      {detailTask && data && (
        <TaskDetailModal
          taskId={detailTask.id}
          projectId={detailTask.projectId}
          projectName={detailTask.projectName}
          statuses={data.statuses}
          assignees={detailTask.projectId === null ? (data.agencyMembers ?? []) : data.collaborators}
          projects={data.projects}
          onProjectAssigned={(newProjectId, newProjectName) => setDetailTask((current) => current ? { ...current, projectId: newProjectId, projectName: newProjectName } : current)}
          taskIds={(view === 'list' ? listTasks : quickFilteredTasks).map((task) => task.id)}
          onClose={() => setDetailTask(null)}
          onChanged={refresh}
        />
      )}

      {showCreate && (
        <CleanModal
          open
          onClose={() => void closeCreate()}
          icon={<Plus className="h-4 w-4" />}
          title="Nueva tarea"
          description={data?.canCreateWithoutProject ? 'Asígnala a un proyecto o déjala como tarea general' : 'Añádela directamente a uno de tus proyectos'}
          footer={(
            <>
              <CleanButton variant="ghost" onClick={() => void closeCreate()}>Cancelar</CleanButton>
              <CleanButton type="submit" form="tasks-new-task-form" disabled={createTask.isPending}>
                {createTask.isPending ? (extrasCount(createExtras) > 0 ? 'Creando y subiendo…' : 'Creando…') : 'Crear tarea'}
              </CleanButton>
            </>
          )}
        >
          <form id="tasks-new-task-form" className="space-y-5" onChange={() => setCreateDirty(true)} onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const body: Record<string, string> = {};
            form.forEach((value, key) => { body[key] = String(value); });
            createTask.mutate(body);
          }}>
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-[1fr_1.4fr]">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-900">Proyecto{data?.canCreateWithoutProject ? '' : ' *'}</label>
                  <Select name="project_id" required={!data?.canCreateWithoutProject} value={createProjectId} onChange={(event) => setCreateProjectId(event.target.value)} className="h-9 w-full">
                    <option value="">{data?.canCreateWithoutProject ? 'Sin proyecto (tarea general)' : 'Selecciona un proyecto…'}</option>
                    {data?.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-900">Título *</label>
                  <CleanInput name="title" required maxLength={200} placeholder="Ej: Revisar entrega del cliente" data-autofocus />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-900">Descripción</label>
                <textarea name="description" rows={3} placeholder="Detalles opcionales…" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-900">Prioridad</label>
                  <Select name="priority" defaultValue="media" className="h-9 w-full"><option value="baja">Baja</option><option value="media">Media</option><option value="alta">Alta</option><option value="urgente">Urgente</option></Select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-900">Estado</label>
                  <Select name="status" defaultValue={createDefaults.status ?? ''} className="h-9 w-full">
                    <option value="">Estado predeterminado</option>
                    {data?.statuses.map((status) => <option key={status.key} value={status.key}>{status.label}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-900">Vencimiento</label>
                  <CleanInput name="due_date" type="date" />
                </div>
              </div>
            </div>
            <div className="border-t border-slate-100 pt-5">
              {createProjectId
                ? <TaskExtras value={createExtras} onChange={(value) => { setCreateExtras(value); setCreateDirty(true); }} onError={(message) => toast(message, 'error')} />
                : <p className="text-xs text-slate-500">Las checklists, archivos y enlaces están disponibles en tareas con proyecto.</p>}
            </div>
            {createTask.isError && <ErrorState message={createTask.error instanceof Error ? createTask.error.message : 'No se pudo crear la tarea.'} />}
          </form>
        </CleanModal>
      )}
    </div>
  );
}
