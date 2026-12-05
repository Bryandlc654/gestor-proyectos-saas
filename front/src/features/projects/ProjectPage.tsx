import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Copy, Eye, EyeOff, LayoutTemplate, MessagesSquare, MoreHorizontal, Plus, Settings2, Share2, UserCog, UserPlus, Users } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useConfirm, useToast } from '../../components/feedback';
import { ErrorState, Skeleton } from '../../components/ui';
import { Callout, CleanButton, IconButton, Pill, PillSelect, type PillTone } from '../../components/clean';
import { apiGet, apiPost } from '../../lib/api';
import type { ApprovalsData, ProjectDetail, ProjectInsightsData, ProjectTabsData } from '../../types';
import { useBootstrap } from '../auth/BootstrapProvider';
import { TaskDetailModal } from '../tasks/TaskDetailModal';
import { ClientTaskPreview, DuplicateModal, EditProjectModal, NewTaskModal, TeamModal, TemplateModal } from './project/ProjectModals';
import { ShareProjectModal, ShareTeamModal } from './project/ShareModals';
import { Avatar, ProjectContext, type ProjectContextValue, type ProjectPermissions, type TabKey } from './project/shared';

const OverviewTab = lazy(() => import('./project/OverviewTab').then((m) => ({ default: m.OverviewTab })));
const TasksTab = lazy(() => import('./project/TasksTab').then((m) => ({ default: m.TasksTab })));
const ConversationTab = lazy(() => import('./project/ConversationTab').then((m) => ({ default: m.ConversationTab })));
const FilesTab = lazy(() => import('./project/FilesTab').then((m) => ({ default: m.FilesTab })));
const FinanceTab = lazy(() => import('./project/FinanceTab').then((m) => ({ default: m.FinanceTab })));
const ApprovalsTab = lazy(() => import('./project/ApprovalsTab').then((m) => ({ default: m.ApprovalsTab })));
const MeetingsTab = lazy(() => import('./project/MeetingsTab').then((m) => ({ default: m.MeetingsTab })));
const DocsTab = lazy(() => import('./project/DocsTab').then((m) => ({ default: m.DocsTab })));

const TAB_KEYS: TabKey[] = ['resumen', 'tareas', 'conversacion', 'archivos', 'aprobaciones', 'actas', 'docs', 'finanzas'];
// Compatibilidad con enlaces antiguos (?tab=tasks, ?tab=comments...).
const LEGACY_TABS: Record<string, [TabKey, Record<string, string>?]> = {
  tasks: ['tareas'], gantt: ['tareas', { vista: 'cronograma' }], checklists: ['tareas', { vista: 'checklists' }],
  tickets: ['conversacion', { canal: 'tickets' }], comments: ['conversacion'], adjuntos: ['archivos'], activity: ['resumen'],
};

const PROJECT_STATUS: Record<string, { label: string; tone: PillTone }> = {
  activo: { label: 'Activo', tone: 'emerald' },
  en_espera: { label: 'En espera', tone: 'amber' },
  completado: { label: 'Completado', tone: 'slate' },
};

type ModalKey = 'team' | 'newTask' | 'duplicate' | 'template' | 'edit' | 'share' | 'shareTeam' | null;

export function ProjectPage() {
  const { id } = useParams();
  const projectId = Number(id);
  const navigate = useNavigate();
  const chatEnabled = useBootstrap().modules.chat === true;
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const [modal, setModal] = useState<ModalKey>(null);
  const [detailTaskId, setDetailTaskId] = useState<number | null>(null);
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const rawTab = searchParams.get('tab') ?? 'resumen';
  const tab: TabKey = (TAB_KEYS as string[]).includes(rawTab) ? (rawTab as TabKey) : (LEGACY_TABS[rawTab]?.[0] ?? 'resumen');

  const goTo = useCallback((next: TabKey, params: Record<string, string> = {}) => {
    const query = new URLSearchParams();
    if (next !== 'resumen') query.set('tab', next);
    Object.entries(params).forEach(([key, value]) => { if (value) query.set(key, value); });
    setSearchParams(query);
  }, [setSearchParams]);

  // Enlaces directos a una tarea (p. ej. desde una mención): ?task=ID abre su detalle.
  const taskParam = searchParams.get('task');
  useEffect(() => {
    if (!taskParam) return;
    const taskId = Number(taskParam);
    if (taskId > 0) setDetailTaskId(taskId);
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next, { replace: true });
  }, [taskParam, searchParams, setSearchParams]);

  // Redirige pestañas antiguas a su nuevo lugar.
  useEffect(() => {
    const legacy = LEGACY_TABS[rawTab];
    if (legacy) goTo(legacy[0], legacy[1]);
  }, [rawTab, goTo]);

  const projectQuery = useQuery({ queryKey: ['project', id], queryFn: () => apiGet<ProjectDetail>('projects.php', { id }), enabled: Boolean(id) });
  // Misma clave que la pestaña Aprobaciones: el contador y la pestaña comparten caché.
  const approvalsQuery = useQuery({ queryKey: ['project-approvals', String(projectId)], queryFn: () => apiGet<ApprovalsData>('approvals.php', { project_id: projectId }), enabled: Boolean(id) });
  const tabsQuery = useQuery({ queryKey: ['project-tabs', id], queryFn: () => apiGet<ProjectTabsData>('project-tabs.php', { id }), enabled: Boolean(id) });
  const insightsQuery = useQuery({ queryKey: ['project-insights', id], queryFn: () => apiGet<ProjectInsightsData>('project-insights.php', { id }), enabled: Boolean(id) });

  const refresh = useMemo(() => {
    // Las vistas globales (dashboard, tareas) solo se marcan como desactualizadas: se recargan al visitarlas.
    const markGlobal = () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'], refetchType: 'none' });
      void queryClient.invalidateQueries({ queryKey: ['tasks'], refetchType: 'none' });
      // El sidebar marca los proyectos al 100%: se recarga para reflejar cambios de tareas.
      void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
    };
    const project = () => { void queryClient.invalidateQueries({ queryKey: ['project', id] }); markGlobal(); };
    const tabs = () => void queryClient.invalidateQueries({ queryKey: ['project-tabs', id] });
    const insights = () => void queryClient.invalidateQueries({ queryKey: ['project-insights', id] });
    return { project, tabs, insights, all: () => { project(); tabs(); insights(); void queryClient.invalidateQueries({ queryKey: ['projects'], refetchType: 'none' }); } };
  }, [queryClient, id]);

  // Cambio de estado optimista: la tarjeta se mueve al instante y se revierte si el servidor falla.
  const statusMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: number; status: string; previous?: string; silent?: boolean }) =>
      apiPost<{ success: boolean }>('tasks.php', { action: 'update_status', project_id: projectId, task_id: taskId, status }),
    onMutate: async ({ taskId, status }) => {
      await queryClient.cancelQueries({ queryKey: ['project', id] });
      const snapshot = queryClient.getQueryData<ProjectDetail>(['project', id]);
      if (snapshot) {
        const label = snapshot.statuses.find((item) => item.key === status)?.label ?? status;
        const doneKeys = snapshot.statuses.filter((item) => item.kind === 'done').map((item) => item.key);
        const tasks = snapshot.tasks.map((task) => (task.id === taskId ? { ...task, status, statusLabel: label } : task));
        const done = tasks.filter((task) => doneKeys.includes(task.status)).length;
        queryClient.setQueryData<ProjectDetail>(['project', id], {
          ...snapshot,
          tasks,
          stats: { ...snapshot.stats, done, progress: tasks.length > 0 ? Math.round((done / tasks.length) * 100) : 0 },
        });
      }
      return { snapshot };
    },
    onError: (error, _vars, context) => {
      if (context?.snapshot) queryClient.setQueryData(['project', id], context.snapshot);
      toast(error instanceof Error ? error.message : 'No se pudo cambiar el estado.', 'error');
    },
    onSuccess: (_result, vars) => {
      if (vars.silent || !vars.previous || vars.previous === vars.status) return;
      toast('Estado actualizado.', 'success', {
        action: { label: 'Deshacer', onClick: () => statusMutation.mutate({ taskId: vars.taskId, status: vars.previous!, silent: true }) },
      });
    },
    onSettled: () => { refresh.project(); refresh.insights(); },
  });

  const projectStatus = useMutation({
    mutationFn: (status: string) => {
      const p = projectQuery.data!.project;
      return apiPost<{ message: string }>('projects.php', { action: 'update', project_id: projectId, name: p.name, description: p.description ?? '', status, deadline: p.dueDate ?? '' });
    },
    onSuccess: () => { refresh.all(); toast('Estado del proyecto actualizado.'); },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo actualizar el proyecto.', 'error'),
  });

  const archive = useMutation({
    mutationFn: () => apiPost<{ success: boolean }>('projects.php', { action: 'archive', project_id: projectId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast('Proyecto archivado.', 'info', {
        action: {
          label: 'Deshacer',
          onClick: async () => {
            try {
              await apiPost('trash.php', { action: 'restore', project_id: projectId });
              void queryClient.invalidateQueries({ queryKey: ['trash'] });
              void queryClient.invalidateQueries({ queryKey: ['projects'] });
              toast('Proyecto restaurado.');
              navigate(`/projects/${projectId}`);
            } catch (restoreError) {
              toast(restoreError instanceof Error ? restoreError.message : 'No se pudo restaurar el proyecto.', 'error');
            }
          },
        },
      });
      navigate('/projects');
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo archivar.', 'error'),
  });

  const data = projectQuery.data;
  const tabs = tabsQuery.data;
  const insights = insightsQuery.data;

  const context = useMemo<ProjectContextValue | null>(() => {
    if (!data) return null;
    const clientView = data.isClient || preview;
    // Vista de cliente: las tareas internas no se muestran (al cliente real ya no le llegan)
    const viewData = preview ? { ...data, tasks: data.tasks.filter((task) => !task.clientHidden) } : data;
    const readOnly = preview;
    const allow = (value: boolean | undefined) => !readOnly && Boolean(value);
    const perms: ProjectPermissions = {
      manage: allow(data.project.canManage),
      editTasks: allow(data.project.canEditTasks),
      changeStatus: allow(data.canChangeStatus),
      deleteTasks: allow(data.canDeleteTasks),
      comment: allow(tabs?.permissions.canComment),
      moderate: allow(tabs?.permissions.canModerateComments),
      createTickets: allow(tabs?.permissions.canCreateTickets),
      changeTicketStatus: allow(tabs?.permissions.canChangeTicketStatus),
      deleteTickets: allow(tabs?.permissions.canDeleteTickets),
      uploadFiles: allow(tabs?.permissions.canUploadFiles),
      manageStructure: allow(tabs?.permissions.canManageStructure),
      manageChecklists: allow(tabs?.permissions.canManageChecklists),
      manageMilestones: allow(insights?.canManageMilestones),
    };
    return {
      projectId,
      data: viewData,
      tabs,
      insights,
      clientView,
      preview,
      perms,
      currentUserId: tabs?.currentUserId ?? null,
      doneKeys: data.statuses.filter((status) => status.kind === 'done').map((status) => status.key),
      openTask: setDetailTaskId,
      openNewTask: () => setModal('newTask'),
      setTaskStatus: (taskId, status) => {
        const previous = data.tasks.find((task) => task.id === taskId)?.status;
        if (previous === status) return;
        statusMutation.mutate({ taskId, status, previous });
      },
      goTo,
      refresh,
    };
  }, [data, tabs, insights, preview, projectId, goTo, refresh, statusMutation]);

  if (projectQuery.isLoading) return <div className="space-y-6"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>;
  if (projectQuery.error || !data || !context) return <ErrorState message={projectQuery.error instanceof Error ? projectQuery.error.message : 'No se pudo cargar el proyecto.'} />;

  const { project, members } = data;
  const finances = insights?.finances ?? null;
  const showFinances = Boolean(finances) && !context.clientView;
  const openTickets = (tabs?.tickets ?? []).filter((ticket) => ticket.status === 'abierto' || ticket.status === 'en_revision').length;
  const pendingApprovals = (approvalsQuery.data?.requests ?? []).filter((request) => request.status === 'pending').length;
  const visibleFiles = preview
    ? (tabs?.files ?? []).filter((file) => file.clientVisible).length + (tabs?.links ?? []).filter((link) => link.clientVisible).length
    : (tabs?.files.length ?? 0) + (tabs?.links.length ?? 0);

  const TABS: Array<{ key: TabKey; label: string; count?: number; alert?: boolean }> = [
    { key: 'resumen', label: 'Resumen' },
    { key: 'tareas', label: 'Tareas', count: context.data.tasks.length },
    { key: 'conversacion', label: 'Conversación', count: openTickets > 0 ? openTickets : undefined, alert: openTickets > 0 },
    { key: 'archivos', label: 'Archivos', count: visibleFiles },
    { key: 'aprobaciones', label: 'Aprobaciones', count: pendingApprovals > 0 ? pendingApprovals : undefined, alert: pendingApprovals > 0 },
    { key: 'actas', label: 'Actas' },
    // Docs internos: solo equipo (pueden mencionar elementos internos).
    ...(!context.clientView ? [{ key: 'docs' as TabKey, label: 'Docs' }] : []),
    ...(showFinances ? [{ key: 'finanzas' as TabKey, label: 'Finanzas', alert: (finances?.totals.pending ?? 0) > 0 }] : []),
  ];
  const activeTab = (tab === 'finanzas' && !showFinances) || (tab === 'docs' && context.clientView) ? 'resumen' : tab;
  const status = PROJECT_STATUS[project.status] ?? PROJECT_STATUS.activo;

  return (
    <ProjectContext.Provider value={context}>
      <div className="space-y-5">
        {preview && (
          <div className="flex flex-col gap-3 rounded-2xl bg-sky-50 p-4 text-sky-900 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-start gap-3 text-xs leading-relaxed"><Eye className="mt-0.5 h-4 w-4 shrink-0 opacity-80" /><span><span className="font-medium">Vista previa como cliente.</span> Así ve el proyecto un usuario con rol cliente: sin finanzas, checklists, actividad interna ni comentarios de las tareas. Todo está en solo lectura.</span></span>
            <CleanButton variant="secondary" size="sm" icon={<EyeOff className="h-3.5 w-3.5" />} onClick={() => setPreview(false)} className="self-start sm:self-auto">Salir de la vista previa</CleanButton>
          </div>
        )}

        <header className="space-y-5">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: project.color }} aria-hidden="true" />
                <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900">{project.name}</h1>
                {context.perms.manage ? (
                  <PillSelect tone={status.tone} aria-label="Estado del proyecto" value={project.status} disabled={projectStatus.isPending} onChange={(event) => projectStatus.mutate(event.target.value)}>
                    {Object.entries(PROJECT_STATUS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
                  </PillSelect>
                ) : <Pill tone={status.tone}>{status.label}</Pill>}
                {project.shared && <Pill tone="violet"><Users className="h-3 w-3" />{project.sharedBy ? `Compartido por ${project.sharedBy}` : 'Compartido'}</Pill>}
                {!project.shared && (project.sharedWithCount ?? 0) > 0 && (
                  <button type="button" disabled={!project.canManageShare || preview} onClick={() => setModal('share')} className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700 transition enabled:hover:bg-violet-100 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25" title="Agencias con acceso a este proyecto">
                    <Share2 className="h-3 w-3" />Compartido con {project.sharedWithCount}
                  </button>
                )}
              </div>
              <p className="mt-1 truncate text-sm text-slate-500">
                {[project.clientName && `Cliente: ${project.clientName}`, project.category].filter(Boolean).join(' · ') || project.agencyName}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 md:justify-end">
              <button type="button" onClick={() => setModal('team')} className="flex h-9 items-center rounded-full px-1.5 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25" title={project.canManageMembers && !preview ? 'Equipo del proyecto · añadir o quitar miembros' : 'Equipo del proyecto'}>
                <span className="flex -space-x-2">{members.slice(0, 4).map((member) => <Avatar key={member.id} name={member.name} url={member.avatarUrl} />)}</span>
                {members.length > 4 && <span className="ml-1 text-xs font-medium tabular-nums text-slate-500">+{members.length - 4}</span>}
                {members.length === 0 && <span className="flex items-center gap-1.5 px-1 text-xs font-medium text-slate-600"><Users className="h-4 w-4" />Equipo</span>}
                {project.canManageMembers && !preview && <span className="ml-1 flex h-7 w-7 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-500" aria-hidden="true"><UserPlus className="h-3.5 w-3.5" /></span>}
              </button>
              {chatEnabled && !data.isClient && !preview && (
                <CleanButton variant="secondary" icon={<MessagesSquare className="h-4 w-4" />} onClick={() => navigate(`/chat?project=${project.id}`)} title="Abrir el canal de chat del proyecto"><span className="hidden sm:inline">Chat</span></CleanButton>
              )}
              {project.canManageShare && !preview && (
                <CleanButton variant="secondary" icon={<Share2 className="h-4 w-4" />} onClick={() => setModal('share')} title="Compartir con agencias conectadas"><span className="hidden sm:inline">Compartir</span></CleanButton>
              )}
              {project.canManageShareMembers && !preview && (
                <CleanButton variant="secondary" icon={<UserCog className="h-4 w-4" />} onClick={() => setModal('shareTeam')} title="Elegir qué miembros de tu agencia participan"><span className="hidden sm:inline">Mi equipo</span></CleanButton>
              )}
              {context.perms.editTasks && (
                <CleanButton icon={<Plus className="h-4 w-4" />} onClick={() => setModal('newTask')} aria-haspopup="dialog">Nueva tarea</CleanButton>
              )}
              {(data.project.canManage || preview) && (
                <ProjectMenu
                  preview={preview}
                  canManage={data.project.canManage && !preview}
                  onPreview={() => { setPreview((value) => !value); setDetailTaskId(null); }}
                  onEdit={() => setModal('edit')}
                  onDuplicate={() => setModal('duplicate')}
                  onTemplate={() => setModal('template')}
                  onArchive={async () => { if (await confirm({ title: 'Archivar proyecto', description: 'Podrás restaurarlo desde la Papelera.', confirmLabel: 'Archivar' })) archive.mutate(); }}
                />
              )}
            </div>
          </div>

          <nav className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-slate-100 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Secciones del proyecto">
            {TABS.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => goTo(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 pb-3 pt-1 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 ${active ? 'border-brand-600 font-medium text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                >
                  {item.label}
                  {item.count !== undefined && item.count > 0 && <span className={`rounded-full px-1.5 py-px text-[11px] font-medium tabular-nums ${item.alert ? 'bg-amber-50 text-amber-700' : active ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500'}`}>{item.count}</span>}
                  {item.count === undefined && item.alert && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="Requiere atención" />}
                </button>
              );
            })}
          </nav>
        </header>

        {notice && <Callout tone="emerald">{notice}</Callout>}

        <Suspense fallback={<Skeleton className="h-64" />}>
          {activeTab === 'resumen' && <OverviewTab />}
          {activeTab === 'tareas' && <TasksTab />}
          {activeTab === 'conversacion' && <ConversationTab />}
          {activeTab === 'archivos' && <FilesTab />}
          {activeTab === 'aprobaciones' && <ApprovalsTab />}
          {activeTab === 'docs' && <DocsTab />}
          {activeTab === 'actas' && <MeetingsTab />}
          {activeTab === 'finanzas' && <FinanceTab />}
        </Suspense>

        {modal === 'team' && <TeamModal onClose={() => setModal(null)} />}
        {modal === 'share' && <ShareProjectModal onClose={() => setModal(null)} />}
        {modal === 'shareTeam' && <ShareTeamModal onClose={() => setModal(null)} />}
        {modal === 'newTask' && <NewTaskModal onClose={() => setModal(null)} />}
        {modal === 'duplicate' && <DuplicateModal onClose={() => setModal(null)} onDone={(newId) => { setModal(null); navigate(`/projects/${newId}`); }} />}
        {modal === 'template' && <TemplateModal onClose={() => setModal(null)} />}
        {modal === 'edit' && <EditProjectModal onClose={() => setModal(null)} onSaved={(message) => { setModal(null); setNotice(message); toast(message); }} />}

        {detailTaskId !== null && (preview ? (
          <ClientTaskPreview taskId={detailTaskId} onClose={() => setDetailTaskId(null)} />
        ) : (
          <TaskDetailModal
            taskId={detailTaskId}
            projectId={projectId}
            projectName={project.name}
            statuses={data.statuses}
            assignees={members.map((member) => ({ id: member.id, name: member.name }))}
            taskIds={data.tasks.map((task) => task.id)}
            onClose={() => setDetailTaskId(null)}
            onChanged={() => { refresh.project(); refresh.tabs(); refresh.insights(); }}
          />
        ))}
      </div>
    </ProjectContext.Provider>
  );
}

function ProjectMenu({ preview, canManage, onPreview, onEdit, onDuplicate, onTemplate, onArchive }: {
  preview: boolean;
  canManage: boolean;
  onPreview: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onTemplate: () => void;
  onArchive: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  const item = (label: string, Icon: typeof Eye, action: () => void, tone = 'text-slate-700 hover:bg-slate-50') => (
    <button type="button" role="menuitem" onClick={() => { setOpen(false); action(); }} className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm ${tone}`}><Icon className="h-4 w-4 opacity-70" />{label}</button>
  );

  return (
    <div ref={ref} className="relative">
      <IconButton label="Más acciones" onClick={() => setOpen((value) => !value)} aria-haspopup="menu" aria-expanded={open} className="h-9 w-9 border border-slate-200 bg-white shadow-2xs"><MoreHorizontal className="h-4 w-4" /></IconButton>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1.5 w-56 overflow-hidden rounded-2xl border border-slate-200/70 bg-white p-1.5 shadow-xl">
          {item(preview ? 'Salir de la vista de cliente' : 'Ver como cliente', preview ? EyeOff : Eye, onPreview)}
          {canManage && (
            <>
              <div className="-mx-1.5 my-1.5 border-t border-slate-100" />
              {item('Configuración', Settings2, onEdit)}
              {item('Duplicar proyecto', Copy, onDuplicate)}
              {item('Guardar como plantilla', LayoutTemplate, onTemplate)}
              <div className="-mx-1.5 my-1.5 border-t border-slate-100" />
              {item('Archivar proyecto', Archive, onArchive, 'text-slate-700 hover:bg-rose-50 hover:text-rose-600')}
            </>
          )}
        </div>
      )}
    </div>
  );
}
