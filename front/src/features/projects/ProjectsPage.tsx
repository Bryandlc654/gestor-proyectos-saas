import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, FolderKanban, Plus, RotateCcw, Share2, Users, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { useConfirm, useToast } from '../../components/feedback';
import { CheckRow, CleanButton, CleanCard, CleanInput, CleanModal, FieldLabel, Pill, PillSelect, SearchField, Segmented, UnderlineTabs, type PillTone, type TabItem } from '../../components/clean';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { apiGet, apiPost } from '../../lib/api';
import { formatDate, formatMoney } from '../../lib/format';
import type { ProjectListItem } from '../../types';
import { useBootstrap } from '../auth/BootstrapProvider';

const STATUS_LABELS: Record<string, string> = {
  activo: 'Activo',
  en_espera: 'En espera',
  completado: 'Completado',
};
const STATUS_TONES: Record<string, PillTone> = { activo: 'emerald', en_espera: 'amber', completado: 'slate' };
type TabKey = 'todos' | 'activo' | 'en_espera' | 'completado' | 'vencidos';

const CURRENCIES = ['USD', 'EUR', 'MXN', 'PEN', 'COP', 'CLP', 'ARS'];
const MEMBER_ROLES = [
  { value: 'project_manager', label: 'Project manager' },
  { value: 'colaborador', label: 'Colaborador' },
  { value: 'cliente', label: 'Cliente' },
];

interface TeamMember {
  id: number;
  name: string;
  email: string;
  role: string;
}

interface ProjectsResponse {
  projects: ProjectListItem[];
  team: TeamMember[];
  categories: string[];
  clients: string[];
}

type ViewKey = 'grid' | 'table';
type SortKey = 'recent' | 'name' | 'due' | 'progress' | 'budget';

function todayIso(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function daysUntil(value: string): number {
  return Math.ceil((new Date(`${value}T23:59:59`).getTime() - Date.now()) / 86400000);
}

export function ProjectsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const bootstrap = useBootstrap();
  const canCreate = bootstrap.user.role === 'admin' || bootstrap.user.role === 'project_manager';
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [status, setStatus] = useState(() => searchParams.get('status') ?? 'todos');
  const [newStatus, setNewStatus] = useState('activo');
  const [view, setView] = useState<ViewKey>(() => (searchParams.get('view') === 'table' ? 'table' : 'grid'));
  const [sort, setSort] = useState<SortKey>(() => {
    const value = searchParams.get('sort');
    return value === 'name' || value === 'due' || value === 'progress' || value === 'budget' ? value : 'recent';
  });
  const [sharedOnly, setSharedOnly] = useState(() => searchParams.get('shared') === '1');
  const [overdueOnly, setOverdueOnly] = useState(() => searchParams.get('overdue') === '1');
  const [createOpen, setCreateOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [team, setTeam] = useState<Record<number, string>>({});
  const [formError, setFormError] = useState('');
  useUnsavedChanges(createOpen && dirty, 'Tienes datos sin guardar del nuevo proyecto.');

  const { data, isLoading, error } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiGet<ProjectsResponse>('projects.php'),
  });

  useEffect(() => {
    const next = new URLSearchParams();
    if (search !== '') next.set('q', search);
    if (status !== 'todos') next.set('status', status);
    if (view === 'table') next.set('view', 'table');
    if (sort !== 'recent') next.set('sort', sort);
    if (sharedOnly) next.set('shared', '1');
    if (overdueOnly) next.set('overdue', '1');
    setSearchParams(next, { replace: true });
  }, [overdueOnly, search, setSearchParams, sharedOnly, sort, status, view]);

  useEffect(() => {
    if (canCreate && searchParams.get('new') === '1') setCreateOpen(true);
  }, [searchParams, canCreate]);

  const closeCreate = async () => {
    if (dirty) {
      const discard = await confirm({ title: 'Descartar proyecto', description: 'Se perderán los datos que has escrito.', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', tone: 'danger' });
      if (!discard) return;
    }
    setCreateOpen(false);
    setDirty(false);
    setTeam({});
    setFormError('');
    if (searchParams.get('new') !== null) {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  };

  const openCreate = () => {
    setNewStatus('activo');
    setDirty(false);
    setTeam({});
    setFormError('');
    setCreateOpen(true);
  };

  const createProject = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ success: boolean; projectId: number }>('projects.php', { action: 'create', ...body }),
    onSuccess: (result) => {
      setDirty(false);
      setCreateOpen(false);
      setTeam({});
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast('Proyecto creado correctamente.');
      navigate(`/projects/${result.projectId}`);
    },
    onError: (mutationError) => setFormError(mutationError instanceof Error ? mutationError.message : 'No se pudo crear el proyecto.'),
  });

  const allProjects = data?.projects ?? [];
  const today = todayIso();
  const stats = useMemo(() => {
    const active = allProjects.filter((project) => project.status === 'activo').length;
    const waiting = allProjects.filter((project) => project.status === 'en_espera').length;
    const done = allProjects.filter((project) => project.status === 'completado').length;
    const overdue = allProjects.filter((project) => project.status !== 'completado' && project.dueDate && project.dueDate < today).length;
    const budgets: Record<string, number> = {};
    allProjects.forEach((project) => {
      if (project.budget !== null && project.budget > 0) budgets[project.currency] = (budgets[project.currency] ?? 0) + project.budget;
    });
    return { active, waiting, done, overdue, budgets };
  }, [allProjects, today]);

  const projects = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = allProjects.filter((project) => {
      const matchesSearch = term === ''
        || project.name.toLowerCase().includes(term)
        || (project.clientName ?? '').toLowerCase().includes(term)
        || (project.category ?? '').toLowerCase().includes(term);
      const matchesStatus = status === 'todos' || project.status === status;
      const matchesShared = !sharedOnly || project.shared;
      const matchesOverdue = !overdueOnly || (project.status !== 'completado' && project.dueDate !== null && project.dueDate !== undefined && project.dueDate < today);
      return matchesSearch && matchesStatus && matchesShared && matchesOverdue;
    });
    return filtered.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'due') {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate);
      }
      if (sort === 'progress') return b.progress - a.progress;
      if (sort === 'budget') return (b.budget ?? 0) - (a.budget ?? 0);
      return 0;
    });
  }, [allProjects, overdueOnly, search, sharedOnly, sort, status, today]);

  const filtersActive = search !== '' || status !== 'todos' || sharedOnly || overdueOnly;
  const resetFilters = () => {
    setSearch('');
    setStatus('todos');
    setSharedOnly(false);
    setOverdueOnly(false);
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-[28rem] rounded-2xl" />
      </div>
    );
  }

  if (error) return <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar los proyectos.'} />;

  const budgetText = Object.entries(stats.budgets)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([currency, amount]) => formatMoney(amount, currency))
    .join(' · ');

  const projectMeta = (project: ProjectListItem) => {
    const isOverdue = project.status !== 'completado' && project.dueDate !== null && project.dueDate !== undefined && project.dueDate < today;
    return { isOverdue, dueIn: project.dueDate ? daysUntil(project.dueDate) : null };
  };

  const tab: TabKey = overdueOnly ? 'vencidos' : (status as TabKey);
  const tabs: Array<TabItem<TabKey>> = [
    { key: 'todos', label: 'Todos', count: allProjects.length },
    { key: 'activo', label: 'Activos', count: stats.active },
    { key: 'en_espera', label: 'En espera', count: stats.waiting },
    { key: 'completado', label: 'Completados', count: stats.done },
    { key: 'vencidos', label: 'Vencidos', count: stats.overdue },
  ];
  const changeTab = (key: TabKey) => {
    if (key === 'vencidos') {
      setOverdueOnly(true);
      setStatus('todos');
    } else {
      setOverdueOnly(false);
      setStatus(key);
    }
  };
  const statusPill = (project: ProjectListItem) => <Pill tone={STATUS_TONES[project.status] ?? 'slate'}>{STATUS_LABELS[project.status] ?? project.status}</Pill>;
  const bar = (project: ProjectListItem, width = 'w-full') => (
    <span className={`flex items-center gap-2 ${width}`}>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, project.progress))}%`, backgroundColor: project.color }} /></span>
      <span className="text-xs font-medium tabular-nums text-slate-600">{project.progress}%</span>
    </span>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Proyectos</h1>
          <p className="mt-1 text-sm text-slate-500">{allProjects.length} {allProjects.length === 1 ? 'proyecto visible' : 'proyectos visibles'}{budgetText ? ` · Presupuesto ${budgetText}` : ''}</p>
        </div>
        {canCreate && <CleanButton icon={<Plus className="h-4 w-4" />} onClick={openCreate} aria-haspopup="dialog">Nuevo proyecto</CleanButton>}
      </div>

      <CleanCard>
        <div className="px-5 pt-4">
          <UnderlineTabs items={tabs} value={tab} onChange={changeTab} />
        </div>
        <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center">
          <SearchField value={search} onChange={setSearch} placeholder="Buscar proyecto, cliente o categoría" className="flex-1" />
          <div className="flex flex-wrap items-center gap-2">
            <Select value={sort} onChange={(event) => setSort(event.target.value as SortKey)} aria-label="Ordenar proyectos" className="h-9 rounded-full">
              <option value="recent">Más recientes</option>
              <option value="name">Nombre A–Z</option>
              <option value="due">Entrega próxima</option>
              <option value="progress">Mayor progreso</option>
              <option value="budget">Mayor presupuesto</option>
            </Select>
            <button
              type="button"
              aria-pressed={sharedOnly}
              onClick={() => setSharedOnly(!sharedOnly)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 ${sharedOnly ? 'border-brand-200 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`}
            >
              <Share2 className="h-3.5 w-3.5" />Compartidos
            </button>
            <Segmented
              label="Vista"
              value={view}
              onChange={setView}
              options={[{ key: 'grid', label: 'Tarjetas' }, { key: 'table', label: 'Tabla' }]}
            />
            {filtersActive && <CleanButton variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={resetFilters}>Limpiar</CleanButton>}
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="border-t border-slate-100 px-5 py-16 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><FolderKanban className="h-5 w-5" /></span>
            <p className="mt-3 text-sm font-medium text-slate-900">{filtersActive ? 'Ningún proyecto coincide' : 'Aún no hay proyectos'}</p>
            <p className="mt-1 text-xs text-slate-500">{filtersActive ? 'Prueba con otra pestaña o término.' : 'Crea tu primer proyecto para organizar tareas, equipo y finanzas.'}</p>
            {filtersActive
              ? <CleanButton variant="secondary" size="sm" className="mt-4" onClick={resetFilters}>Ver todos</CleanButton>
              : canCreate && <CleanButton size="sm" className="mt-4" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreate}>Nuevo proyecto</CleanButton>}
          </div>
        ) : view === 'grid' ? (
          <div className="grid gap-3 border-t border-slate-100 p-5 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((project) => {
              const { isOverdue, dueIn } = projectMeta(project);
              return (
                <Link key={project.id} to={`/projects/${project.id}`} className="group flex flex-col rounded-2xl border border-slate-200/70 bg-white p-4 transition hover:border-slate-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: project.color }} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-sm font-medium text-slate-900 group-hover:text-brand-700">{project.name}</h2>
                      <p className="mt-0.5 truncate text-xs text-slate-500">{project.clientName || 'Sin cliente'} · {project.category || 'General'}</p>
                    </div>
                    {statusPill(project)}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="tabular-nums">{project.tasks} {project.tasks === 1 ? 'tarea' : 'tareas'}</span>
                    <span className="inline-flex items-center gap-1 tabular-nums"><Users className="h-3.5 w-3.5" />{project.members}</span>
                    {project.dueDate && <span className={`inline-flex items-center gap-1 tabular-nums ${isOverdue ? 'font-medium text-rose-600' : ''}`}><CalendarDays className="h-3.5 w-3.5" />{formatDate(project.dueDate)}</span>}
                    {project.shared && <span className="inline-flex items-center gap-1"><Share2 className="h-3.5 w-3.5" />{project.agencyName}</span>}
                  </div>
                  {(isOverdue || project.overdueTasks > 0) && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {isOverdue && <Pill tone="rose"><AlertTriangle className="h-3 w-3" />{dueIn !== null && dueIn < 0 ? `${Math.abs(dueIn)} d tarde` : 'Vence hoy'}</Pill>}
                      {project.overdueTasks > 0 && <Pill tone="rose">{project.overdueTasks} {project.overdueTasks === 1 ? 'tarea vencida' : 'tareas vencidas'}</Pill>}
                    </div>
                  )}
                  <div className="mt-auto space-y-2 pt-4">
                    {project.budget !== null && project.budget > 0 && <div className="flex items-center justify-between text-xs"><span className="inline-flex items-center gap-1 text-slate-500"><Wallet className="h-3.5 w-3.5" />Presupuesto</span><span className="font-medium tabular-nums text-slate-900">{formatMoney(project.budget, project.currency)}</span></div>}
                    {bar(project)}
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-100 text-xs font-medium text-slate-500">
                    <th scope="col" className="px-5 py-2.5 font-medium">Proyecto</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Cliente</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Progreso</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Tareas</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Equipo</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Entrega</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">Presupuesto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {projects.map((project) => {
                    const { isOverdue } = projectMeta(project);
                    return (
                      <tr key={project.id} className="transition hover:bg-slate-50/60">
                        <td className="min-w-[240px] px-5 py-3.5">
                          <Link to={`/projects/${project.id}`} className="flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: project.color }} aria-hidden="true" />
                            <span className="min-w-0">
                              <span className="block max-w-[260px] truncate font-medium text-slate-900 hover:text-brand-700">{project.name}</span>
                              <span className="block truncate text-xs text-slate-500">{project.category || 'General'}{project.shared ? ` · ${project.agencyName}` : ''}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="max-w-[180px] truncate px-4 py-3.5 text-slate-600">{project.clientName || <span className="text-slate-300">—</span>}</td>
                        <td className="whitespace-nowrap px-4 py-3.5">{statusPill(project)}</td>
                        <td className="whitespace-nowrap px-4 py-3.5">{bar(project, 'w-32')}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums text-slate-600">{project.tasks}{project.overdueTasks > 0 && <span className="block text-xs font-medium text-rose-600">{project.overdueTasks} vencidas</span>}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums text-slate-600">{project.members}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs tabular-nums">{project.dueDate ? <span className={isOverdue ? 'font-medium text-rose-600' : 'text-slate-500'}>{formatDate(project.dueDate)}</span> : <span className="text-slate-300">—</span>}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right font-medium tabular-nums text-slate-900">{project.budget !== null && project.budget > 0 ? formatMoney(project.budget, project.currency) : <span className="font-normal text-slate-300">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-slate-100 border-t border-slate-100 md:hidden">
              {projects.map((project) => {
                const { isOverdue } = projectMeta(project);
                return (
                  <li key={project.id}>
                    <Link to={`/projects/${project.id}`} className="block space-y-2.5 px-5 py-4 transition hover:bg-slate-50/60">
                      <div className="flex items-start gap-3">
                        <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: project.color }} aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-900">{project.name}</p>
                          <p className="truncate text-xs text-slate-500">{project.clientName || 'Sin cliente'}{project.shared ? ` · ${project.agencyName}` : ''}</p>
                        </div>
                        {statusPill(project)}
                      </div>
                      <div className="pl-5">{bar(project)}</div>
                      <div className="flex items-center justify-between pl-5 text-xs text-slate-500">
                        <span className="tabular-nums">{project.dueDate ? `Entrega ${formatDate(project.dueDate)}` : 'Sin fecha de entrega'} · {project.tasks} tareas</span>
                        {isOverdue && <span className="font-medium text-rose-600">Vencido</span>}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </CleanCard>

      {createOpen && canCreate && (
        <CleanModal
          open
          onClose={() => void closeCreate()}
          icon={<FolderKanban className="h-4 w-4" />}
          title="Nuevo proyecto"
          description="Datos generales, fechas, presupuesto y equipo"
          footer={(
            <>
              <CleanButton variant="ghost" onClick={() => void closeCreate()}>Cancelar</CleanButton>
              <CleanButton type="submit" form="new-project-form" disabled={createProject.isPending}>{createProject.isPending ? 'Creando…' : 'Crear proyecto'}</CleanButton>
            </>
          )}
        >
          <form
            id="new-project-form"
            className="space-y-6"
            onChange={() => setDirty(true)}
            onSubmit={(event) => {
              event.preventDefault();
              setFormError('');
              const form = new FormData(event.currentTarget);
              const body: Record<string, string> = {
                name: String(form.get('name') ?? '').trim(),
                client_name: String(form.get('client_name') ?? '').trim(),
                description: String(form.get('description') ?? '').trim(),
                category: String(form.get('category') ?? '').trim(),
                status: newStatus,
                color: String(form.get('color') ?? '#0E66FF'),
                start_date: String(form.get('start_date') ?? ''),
                deadline: String(form.get('deadline') ?? ''),
                budget: String(form.get('budget') ?? '0'),
                currency: String(form.get('currency') ?? 'USD'),
                team: JSON.stringify(Object.entries(team).map(([memberId, role]) => ({ id: Number(memberId), role }))),
              };
              if (body.name === '') {
                setFormError('El nombre del proyecto es obligatorio.');
                return;
              }
              if (body.start_date !== '' && body.deadline !== '' && body.start_date > body.deadline) {
                setFormError('La fecha de inicio no puede ser posterior a la fecha de entrega.');
                return;
              }
              if (Number(body.budget) < 0) {
                setFormError('El presupuesto no puede ser negativo.');
                return;
              }
              createProject.mutate(body);
            }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="new-project-name">Nombre del proyecto *</FieldLabel>
                <CleanInput id="new-project-name" name="name" required maxLength={150} placeholder="Ej: Rediseño web corporativo" data-autofocus />
              </div>
              <div>
                <FieldLabel htmlFor="new-project-client">Cliente</FieldLabel>
                <CleanInput id="new-project-client" name="client_name" list="project-clients" maxLength={150} placeholder="Elige o escribe uno nuevo" />
                <datalist id="project-clients">{(data?.clients ?? []).map((client) => <option key={client} value={client} />)}</datalist>
              </div>
              <div>
                <FieldLabel htmlFor="new-project-category">Categoría</FieldLabel>
                <CleanInput id="new-project-category" name="category" list="project-categories" placeholder="Ej: Desarrollo web" />
                <datalist id="project-categories">{(data?.categories ?? []).map((category) => <option key={category} value={category} />)}</datalist>
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="new-project-description">Descripción</FieldLabel>
                <textarea id="new-project-description" name="description" rows={3} maxLength={5000} placeholder="Objetivo, alcance o notas iniciales…" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel>Estado</FieldLabel>
                <Segmented
                  label="Estado del proyecto"
                  value={newStatus}
                  onChange={(value) => { setNewStatus(value); setDirty(true); }}
                  options={[{ key: 'activo', label: 'Activo' }, { key: 'en_espera', label: 'En espera' }, { key: 'completado', label: 'Completado' }]}
                  className="w-full sm:w-auto"
                />
              </div>
              <div>
                <FieldLabel htmlFor="new-project-start">Fecha de inicio</FieldLabel>
                <CleanInput id="new-project-start" name="start_date" type="date" defaultValue={todayIso()} />
              </div>
              <div>
                <FieldLabel htmlFor="new-project-deadline">Fecha de entrega</FieldLabel>
                <CleanInput id="new-project-deadline" name="deadline" type="date" />
              </div>
              <div>
                <FieldLabel htmlFor="new-project-budget">Presupuesto</FieldLabel>
                <div className="flex gap-2">
                  <CleanInput id="new-project-budget" name="budget" type="number" min="0" step="0.01" inputMode="decimal" defaultValue="0" className="tabular-nums" />
                  <Select name="currency" defaultValue="USD" aria-label="Moneda" className="h-9 w-24 rounded-xl font-mono text-sm">
                    {CURRENCIES.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
                  </Select>
                </div>
              </div>
              <div>
                <FieldLabel htmlFor="new-project-color">Color</FieldLabel>
                <input id="new-project-color" name="color" type="color" defaultValue="#0E66FF" className="h-9 w-full cursor-pointer rounded-xl border border-slate-200 bg-white p-1" />
              </div>
            </div>

            <div>
              <FieldLabel hint="Tú quedarás como project manager">Equipo del proyecto</FieldLabel>
              <div className="max-h-60 space-y-0.5 overflow-y-auto rounded-2xl border border-slate-200/70 p-1.5">
                {(data?.team ?? []).length === 0 && <p className="px-3 py-4 text-center text-xs text-slate-500">No hay usuarios disponibles.</p>}
                {(data?.team ?? []).map((member) => {
                  const selected = team[member.id] !== undefined;
                  const role = team[member.id] ?? 'colaborador';
                  return (
                    <div key={member.id} className="flex items-center gap-2 pr-2">
                      <div className="min-w-0 flex-1">
                        <CheckRow
                          checked={selected}
                          onChange={() => {
                            setDirty(true);
                            setTeam((current) => {
                              const next = { ...current };
                              if (next[member.id] !== undefined) delete next[member.id];
                              else next[member.id] = member.role === 'cliente' ? 'cliente' : 'colaborador';
                              return next;
                            });
                          }}
                          title={member.name}
                          detail={member.email}
                        />
                      </div>
                      {selected && (
                        <PillSelect
                          tone={role === 'project_manager' ? 'brand' : role === 'cliente' ? 'amber' : 'emerald'}
                          value={role}
                          aria-label={`Rol de ${member.name}`}
                          onChange={(event) => { setDirty(true); setTeam((current) => ({ ...current, [member.id]: event.target.value })); }}
                        >
                          {MEMBER_ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </PillSelect>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">{Object.keys(team).length === 0 ? 'Nadie seleccionado todavía.' : `${Object.keys(team).length} ${Object.keys(team).length === 1 ? 'persona seleccionada' : 'personas seleccionadas'}`}</p>
            </div>

            {(formError || createProject.isError) && <ErrorState message={formError || (createProject.error instanceof Error ? createProject.error.message : 'No se pudo crear el proyecto.')} />}
          </form>
        </CleanModal>
      )}
    </div>
  );
}
