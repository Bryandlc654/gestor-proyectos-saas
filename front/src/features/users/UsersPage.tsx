import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Copy, Crown, Eye, EyeOff, FolderCheck, Mail, MailCheck, Send, ShieldCheck, Trash2, UserCog, UserPlus, Users, Wand2, Wrench, X } from 'lucide-react';
import { useState } from 'react';
import { ErrorState, Skeleton } from '../../components/ui';
import { Avatar, CheckList, CleanButton, CleanCard, CleanInput, FieldLabel, IconButton, Pill, PillSelect, SearchField, Switch, UnderlineTabs, type PillTone, type TabItem } from '../../components/clean';
import { Modal, useConfirm, useDialog, useToast } from '../../components/feedback';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { apiGet, apiPost } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { InvitationResult, UsersData } from '../../types';

type RoleKey = 'admin' | 'project_manager' | 'colaborador' | 'cliente';
type RoleFilter = 'todos' | RoleKey;

const ROLE_CHOICES: Array<{ key: RoleKey; title: string; description: string; icon: React.ReactNode }> = [
  { key: 'cliente', title: 'Cliente', description: 'Solo ve sus proyectos y tickets', icon: <Users className="h-4 w-4" /> },
  { key: 'colaborador', title: 'Colaborador', description: 'Ejecuta las tareas que se le asignan', icon: <Wrench className="h-4 w-4" /> },
  { key: 'project_manager', title: 'Project manager', description: 'Gestiona proyectos y equipo', icon: <UserCog className="h-4 w-4" /> },
  { key: 'admin', title: 'Administrador', description: 'Control total de la agencia', icon: <Crown className="h-4 w-4" /> },
];

const ROLE_TONES: Record<string, PillTone> = { admin: 'violet', project_manager: 'brand', colaborador: 'emerald', cliente: 'amber' };
const roleTone = (role: string): PillTone => ROLE_TONES[role] ?? 'slate';

export function UsersPage() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<RoleFilter>('todos');
  const [page, setPage] = useState(1);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const [newUserOpen, setNewUserOpen] = useState(false);
  const [newUserDirty, setNewUserDirty] = useState(false);
  useUnsavedChanges(newUserOpen && newUserDirty, 'Tienes datos sin guardar del nuevo usuario.');
  const closeNewUser = async () => {
    if (newUserDirty && !(await confirm({ title: 'Descartar usuario', description: 'Se perderán los datos introducidos.', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', tone: 'danger' }))) return;
    setNewUserDirty(false);
    setNewUserOpen(false);
  };
  const [newUserRole, setNewUserRole] = useState<RoleKey>('cliente');
  // Contraseña: la crea la persona con un enlace por correo, o la escribe/genera la administración
  const [personCreatesPassword, setPersonCreatesPassword] = useState(true);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [sendWelcome, setSendWelcome] = useState(true);
  const resetNewUserForm = () => {
    setNewUserRole('cliente');
    setNewUserProjects([]);
    setPersonCreatesPassword(true);
    setNewPassword('');
    setShowPassword(false);
    setPasswordCopied(false);
    setSendWelcome(true);
  };
  const [inviteEmailSent, setInviteEmailSent] = useState<boolean | null>(null);
  // El enlace solo se muestra una vez: avisar si se cierra sin copiarlo.
  const closeInvite = async () => {
    if (inviteLink && !linkCopied && !(await confirm({ title: 'Cerrar sin copiar el enlace', description: 'Por seguridad no se volverá a mostrar. Si lo pierdes, tendrás que revocar la invitación y crear otra.', confirmLabel: 'Cerrar', cancelLabel: 'Volver', tone: 'danger' }))) return;
    setInviteLink('');
    setInviteOpen(false);
  };
  const [inviteRole, setInviteRole] = useState<RoleKey>('cliente');
  const [newUserProjects, setNewUserProjects] = useState<number[]>([]);

  const [assignUser, setAssignUser] = useState<UsersData['users'][number] | null>(null);
  const [assignIds, setAssignIds] = useState<number[]>([]);
  const assignRef = useDialog(assignUser !== null, () => setAssignUser(null));

  const { data, isLoading, error } = useQuery({
    queryKey: ['users', search, role, page],
    queryFn: () => apiGet<UsersData>('users.php', { search, role, page }),
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['users'] });

  const createUser = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ success: boolean; emailRequested: boolean; emailSent: boolean }>('users.php', { action: 'create_user', ...body }),
    onSuccess: (result, body) => {
      setNewUserDirty(false);
      setNewUserOpen(false);
      resetNewUserForm();
      refresh();
      if (!result.emailRequested) toast('Usuario creado. Recuerda darle su contraseña.');
      else if (result.emailSent) toast(body.password_mode === 'invite' ? `Usuario creado. Le enviamos a ${body.email} un enlace para crear su contraseña.` : `Usuario creado. Le enviamos un correo de bienvenida a ${body.email}.`);
      else toast('Usuario creado, pero no se pudo enviar el correo. Usa «Enviar acceso por correo» en su fila para reintentarlo.', 'error');
    },
  });

  const sendAccess = useMutation({
    mutationFn: (userId: number) => apiPost<{ success: boolean }>('users.php', { action: 'send_access', target_user_id: userId }),
    onSuccess: () => toast('Correo enviado: tiene 7 días para crear su contraseña.'),
    onError: (error) => toast(error instanceof Error ? error.message : 'No se pudo enviar el correo.', 'error'),
  });

  const updateRole = useMutation({
    mutationFn: ({ userId, newRole }: { userId: number; newRole: string }) => apiPost<{ success: boolean }>('users.php', { action: 'update_role', target_user_id: userId, new_role: newRole }),
    onSuccess: () => { refresh(); toast('Rol actualizado.'); },
  });

  const deleteUser = useMutation({
    mutationFn: (userId: number) => apiPost<{ success: boolean }>('users.php', { action: 'delete_user', target_user_id: userId }),
    onSuccess: () => { refresh(); toast('Usuario eliminado.'); },
  });

  const assignProjects = useMutation({
    mutationFn: ({ userId, projectIds }: { userId: number; projectIds: number[] }) => apiPost<{ success: boolean }>('users.php', { action: 'assign_projects', target_user_id: userId, project_ids: JSON.stringify(projectIds) }),
    onSuccess: () => { setAssignUser(null); refresh(); toast('Proyectos vinculados.'); },
  });

  const createInvitation = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<InvitationResult>('users.php', { action: 'create_invitation', ...body }),
    onSuccess: (result) => {
      setInviteLink(`${window.location.origin}${result.invitePath}`);
      setInviteEmailSent(result.emailSent ?? null);
      setCopied(false);
      setLinkCopied(false);
      refresh();
      toast('Invitación creada.');
    },
  });

  const revokeInvitation = useMutation({
    mutationFn: (invitationId: number) => apiPost<{ success: boolean }>('users.php', { action: 'revoke_invitation', invitation_id: invitationId }),
    onSuccess: () => { refresh(); toast('Invitación revocada.'); },
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-[480px] rounded-2xl" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar los usuarios.'} />;

  const pagination = data.pagination;
  const toggleProject = (list: number[], projectId: number): number[] => list.includes(projectId) ? list.filter((id) => id !== projectId) : [...list, projectId];
  const changeRoleFilter = (value: RoleFilter) => { setRole(value); setPage(1); };
  const changeSearch = (value: string) => { setSearch(value); setPage(1); };
  const tabs: Array<TabItem<RoleFilter>> = [
    { key: 'todos', label: 'Todos', count: data.stats.total },
    { key: 'admin', label: 'Administradores', count: data.stats.admins },
    { key: 'project_manager', label: 'Project managers', count: data.stats.managers },
    { key: 'colaborador', label: 'Colaboradores', count: data.stats.collaborators },
    { key: 'cliente', label: 'Clientes', count: data.stats.clients },
  ];
  const askDelete = async (user: UserRow) => {
    if (await confirm({ title: `Eliminar a ${user.name}`, description: 'Perderá el acceso de inmediato. Esta acción no se puede deshacer.', confirmLabel: 'Eliminar', tone: 'danger' })) deleteUser.mutate(user.id);
  };
  const openAssign = (user: UserRow) => { setAssignUser(user); setAssignIds(user.projectIds); };
  const mutationError = updateRole.error ?? deleteUser.error ?? revokeInvitation.error;

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Usuarios y roles</h1>
          <p className="mt-1 text-sm text-slate-500">Quién entra a tu agencia y qué puede ver cada persona.</p>
        </div>
        <div className="flex items-center gap-2">
          <CleanButton variant="secondary" icon={<Send className="h-4 w-4" />} onClick={() => { setInviteLink(''); setCopied(false); setInviteRole('cliente'); createInvitation.reset(); setInviteOpen(true); }} aria-haspopup="dialog">
            Invitar
            {data.invitations.length > 0 && <span className="rounded-full bg-slate-100 px-1.5 text-[11px] tabular-nums text-slate-600">{data.invitations.length}</span>}
          </CleanButton>
          <CleanButton icon={<UserPlus className="h-4 w-4" />} onClick={() => { setNewUserDirty(false); resetNewUserForm(); createUser.reset(); setNewUserOpen(true); }} aria-haspopup="dialog">Nuevo usuario</CleanButton>
        </div>
      </div>

      {/* Invitar por enlace */}
      <Modal open={inviteOpen} onClose={() => void closeInvite()} labelledBy="invite-title" panelClassName="flex max-h-[calc(100vh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><Send className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="invite-title" className="text-base font-semibold text-slate-900">Invitar por enlace</h2>
            <p className="text-xs text-slate-500">Le enviamos el enlace por correo y la persona crea su propia contraseña. Caduca en 7 días y sirve una sola vez.</p>
          </div>
          <IconButton label="Cerrar" onClick={() => void closeInvite()}><X className="h-4 w-4" /></IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <form id="invite-form" className="grid gap-6 md:grid-cols-[1fr_1.1fr]" onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            createInvitation.mutate({ email: String(form.get('email') ?? ''), role: inviteRole }, { onSuccess: () => (event.target as HTMLFormElement).reset() });
          }}>
            <div>
              <FieldLabel htmlFor="invite-email">Correo electrónico</FieldLabel>
              <CleanInput id="invite-email" name="email" type="email" required placeholder="persona@empresa.com" data-autofocus />
            </div>
            <div>
              <FieldLabel>Rol</FieldLabel>
              <CheckList label="Rol de la invitación" options={ROLE_CHOICES} value={inviteRole} onChange={setInviteRole} />
            </div>
          </form>

          {createInvitation.isError && <div className="mt-4"><ErrorState message={createInvitation.error instanceof Error ? createInvitation.error.message : 'No se pudo crear la invitación.'} /></div>}

          {inviteLink && (
            <div className={`mt-5 rounded-2xl p-4 ${inviteEmailSent === false ? 'bg-amber-50' : 'bg-emerald-50'}`}>
              <p className={`text-xs font-medium ${inviteEmailSent === false ? 'text-amber-900' : 'text-emerald-800'}`}>
                {inviteEmailSent === false
                  ? 'No se pudo enviar el correo. Copia el enlace y envíaselo tú (por WhatsApp, por ejemplo): por seguridad no se volverá a mostrar.'
                  : 'Invitación enviada por correo. Si no le llega (revisa también spam), copia el enlace y envíaselo: por seguridad no se volverá a mostrar.'}
              </p>
              <div className="mt-2 flex gap-2">
                <CleanInput readOnly value={inviteLink} aria-label="Enlace de invitación" onFocus={(event) => event.currentTarget.select()} className="border-emerald-200 text-xs" />
                <CleanButton variant="secondary" icon={copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />} onClick={async () => {
                  try { await navigator.clipboard.writeText(inviteLink); } catch { /* portapapeles no disponible */ }
                  setCopied(true);
                  setLinkCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                }}>{copied ? 'Copiado' : 'Copiar'}</CleanButton>
              </div>
            </div>
          )}

          {data.invitations.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2 text-xs font-medium text-slate-500">Invitaciones pendientes</h3>
              <ul className="divide-y divide-slate-100 border-y border-slate-100">
                {data.invitations.map((invitation) => (
                  <li key={invitation.id} className="flex items-center gap-3 py-2.5">
                    <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{invitation.email}</span>
                    <Pill tone={roleTone(invitation.role)}>{invitation.roleLabel}</Pill>
                    <span className="hidden text-xs tabular-nums text-slate-500 sm:inline">Caduca {formatDate(invitation.expiresAt)}</span>
                    <CleanButton variant="danger-ghost" size="sm" disabled={revokeInvitation.isPending} onClick={async () => { if (await confirm({ title: 'Revocar invitación', description: 'El enlace dejará de funcionar.', confirmLabel: 'Revocar', tone: 'danger' })) revokeInvitation.mutate(invitation.id); }}>Revocar</CleanButton>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3.5">
          <CleanButton variant="ghost" onClick={() => void closeInvite()}>Cerrar</CleanButton>
          <CleanButton type="submit" form="invite-form" disabled={createInvitation.isPending}>{createInvitation.isPending ? 'Generando…' : 'Generar enlace'}</CleanButton>
        </div>
      </Modal>

      {/* Nuevo usuario */}
      <Modal open={newUserOpen} onClose={() => void closeNewUser()} labelledBy="new-user-title" panelClassName="flex max-h-[calc(100vh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><UserPlus className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="new-user-title" className="text-base font-semibold text-slate-900">Nuevo usuario</h2>
            <p className="text-xs text-slate-500">Crea la cuenta, elige qué puede ver y cómo recibe su contraseña.</p>
          </div>
          <IconButton label="Cerrar" onClick={() => void closeNewUser()}><X className="h-4 w-4" /></IconButton>
        </div>
          <form className="flex min-h-0 flex-1 flex-col" onChange={() => setNewUserDirty(true)} onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            createUser.mutate({
              name: String(form.get('name') ?? ''),
              email: String(form.get('email') ?? ''),
              password_mode: personCreatesPassword ? 'invite' : 'set',
              password: personCreatesPassword ? '' : newPassword,
              send_email: personCreatesPassword || sendWelcome ? '1' : '0',
              role: newUserRole,
              project_ids: JSON.stringify(newUserRole === 'admin' ? [] : newUserProjects),
            });
          }}>
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
            <div className="grid gap-6 md:grid-cols-[1fr_1.1fr]">
              <div className="space-y-4">
                <div>
                  <FieldLabel htmlFor="new-name">Nombre completo</FieldLabel>
                  <CleanInput id="new-name" name="name" data-autofocus required placeholder="Carlos Méndez" autoComplete="off" />
                </div>
                <div>
                  <FieldLabel htmlFor="new-email">Correo electrónico</FieldLabel>
                  <CleanInput id="new-email" name="email" type="email" required placeholder="usuario@empresa.com" autoComplete="off" />
                </div>
                <div className="space-y-3 rounded-2xl border border-slate-200/80 p-3.5">
                  <Switch
                    checked={personCreatesPassword}
                    onChange={(value) => { setPersonCreatesPassword(value); setNewUserDirty(true); }}
                    label="Que la persona cree su contraseña"
                    description={personCreatesPassword ? 'Le enviaremos por correo un enlace para crearla (válido 7 días).' : 'Tú escribes o generas la contraseña inicial.'}
                  />
                  {!personCreatesPassword && (
                    <>
                      <div>
                        <FieldLabel htmlFor="new-password" hint="Mínimo 8 caracteres">Contraseña inicial</FieldLabel>
                        <div className="flex gap-2">
                          <div className="relative min-w-0 flex-1">
                            <CleanInput
                              id="new-password"
                              name="password"
                              type={showPassword ? 'text' : 'password'}
                              minLength={8}
                              required
                              value={newPassword}
                              onChange={(event) => { setNewPassword(event.target.value); setPasswordCopied(false); }}
                              placeholder="••••••••"
                              autoComplete="new-password"
                              className="pr-9 font-mono"
                            />
                            <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700" aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} title={showPassword ? 'Ocultar' : 'Mostrar'}>
                              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                          <CleanButton variant="secondary" icon={<Wand2 className="h-4 w-4" />} onClick={() => { setNewPassword(generatePassword()); setShowPassword(true); setPasswordCopied(false); setNewUserDirty(true); }} title="Generar una contraseña segura">Generar</CleanButton>
                          <IconButton label={passwordCopied ? 'Copiada' : 'Copiar contraseña'} disabled={newPassword === ''} onClick={async () => { try { await navigator.clipboard.writeText(newPassword); setPasswordCopied(true); } catch { /* portapapeles no disponible */ } }} className="h-9 w-9 border border-slate-200 bg-white">
                            {passwordCopied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                          </IconButton>
                        </div>
                      </div>
                      <Switch
                        checked={sendWelcome}
                        onChange={(value) => { setSendWelcome(value); setNewUserDirty(true); }}
                        label="Enviar correo de bienvenida"
                        description="Le avisamos de que su cuenta está lista. La contraseña no va en el correo: compártela tú."
                      />
                    </>
                  )}
                </div>
              </div>
              <div>
                <FieldLabel>Rol</FieldLabel>
                <CheckList label="Rol del nuevo usuario" options={ROLE_CHOICES} value={newUserRole} onChange={(value) => { setNewUserRole(value); setNewUserDirty(true); }} />
              </div>
            </div>

            <div className="border-t border-slate-100 pt-5">
              <div className="mb-3 flex items-center gap-2">
                <FolderCheck className="h-4 w-4 text-slate-500" />
                <h3 className="text-sm font-semibold text-slate-900">Proyectos</h3>
                {newUserRole !== 'admin' && newUserProjects.length > 0 && <Pill tone="brand">{newUserProjects.length} seleccionados</Pill>}
              </div>
              {newUserRole === 'admin'
                ? <p className="text-sm text-slate-500">Los administradores ven todos los proyectos.</p>
                : <ProjectPicker projects={data.projects} selected={newUserProjects} onToggle={(id) => { setNewUserProjects((current) => toggleProject(current, id)); setNewUserDirty(true); }} hint={newUserRole === 'cliente' ? 'El cliente solo verá las tareas y tickets de estos proyectos.' : undefined} />}
            </div>

            {createUser.isError && <ErrorState message={createUser.error instanceof Error ? createUser.error.message : 'No se pudo crear el usuario.'} />}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3.5">
              <CleanButton variant="ghost" onClick={() => void closeNewUser()}>Cancelar</CleanButton>
              <CleanButton type="submit" disabled={createUser.isPending}>{createUser.isPending ? 'Creando…' : 'Crear usuario'}</CleanButton>
            </div>
          </form>
      </Modal>

      {/* Directorio */}
      <CleanCard>
        <div className="px-5 pt-4">
          <UnderlineTabs items={tabs} value={role} onChange={changeRoleFilter} />
        </div>
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
          <SearchField value={search} onChange={changeSearch} placeholder="Buscar por nombre o correo" className="flex-1" />
          <span className="text-xs tabular-nums text-slate-500">{pagination.total} {pagination.total === 1 ? 'persona' : 'personas'}</span>
        </div>

        {data.users.length === 0 ? (
          <div className="border-t border-slate-100 px-5 py-16 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Users className="h-5 w-5" /></span>
            <p className="mt-3 text-sm font-medium text-slate-900">{search || role !== 'todos' ? 'Nadie coincide con la búsqueda' : 'Aún no hay usuarios'}</p>
            <p className="mt-1 text-xs text-slate-500">{search || role !== 'todos' ? 'Prueba con otro nombre o pestaña.' : 'Invita a tu equipo o a tus clientes para empezar.'}</p>
            {(search || role !== 'todos') && <CleanButton variant="secondary" size="sm" className="mt-4" onClick={() => { changeSearch(''); changeRoleFilter('todos'); }}>Ver todos</CleanButton>}
          </div>
        ) : (
          <>
            {/* Escritorio */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-100 text-xs font-medium text-slate-500">
                    <th scope="col" className="px-5 py-2.5 font-medium">Usuario</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Rol</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Proyectos</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Alta</th>
                    <th scope="col" className="px-5 py-2.5"><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.users.map((user) => {
                    const isSelf = user.id === data.currentUserId;
                    return (
                      <tr key={user.id} className="group transition hover:bg-slate-50/60">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <Avatar name={user.name} />
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate font-medium text-slate-900">{user.name}{isSelf && <Pill tone="slate" className="px-1.5 py-0 text-[10px]">Tú</Pill>}</p>
                              <p className="truncate text-xs text-slate-500">{user.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          {isSelf
                            ? <Pill tone={roleTone(user.role)}>{user.roleLabel}</Pill>
                            : <RoleSelect value={user.role} disabled={updateRole.isPending} onChange={(newRole) => updateRole.mutate({ userId: user.id, newRole })} label={`Rol de ${user.name}`} />}
                        </td>
                        <td className="px-4 py-3.5"><ProjectSummary user={user} /></td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs tabular-nums text-slate-500">{formatDate(user.createdAt)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <div className="flex items-center justify-end gap-0.5">
                            {!isSelf && <IconButton label={`Enviar acceso por correo a ${user.name}`} disabled={sendAccess.isPending} onClick={async () => { if (await confirm({ title: `Enviar acceso a ${user.name}`, description: `Le enviaremos a ${user.email} un enlace para crear su contraseña (válido 7 días). Su contraseña actual sigue valiendo hasta que lo use.`, confirmLabel: 'Enviar correo', tone: 'default' })) sendAccess.mutate(user.id); }}><MailCheck className="h-4 w-4" /></IconButton>}
                            {user.role !== 'admin' && <IconButton label={`Editar proyectos de ${user.name}`} onClick={() => openAssign(user)}><FolderCheck className="h-4 w-4" /></IconButton>}
                            {!isSelf && <IconButton label={`Eliminar a ${user.name}`} tone="danger" disabled={deleteUser.isPending} onClick={() => void askDelete(user)}><Trash2 className="h-4 w-4" /></IconButton>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Móvil */}
            <ul className="divide-y divide-slate-100 border-t border-slate-100 md:hidden">
              {data.users.map((user) => {
                const isSelf = user.id === data.currentUserId;
                return (
                  <li key={user.id} className="space-y-3 px-5 py-4">
                    <div className="flex items-center gap-3">
                      <Avatar name={user.name} />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-900">{user.name}{isSelf && <Pill tone="slate" className="px-1.5 py-0 text-[10px]">Tú</Pill>}</p>
                        <p className="truncate text-xs text-slate-500">{user.email}</p>
                      </div>
                      {isSelf
                        ? <Pill tone={roleTone(user.role)}>{user.roleLabel}</Pill>
                        : <RoleSelect value={user.role} disabled={updateRole.isPending} onChange={(newRole) => updateRole.mutate({ userId: user.id, newRole })} label={`Rol de ${user.name}`} />}
                    </div>
                    <div className="flex items-center justify-between gap-2 pl-12">
                      <ProjectSummary user={user} compact />
                      <div className="flex shrink-0 items-center gap-0.5">
                        {!isSelf && <IconButton label={`Enviar acceso por correo a ${user.name}`} disabled={sendAccess.isPending} onClick={async () => { if (await confirm({ title: `Enviar acceso a ${user.name}`, description: `Le enviaremos a ${user.email} un enlace para crear su contraseña (válido 7 días). Su contraseña actual sigue valiendo hasta que lo use.`, confirmLabel: 'Enviar correo', tone: 'default' })) sendAccess.mutate(user.id); }}><MailCheck className="h-4 w-4" /></IconButton>}
                            {user.role !== 'admin' && <IconButton label={`Editar proyectos de ${user.name}`} onClick={() => openAssign(user)}><FolderCheck className="h-4 w-4" /></IconButton>}
                        {!isSelf && <IconButton label={`Eliminar a ${user.name}`} tone="danger" disabled={deleteUser.isPending} onClick={() => void askDelete(user)}><Trash2 className="h-4 w-4" /></IconButton>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <PaginationControls pagination={pagination} onChange={setPage} />
      </CleanCard>

      {mutationError && <ErrorState message={mutationError instanceof Error ? mutationError.message : 'No se pudo completar la acción.'} />}

      {/* Vincular proyectos */}
      {assignUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-xs" onClick={() => setAssignUser(null)}>
          <div ref={assignRef} onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="assign-title" className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
              <Avatar name={assignUser.name} />
              <div className="min-w-0 flex-1">
                <h2 id="assign-title" className="text-sm font-semibold text-slate-900">Proyectos de {assignUser.name}</h2>
                <p className="text-xs text-slate-500">Elige a qué proyectos tiene acceso.</p>
              </div>
              <IconButton label="Cerrar" onClick={() => setAssignUser(null)}><X className="h-4 w-4" /></IconButton>
            </div>
            <div className="p-5">
              <ProjectPicker projects={data.projects} selected={assignIds} onToggle={(id) => setAssignIds((current) => toggleProject(current, id))} columns={1} />
              {assignProjects.isError && <div className="mt-4"><ErrorState message={assignProjects.error instanceof Error ? assignProjects.error.message : 'No se pudieron vincular los proyectos.'} /></div>}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-3.5">
              <span className="text-xs tabular-nums text-slate-500">{assignIds.length} de {data.projects.length} proyectos</span>
              <div className="flex gap-2">
                <CleanButton variant="ghost" onClick={() => setAssignUser(null)}>Cancelar</CleanButton>
                <CleanButton disabled={assignProjects.isPending} onClick={() => assignProjects.mutate({ userId: assignUser.id, projectIds: assignIds })}>{assignProjects.isPending ? 'Guardando…' : 'Guardar'}</CleanButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type UserRow = UsersData['users'][number];

/** Contraseña aleatoria de 14 caracteres con mayúsculas, minúsculas, números y símbolos (sin caracteres ambiguos). */
function generatePassword(length = 14): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%*-_?'];
  const all = sets.join('');
  const random = (max: number) => {
    const buffer = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / max) * max;
    do { crypto.getRandomValues(buffer); } while (buffer[0] >= limit);
    return buffer[0] % max;
  };
  const chars = sets.map((set) => set[random(set.length)]);
  while (chars.length < length) chars.push(all[random(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}


function ProjectSummary({ user, compact = false }: { user: UserRow; compact?: boolean }) {
  if (user.role === 'admin') {
    return <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="h-3.5 w-3.5" />Todos los proyectos</span>;
  }
  if (user.projectNames.length === 0) return <span className="text-xs text-slate-400">Sin proyectos</span>;
  const visible = user.projectNames.slice(0, compact ? 2 : 3);
  const rest = user.projectNames.length - visible.length;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      {visible.map((name) => <span key={name} className="max-w-[150px] truncate rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600" title={name}>{name}</span>)}
      {rest > 0 && <span className="rounded-full px-1.5 text-xs tabular-nums text-slate-500" title={user.projectNames.slice(visible.length).join(', ')}>+{rest}</span>}
    </div>
  );
}

function RoleSelect({ value, onChange, disabled, label }: { value: string; onChange: (role: string) => void; disabled?: boolean; label: string }) {
  return (
    <PillSelect tone={roleTone(value)} value={value} disabled={disabled} aria-label={label} onChange={(event) => onChange(event.target.value)}>
      {ROLE_CHOICES.map((option) => <option key={option.key} value={option.key}>{option.title}</option>)}
    </PillSelect>
  );
}

function ProjectPicker({ projects, selected, onToggle, hint, columns = 3 }: { projects: UsersData['projects']; selected: number[]; onToggle: (id: number) => void; hint?: string; columns?: 1 | 3 }) {
  const [filter, setFilter] = useState('');
  const visible = projects.filter((project) => project.name.toLowerCase().includes(filter.trim().toLowerCase()));
  if (projects.length === 0) return <p className="text-sm text-slate-500">Aún no hay proyectos activos.</p>;
  return (
    <div className="space-y-3">
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
      {projects.length > 8 && <SearchField value={filter} onChange={setFilter} placeholder="Filtrar proyectos" />}
      <div className={`grid max-h-60 gap-1 overflow-y-auto ${columns === 3 ? 'sm:grid-cols-2 lg:grid-cols-3' : ''}`}>
        {visible.map((project) => {
          const checked = selected.includes(project.id);
          return (
            <label key={project.id} className={`flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/25 ${checked ? 'bg-brand-50/70 text-slate-900' : 'text-slate-600 hover:bg-slate-50'}`}>
              <input type="checkbox" className="sr-only" checked={checked} onChange={() => onToggle(project.id)} />
              <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'}`}>
                {checked && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
              <span className="truncate">{project.name}</span>
            </label>
          );
        })}
        {visible.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">Ningún proyecto coincide.</p>}
      </div>
    </div>
  );
}

function PaginationControls({ pagination, onChange }: { pagination: UsersData['pagination']; onChange: (page: number) => void }) {
  if (pagination.pages <= 1) return null;
  const pages = Array.from(new Set([1, pagination.page - 1, pagination.page, pagination.page + 1, pagination.pages]))
    .filter((value) => value >= 1 && value <= pagination.pages)
    .sort((a, b) => a - b);
  const from = (pagination.page - 1) * pagination.perPage + 1;
  const to = Math.min(pagination.page * pagination.perPage, pagination.total);

  return (
    <nav className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 sm:flex-row" aria-label="Paginación">
      <p className="text-xs tabular-nums text-slate-500">{from}–{to} de {pagination.total}</p>
      <div className="flex items-center gap-0.5">
        <IconButton label="Página anterior" disabled={pagination.page <= 1} onClick={() => onChange(pagination.page - 1)}><ChevronLeft className="h-4 w-4" /></IconButton>
        {pages.map((value, index) => (
          <span key={value} className="flex items-center">
            {index > 0 && value - pages[index - 1] > 1 && <span className="px-1 text-xs text-slate-400">…</span>}
            <button
              type="button"
              onClick={() => onChange(value)}
              aria-current={value === pagination.page ? 'page' : undefined}
              className={`h-8 min-w-8 rounded-full px-2 text-xs font-medium tabular-nums transition ${value === pagination.page ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {value}
            </button>
          </span>
        ))}
        <IconButton label="Página siguiente" disabled={pagination.page >= pagination.pages} onClick={() => onChange(pagination.page + 1)}><ChevronRight className="h-4 w-4" /></IconButton>
      </div>
    </nav>
  );
}
