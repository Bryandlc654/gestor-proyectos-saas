import { useMutation } from '@tanstack/react-query';
import { Plus, UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { LoadingButton, useConfirm, useToast } from '../../../components/feedback';
import { ErrorState, Select } from '../../../components/ui';
import { Pill, CleanInput as Input } from '../../../components/clean';
import { apiPost } from '../../../lib/api';
import { CleanButton, CleanInput, CleanModal } from '../../../components/clean';
import { AssigneePicker } from '../../tasks/AssigneePicker';
import { EMPTY_EXTRAS, extrasCount, saveTaskExtras, TaskExtras, type TaskExtrasValue } from '../../tasks/TaskExtras';
import { errorMessage, FieldLabel, ModalActions, ModalShell, Avatar, useProject } from './shared';

const PROJECT_ROLE_LABELS: Record<string, string> = { project_manager: 'Project Manager', colaborador: 'Colaborador', cliente: 'Cliente' };

export function TeamModal({ onClose }: { onClose: () => void }) {
  const { projectId, data, preview, currentUserId, refresh } = useProject();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const canManage = Boolean(data.project.canManageMembers) && !preview;
  const candidates = data.memberCandidates ?? [];
  const term = search.trim().toLowerCase();
  const filtered = candidates.filter((user) => !term || user.name.toLowerCase().includes(term) || user.email.toLowerCase().includes(term));

  const mutate = useMutation({
    mutationFn: (body: Record<string, string | number>) => apiPost<{ success: boolean; message?: string }>('projects.php', { project_id: projectId, ...body }),
    onSuccess: (result) => { refresh.project(); toast(result.message ?? 'Equipo actualizado.'); },
    onError: (error) => toast(errorMessage(error, 'No se pudo actualizar el equipo.'), 'error'),
  });

  return (
    <ModalShell title="Equipo del proyecto" subtitle={`${data.members.length} miembro${data.members.length === 1 ? '' : 's'} asignado${data.members.length === 1 ? '' : 's'}`} onClose={onClose} wide>
      {data.members.length === 0 ? <p className="p-8 text-center text-sm text-slate-400">Sin miembros asignados.</p> : data.members.map((member) => {
        const projectRole = member.projectRole ?? (member.role === 'cliente' ? 'cliente' : 'colaborador');
        return (
          <div key={member.id} className="group flex items-center gap-3 px-6 py-3">
            <Avatar name={member.name} url={member.avatarUrl} size="h-9 w-9 text-[11px]" />
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-slate-800">{member.name}{member.id === currentUserId && <span className="font-normal text-slate-400"> (tú)</span>}</p><p className="truncate text-xs text-slate-500">{member.email}</p></div>
            {canManage && member.role !== 'cliente' ? (
              <Select value={projectRole} disabled={mutate.isPending} onChange={(event) => mutate.mutate({ action: 'update_member', user_id: member.id, role: event.target.value })} className="w-[140px] px-2 text-xs h-9" aria-label={`Rol de ${member.name} en el proyecto`}>
                <option value="project_manager">Project Manager</option>
                <option value="colaborador">Colaborador</option>
              </Select>
            ) : (
              <Pill tone="slate">{PROJECT_ROLE_LABELS[projectRole] ?? projectRole}</Pill>
            )}
            {canManage && (
              <button type="button" disabled={mutate.isPending} onClick={async () => {
                if (await confirm({ title: 'Quitar del proyecto', description: `${member.name} dejará de ver este proyecto. Sus tareas y archivos se conservan.`, confirmLabel: 'Quitar', tone: 'danger' })) mutate.mutate({ action: 'remove_member', user_id: member.id });
              }} className="rounded-lg p-1.5 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50" title="Quitar del proyecto" aria-label={`Quitar a ${member.name}`}><UserMinus className="h-4 w-4" /></button>
            )}
          </div>
        );
      })}

      {canManage && (
        <div className="border-t border-slate-100 bg-slate-50/50 px-6 py-4">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-900"><UserPlus className="h-4 w-4 text-brand-600" />Añadir al equipo</p>
          {candidates.length === 0 ? (
            <p className="text-xs text-slate-500">Todos los usuarios de tu agencia ya están en el proyecto. Invita a más personas desde <a href="/app/users" className="font-semibold text-brand-700 hover:underline">Usuarios</a>.</p>
          ) : (
            <>
              {candidates.length > 5 && <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre o correo" className="mb-2" aria-label="Buscar usuarios" />}
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {filtered.length === 0 && <p className="py-2 text-center text-xs text-slate-500">Ningún usuario coincide.</p>}
                {filtered.map((user) => (
                  <div key={user.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-white">
                    <Avatar name={user.name} url={user.avatarUrl} size="h-8 w-8 text-[10px]" />
                    <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-slate-700">{user.name}</p><p className="truncate text-xs text-slate-500">{user.email}</p></div>
                    {user.role === 'cliente' && <Pill tone="slate">Cliente</Pill>}
                    <button type="button" disabled={mutate.isPending} onClick={() => mutate.mutate({ action: 'add_member', user_id: user.id })} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-7 px-2.5 text-xs"><Plus className="h-3 w-3" />Añadir</button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </ModalShell>
  );
}

export function NewTaskModal({ onClose, defaultStatus }: { onClose: () => void; defaultStatus?: string }) {
  const { projectId, data, refresh } = useProject();
  const toast = useToast();
  const confirm = useConfirm();
  const [extras, setExtras] = useState<TaskExtrasValue>(EMPTY_EXTRAS);
  const [dirty, setDirty] = useState(false);
  const createTask = useMutation({
    mutationFn: async (body: Record<string, string>) => {
      const result = await apiPost<{ success: boolean; id: number }>('tasks.php', { action: 'create', project_id: projectId, ...body });
      // La tarea ya existe: los extras que fallen se avisan, pero no deshacen la creación.
      const failed = extrasCount(extras) > 0 ? await saveTaskExtras(projectId, result.id, extras) : [];
      return { failed };
    },
    onSuccess: ({ failed }) => {
      refresh.project();
      refresh.insights();
      refresh.tabs();
      if (failed.length > 0) toast(`Tarea creada, pero no se pudo guardar: ${failed.join(' · ')}`, 'error');
      else toast(extrasCount(extras) > 0 ? 'Tarea creada con sus adjuntos.' : 'Tarea creada.');
      onClose();
    },
  });
  const close = async () => {
    if (createTask.isPending) return;
    if ((dirty || extrasCount(extras) > 0) && !(await confirm({ title: 'Descartar la tarea', description: 'Se perderán los datos introducidos.', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', tone: 'danger' }))) return;
    onClose();
  };
  const pending = extrasCount(extras);

  return (
    <CleanModal
      open
      onClose={() => void close()}
      icon={<Plus className="h-4 w-4" />}
      title="Nueva tarea"
      description={data.project.name}
      footer={(
        <>
          <CleanButton variant="ghost" onClick={() => void close()}>Cancelar</CleanButton>
          <CleanButton type="submit" form="new-task-form" disabled={createTask.isPending}>
            {createTask.isPending ? (pending > 0 ? 'Creando y subiendo…' : 'Creando…') : 'Crear tarea'}
          </CleanButton>
        </>
      )}
    >
      <form id="new-task-form" className="space-y-5" onChange={() => setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const body: Record<string, string> = {};
        new FormData(event.currentTarget).forEach((value, key) => { body[key] = String(value); });
        createTask.mutate(body);
      }}>
        <div className="space-y-4">
          <div><FieldLabel>Título *</FieldLabel><CleanInput name="title" required maxLength={200} placeholder="Ej: Diseñar la portada" data-autofocus /></div>
          <div><FieldLabel>Descripción</FieldLabel><textarea name="description" rows={3} placeholder="Detalles opcionales…" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15" /></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div><FieldLabel>Estado</FieldLabel><Select name="status" defaultValue={defaultStatus ?? data.statuses[0]?.key} className="h-9 w-full">{data.statuses.map((status) => <option key={status.key} value={status.key}>{status.label}</option>)}</Select></div>
            <div><FieldLabel>Prioridad</FieldLabel><Select name="priority" defaultValue="media" className="h-9 w-full"><option value="baja">Baja</option><option value="media">Media</option><option value="alta">Alta</option><option value="urgente">Urgente</option></Select></div>
            <div><FieldLabel>Vencimiento</FieldLabel><CleanInput name="due_date" type="date" /></div>
          </div>
          <div><FieldLabel>Responsables</FieldLabel><AssigneePicker people={data.members} onChange={() => setDirty(true)} /></div>
        </div>
        <div className="border-t border-slate-100 pt-5">
          <TaskExtras value={extras} onChange={(value) => { setExtras(value); setDirty(true); }} onError={(message) => toast(message, 'error')} />
        </div>
        {createTask.isError && <ErrorState message={errorMessage(createTask.error, 'No se pudo crear la tarea.')} />}
      </form>
    </CleanModal>
  );
}

export function DuplicateModal({ onClose, onDone }: { onClose: () => void; onDone: (projectId: number) => void }) {
  const { projectId, data } = useProject();
  const toast = useToast();
  const duplicate = useMutation({
    mutationFn: (name: string) => apiPost<{ projectId: number }>('projects.php', { action: 'duplicate', project_id: projectId, name }),
    onSuccess: (result) => { toast('Proyecto duplicado.'); onDone(result.projectId); },
  });
  return (
    <ModalShell title="Duplicar proyecto" subtitle="Crea una copia con tareas y checklists" onClose={onClose}>
      <form className="space-y-4 p-6" onSubmit={(event) => { event.preventDefault(); duplicate.mutate(String(new FormData(event.currentTarget).get('name') ?? '')); }}>
        <div><FieldLabel>Nombre de la copia</FieldLabel><Input name="name" placeholder={`${data.project.name} (copia)`}  /></div>
        {duplicate.isError && <ErrorState message={errorMessage(duplicate.error, 'No se pudo duplicar.')} />}
        <ModalActions onCancel={onClose}><LoadingButton type="submit" pending={duplicate.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Duplicar</LoadingButton></ModalActions>
      </form>
    </ModalShell>
  );
}

export function TemplateModal({ onClose }: { onClose: () => void }) {
  const { projectId, data } = useProject();
  const toast = useToast();
  const saveTemplate = useMutation({
    mutationFn: (templateName: string) => apiPost<{ message: string }>('projects.php', { action: 'save_template', project_id: projectId, template_name: templateName }),
    onSuccess: (result) => { toast(result.message); onClose(); },
  });
  return (
    <ModalShell title="Guardar como plantilla" subtitle="Reutiliza tareas y checklists" onClose={onClose}>
      <form className="space-y-4 p-6" onSubmit={(event) => { event.preventDefault(); saveTemplate.mutate(String(new FormData(event.currentTarget).get('template_name') ?? '')); }}>
        <div><FieldLabel>Nombre de la plantilla *</FieldLabel><Input name="template_name" required defaultValue={data.project.name}  /></div>
        {saveTemplate.isError && <ErrorState message={errorMessage(saveTemplate.error, 'No se pudo guardar la plantilla.')} />}
        <ModalActions onCancel={onClose}><LoadingButton type="submit" pending={saveTemplate.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Guardar plantilla</LoadingButton></ModalActions>
      </form>
    </ModalShell>
  );
}

export function EditProjectModal({ onClose, onSaved }: { onClose: () => void; onSaved: (message: string) => void }) {
  const { projectId, data, refresh } = useProject();
  const { project } = data;
  const updateProject = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ message: string }>('projects.php', { action: 'update', project_id: projectId, ...body }),
    onSuccess: (result) => { refresh.all(); onSaved(result.message); },
  });
  return (
    <ModalShell title="Configuración del proyecto" subtitle="Datos generales y presupuesto" onClose={onClose} wide>
      <form className="space-y-4 p-6" onSubmit={(event) => {
        event.preventDefault();
        const body: Record<string, string> = {};
        new FormData(event.currentTarget).forEach((value, key) => { body[key] = String(value); });
        updateProject.mutate(body);
      }}>
        <div><FieldLabel>Nombre *</FieldLabel><Input name="name" required defaultValue={project.name}  /></div>
        <div><FieldLabel>Cliente</FieldLabel><Input name="client_name" defaultValue={project.clientName ?? ''} maxLength={150}  /></div>
        <div><FieldLabel>Descripción</FieldLabel><textarea name="description" rows={3} defaultValue={project.description ?? ''} className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><FieldLabel>Estado</FieldLabel><Select name="status" defaultValue={project.status} className="w-full h-9"><option value="activo">Activo</option><option value="en_espera">En espera</option><option value="completado">Completado</option></Select></div>
          <div><FieldLabel>Categoría</FieldLabel><Input name="category" defaultValue={project.category ?? ''} maxLength={50}  /></div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div><FieldLabel>Inicio</FieldLabel><Input name="start_date" type="date" defaultValue={project.startDate ?? ''}  /></div>
          <div><FieldLabel>Entrega</FieldLabel><Input name="deadline" type="date" defaultValue={project.dueDate ?? ''}  /></div>
          <div><FieldLabel>Color</FieldLabel><input name="color" type="color" defaultValue={project.color} className="h-[42px] w-full rounded-xl border border-slate-200 bg-white px-1 py-1" /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><FieldLabel>Presupuesto</FieldLabel><Input name="budget" type="number" step="0.01" min="0" inputMode="decimal" defaultValue={project.budget ?? 0}  /></div>
          <div><FieldLabel>Moneda</FieldLabel><Select name="currency" defaultValue={project.currency} className="w-full font-mono h-9">{['USD', 'EUR', 'MXN', 'PEN', 'COP', 'CLP', 'ARS'].map((code) => <option key={code} value={code}>{code}</option>)}</Select></div>
        </div>
        {updateProject.isError && <ErrorState message={errorMessage(updateProject.error, 'No se pudo guardar.')} />}
        <ModalActions onCancel={onClose}><LoadingButton type="submit" pending={updateProject.isPending} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 h-8 px-3.5 text-xs">Guardar cambios</LoadingButton></ModalActions>
      </form>
    </ModalShell>
  );
}

/** Vista de tarea tal como la ve un cliente: solo descripción y estado, sin comentarios internos. */
export function ClientTaskPreview({ taskId, onClose }: { taskId: number; onClose: () => void }) {
  const { data } = useProject();
  const task = data.tasks.find((item) => item.id === taskId);
  if (!task) return null;
  return (
    <ModalShell title={task.title} subtitle="Vista previa como cliente" onClose={onClose}>
      <div className="space-y-4 p-6">
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">{task.statusLabel}</span>
          {task.dueDate && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">Entrega: {task.dueDate}</span>}
          {task.assignee && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">Responsable: {task.assignee}</span>}
        </div>
        <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600">{task.description || 'Sin descripción.'}</p>
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">El cliente no ve comentarios internos, checklists, adjuntos de otros ni enlaces de la tarea.</p>
      </div>
    </ModalShell>
  );
}
