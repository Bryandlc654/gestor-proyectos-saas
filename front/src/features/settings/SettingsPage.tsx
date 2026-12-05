import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns3,
  Crown,
  History,
  Image as ImageIcon,
  Layers,
  Plus,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { ExportButton } from '../../components/ExportButton';
import { Callout, CleanButton, cleanButtonClass, CleanCard, CleanInput as Input, FieldLabel, IconButton, Pill, type PillTone } from '../../components/clean';
import { useConfirm, useToast, LoadingButton } from '../../components/feedback';
import { apiGet, apiPost, apiUploadRoot } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { SettingsData } from '../../types';

const TABS = [
  { key: 'perfil', label: 'Mi perfil', icon: UserRound, admin: false },
  { key: 'seguridad', label: 'Seguridad', icon: ShieldCheck, admin: false },
  { key: 'actividad', label: 'Actividad', icon: History, admin: true },
  { key: 'tareas', label: 'Tareas', icon: Columns3, admin: true },
  { key: 'permisos', label: 'Permisos', icon: Shield, admin: true },
  { key: 'marca', label: 'Marca', icon: ImageIcon, admin: true },
] as const;

type TabKey = (typeof TABS)[number]['key'];

const KIND_LABELS: Record<string, string> = { open: 'Pendiente', in_progress: 'En curso', done: 'Completada' };

const ROLE_TONES: Record<string, PillTone> = { project_manager: 'brand', colaborador: 'emerald', cliente: 'amber' };

const ROLE_DESCRIPTIONS: Record<string, string> = {
  project_manager: 'Gestiona proyectos, equipo, CRM y finanzas de los proyectos asignados.',
  colaborador: 'Ejecuta tareas y participa en los proyectos asignados.',
  cliente: 'Consulta el avance y los tickets de sus proyectos.',
};

export function SettingsPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const confirm = useConfirm();
  const toast = useToast();

  const [notice, setNotice] = useState<string | null>(null);
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [profileFormKey, setProfileFormKey] = useState(0);
  const [passwordKey, setPasswordKey] = useState(0);
  const [activityAction, setActivityAction] = useState('');
  const [activityProject, setActivityProject] = useState('');
  const [activityPage, setActivityPage] = useState(1);
  const [brandingPreview, setBrandingPreview] = useState<{ url: string; name: string } | null>(null);
  const [iconPreview, setIconPreview] = useState<{ url: string; name: string } | null>(null);
  const [brandingFormKey, setBrandingFormKey] = useState(0);

  const { data, isLoading, error } = useQuery({
    queryKey: ['settings', activityAction, activityProject, activityPage],
    queryFn: () => apiGet<SettingsData>('settings.php', {
      activity_action: activityAction,
      activity_project: activityProject,
      activity_page: activityPage,
    }),
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['settings'] });
  const refreshBranding = () => {
    void queryClient.invalidateQueries({ queryKey: ['settings'] });
    void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
  };

  const saveProfile = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ message: string }>('settings.php', { action: 'update_profile', ...body }),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); refresh(); },
  });
  const changePassword = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ message: string }>('settings.php', { action: 'change_password', ...body }),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); setPasswordKey((value) => value + 1); },
  });
  const uploadAvatar = useMutation({
    mutationFn: (form: FormData) => apiUploadRoot<{ message: string }>('/api/app/settings.php', form),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); setProfileFormKey((value) => value + 1); refreshBranding(); },
  });
  const selectAvatar = useMutation({
    mutationFn: (avatarKey: string) => apiPost<{ message: string }>('settings.php', { action: 'select_avatar', avatar_key: avatarKey }),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); refreshBranding(); },
  });
  const removeAvatar = useMutation({
    mutationFn: () => apiPost<{ message: string }>('settings.php', { action: 'remove_avatar' }),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); refreshBranding(); },
  });
  const start2fa = useMutation({
    mutationFn: () => apiPost<{ secret: string; uri: string }>('settings.php', { action: 'start_2fa' }),
    onSuccess: (result) => { setTwoFactorSetup(result); setRecoveryCodes([]); },
  });
  const confirm2fa = useMutation({
    mutationFn: (code: string) => apiPost<{ recoveryCodes: string[]; message: string }>('settings.php', { action: 'confirm_2fa', code }),
    onSuccess: (result) => {
      setRecoveryCodes(result.recoveryCodes ?? []);
      setTwoFactorSetup(null);
      setNotice(result.message);
      toast(result.message);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });
  const disable2fa = useMutation({
    mutationFn: (password: string) => apiPost<{ message: string }>('settings.php', { action: 'disable_2fa', password }),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); setRecoveryCodes([]); void queryClient.invalidateQueries({ queryKey: ['settings'] }); },
  });
  const kanbanAction = useMutation({
    mutationFn: (body: Record<string, string>) => apiPost<{ message?: string }>('settings.php', body),
    onSuccess: (result) => { if (result.message) setNotice(result.message); refresh(); },
  });
  const savePermissions = useMutation({
    mutationFn: (permissions: string) => apiPost<{ message: string }>('settings.php', { action: 'save_permissions', permissions }),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); refresh(); },
  });
  const saveBranding = useMutation({
    mutationFn: (form: FormData) => apiUploadRoot<{ message: string }>('/api/app/settings.php', form),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); setBrandingPreview(null); setIconPreview(null); setBrandingFormKey((value) => value + 1); refreshBranding(); },
  });
  const removeLogo = useMutation({
    mutationFn: (action: 'remove_logo' | 'remove_logo_icon') => apiPost<{ message: string }>('settings.php', { action }),
    onSuccess: (result) => { setNotice(result.message); toast(result.message); refreshBranding(); },
  });

  if (isLoading) return <div className="space-y-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-28" />)}</div>;
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar la configuración.'} />;

  const allowedTabs = TABS.filter((item) => !item.admin || data.isAdmin);
  const requested = (searchParams.get('tab') ?? '') as TabKey;
  const tab: TabKey = allowedTabs.some((item) => item.key === requested)
    ? requested
    : (data.isAdmin ? 'marca' : 'perfil');

  const switchTab = (next: TabKey) => {
    setNotice(null);
    setSearchParams({ tab: next });
  };

  const actionError = [
    saveProfile.error,
    changePassword.error,
    uploadAvatar.error,
    selectAvatar.error,
    removeAvatar.error,
    start2fa.error,
    confirm2fa.error,
    disable2fa.error,
    kanbanAction.error,
    savePermissions.error,
    saveBranding.error,
    removeLogo.error,
  ].find(Boolean);

  const activityQuery = new URLSearchParams();
  activityQuery.set('tab', 'actividad');
  if (activityAction) activityQuery.set('action', activityAction);
  if (activityProject !== '' && activityProject !== '0') activityQuery.set('project_id', activityProject);
  const activityExport = `/export.php?type=audit&format=csv&${activityQuery.toString()}`;
  const activityExportPdf = `/export.php?type=audit&format=pdf&${activityQuery.toString()}`;

  const isPresetAvatar = data.avatars.some((avatar) => avatar.file === data.profile.avatarUrl);

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Configuración</h1>
        <p className="mt-1 text-sm text-slate-500">Tu cuenta, seguridad y preferencias de la agencia.</p>
      </div>

      <div role="tablist" className="flex max-w-4xl gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-100 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {allowedTabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(item.key)}
              className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 pb-3 pt-1 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 ${active ? 'border-brand-600 font-medium text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {notice && <Callout tone="emerald">{notice}</Callout>}
      {actionError && <ErrorState message={actionError instanceof Error ? actionError.message : 'No se pudo completar la acción.'} />}

      {tab === 'perfil' && (
        <>
          <CleanCard className="overflow-hidden">
            <div className="flex items-center gap-4 border-b border-slate-100 px-6 py-5">
              <div className="flex h-16 w-16 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 font-semibold text-slate-600">
                {data.profile.avatarUrl ? <img src={data.profile.avatarUrl} alt="Foto de perfil" className="h-full w-full object-cover" /> : data.profile.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-slate-900">{data.profile.name}</h2>
                <p className="text-xs text-slate-500">{data.profile.email}</p>
                <p className="mt-0.5 text-xs text-slate-500">{data.profile.agency} · {data.profile.roleLabel}</p>
              </div>
            </div>

            <div className="space-y-4 p-6">
              <form key={`avatar-${profileFormKey}`} className="space-y-3" onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                form.set('action', 'upload_avatar');
                uploadAvatar.mutate(form);
              }}>
                <FieldLabel htmlFor="profile-avatar">Foto de perfil</FieldLabel>
                <div className="flex flex-wrap items-center gap-3">
                  <input id="profile-avatar" type="file" name="avatar" accept="image/png, image/jpeg, image/webp, image/gif" required className="text-xs text-slate-500 file:mr-3 file:rounded-full file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200" />
                  <LoadingButton type="submit" pending={uploadAvatar.isPending} className={cleanButtonClass('secondary', 'sm')}>Subir foto</LoadingButton>
                </div>
                <p className="text-xs text-slate-500">PNG, JPG, WEBP o GIF. Máximo 2 MB.</p>
              </form>

              <div className="rounded-2xl bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">O elige un avatar prediseñado</p>
                  <span className="text-xs tabular-nums text-slate-500">{data.avatars.length} disponibles</span>
                </div>
                <div className="mt-3 grid grid-cols-4 justify-items-center gap-2 sm:grid-cols-8">
                  {data.avatars.map((avatar) => {
                    const selected = data.profile.avatarUrl === avatar.file;
                    return (
                      <button key={avatar.key} type="button" disabled={selectAvatar.isPending} onClick={() => selectAvatar.mutate(avatar.key)} className={`block h-12 w-12 overflow-hidden rounded-full border-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 ${selected ? 'border-brand-600 ring-2 ring-brand-100' : 'border-transparent hover:border-slate-300'}`} title={avatar.label} aria-label={`Usar avatar ${avatar.label}`}>
                        <img src={avatar.file} alt="" className="h-full w-full object-cover" />
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-slate-500">Hombres y mujeres. Se aplica de inmediato en el menú lateral.</p>
              </div>

              {data.profile.avatarUrl && (
                <CleanButton variant="danger-ghost" size="sm" disabled={removeAvatar.isPending} onClick={() => removeAvatar.mutate()}>
                  {isPresetAvatar ? 'Quitar avatar actual' : 'Eliminar foto actual'}
                </CleanButton>
              )}
            </div>
          </CleanCard>

          <CleanCard className="overflow-hidden">
            <div className="border-b border-slate-100 px-6 py-4"><h2 className="text-sm font-semibold text-slate-900">Datos personales</h2></div>
            <form className="space-y-4 p-6" onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              saveProfile.mutate({ name: String(form.get('name') ?? ''), email: String(form.get('email') ?? '') });
            }}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="profile-name">Nombre</FieldLabel>
                  <Input id="profile-name" name="name" required maxLength={100} defaultValue={data.profile.name} />
                </div>
                <div>
                  <FieldLabel htmlFor="profile-email">Correo electrónico</FieldLabel>
                  <Input id="profile-email" name="email" type="email" required defaultValue={data.profile.email} />
                </div>
              </div>
              <div className="flex justify-end">
                <LoadingButton type="submit" pending={saveProfile.isPending} className={cleanButtonClass('primary', 'md')}>Guardar cambios</LoadingButton>
              </div>
            </form>
          </CleanCard>

          <CleanCard className="overflow-hidden">
            <div className="border-b border-slate-100 px-6 py-4"><h2 className="text-sm font-semibold text-slate-900">Cambiar contraseña</h2></div>
            <form key={`password-${passwordKey}`} className="space-y-4 p-6" onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              changePassword.mutate({
                current_password: String(form.get('current_password') ?? ''),
                new_password: String(form.get('new_password') ?? ''),
                new_password_confirm: String(form.get('new_password_confirm') ?? ''),
              });
            }}>
              <div>
                <FieldLabel htmlFor="password-current">Contraseña actual</FieldLabel>
                <Input id="password-current" name="current_password" type="password" required autoComplete="current-password" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="password-new">Nueva contraseña</FieldLabel>
                  <Input id="password-new" name="new_password" type="password" required minLength={8} autoComplete="new-password" />
                </div>
                <div>
                  <FieldLabel htmlFor="password-confirm">Repite la nueva contraseña</FieldLabel>
                  <Input id="password-confirm" name="new_password_confirm" type="password" required minLength={8} autoComplete="new-password" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <CleanButton variant="ghost" size="sm" onClick={() => switchTab('seguridad')}>Configurar 2FA</CleanButton>
                <LoadingButton type="submit" pending={changePassword.isPending} className={cleanButtonClass('primary', 'md')}>Cambiar contraseña</LoadingButton>
              </div>
            </form>
          </CleanCard>
        </>
      )}

      {tab === 'seguridad' && (
        <>
          {recoveryCodes.length > 0 && (
            <Callout tone="amber" title="Guarda tus códigos de recuperación">
              <p>Cada código sirve una sola vez. Guárdalos en un lugar seguro; no se volverán a mostrar.</p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {recoveryCodes.map((code) => <code key={code} className="rounded-lg bg-white px-2 py-1.5 text-center font-mono text-xs text-slate-800">{code}</code>)}
              </div>
            </Callout>
          )}

          <CleanCard className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-5">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600"><ShieldCheck className="h-4 w-4" /></span>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Verificación en dos pasos</h2>
                  <p className="text-xs text-slate-500">Protege tu cuenta con una aplicación autenticadora (TOTP).</p>
                </div>
              </div>
              <Pill tone={data.twoFactorEnabled ? 'emerald' : 'slate'}>{data.twoFactorEnabled ? 'Activado' : 'Desactivado'}</Pill>
            </div>

            <div className="space-y-4 p-6">
              {data.twoFactorEnabled ? (
                <>
                  <p className="text-sm text-slate-600">Tu cuenta pide un código adicional al iniciar sesión. Si pierdes el dispositivo, usa uno de tus códigos de recuperación.</p>
                  <form className="max-w-sm space-y-3" onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    disable2fa.mutate(String(form.get('password') ?? ''));
                  }}>
                    <div>
                      <FieldLabel htmlFor="twofactor-password">Confirma tu contraseña para desactivarlo</FieldLabel>
                      <Input id="twofactor-password" name="password" type="password" required />
                    </div>
                    <LoadingButton type="submit" pending={disable2fa.isPending} className={cleanButtonClass('danger-ghost', 'md')}>Desactivar 2FA</LoadingButton>
                  </form>
                </>
              ) : twoFactorSetup ? (
                <>
                  <div className="space-y-2 rounded-2xl bg-slate-50 p-4">
                    <p className="text-xs font-medium text-slate-700">1. Añade esta clave secreta a tu aplicación:</p>
                    <code className="block break-all rounded-lg bg-white px-3 py-2 font-mono text-sm text-slate-900">{twoFactorSetup.secret}</code>
                    <p className="break-all text-xs text-slate-500">O usa la URI: {twoFactorSetup.uri}</p>
                  </div>
                  <form className="max-w-sm space-y-3" onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    confirm2fa.mutate(String(form.get('code') ?? ''));
                  }}>
                    <div>
                      <FieldLabel htmlFor="twofactor-code">2. Escribe el código de 6 dígitos que muestra la app</FieldLabel>
                      <Input id="twofactor-code" name="code" required inputMode="numeric" maxLength={6} autoComplete="one-time-code" className="text-center font-mono text-lg" />
                    </div>
                    <LoadingButton type="submit" pending={confirm2fa.isPending} className={cleanButtonClass('primary', 'md')}>Confirmar y activar</LoadingButton>
                  </form>
                </>
              ) : (
                <>
                  <p className="text-sm text-slate-600">Al activarlo, necesitarás una aplicación como Google Authenticator, Authy o 1Password.</p>
                  <CleanButton disabled={start2fa.isPending} onClick={() => start2fa.mutate()}>Activar 2FA</CleanButton>
                </>
              )}
            </div>
          </CleanCard>
        </>
      )}

      {tab === 'actividad' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              Historial de acciones de la agencia
              <span className="text-slate-400"> · {data.activityPagination.total} eventos</span>
              <span className="text-slate-400"> · Solo visible para administradores</span>
            </p>
            <div className="flex items-center gap-2">
              <ExportButton url={activityExport} format="csv" className={cleanButtonClass('secondary', 'sm')}>CSV</ExportButton>
              <ExportButton url={activityExportPdf} format="pdf" className={cleanButtonClass('secondary', 'sm')}>PDF</ExportButton>
            </div>
          </div>

          <form className="flex flex-col gap-2 sm:flex-row sm:items-center" onSubmit={(event) => event.preventDefault()}>
            <Select value={activityAction} onChange={(event) => { setActivityAction(event.target.value); setActivityPage(1); }} aria-label="Filtrar por acción" className="h-9 rounded-full border-slate-200 bg-white">
              <option value="">Todas las acciones</option>
              {Object.entries(data.activityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
            <Select value={activityProject} onChange={(event) => { setActivityProject(event.target.value); setActivityPage(1); }} aria-label="Filtrar por proyecto" className="h-9 rounded-full border-slate-200 bg-white">
              <option value="0">Todos los proyectos</option>
              {data.activityProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </Select>
            <CleanButton type="submit" variant="secondary">Filtrar</CleanButton>
            {(activityAction !== '' || (activityProject !== '' && activityProject !== '0')) && (
              <CleanButton variant="ghost" onClick={() => { setActivityAction(''); setActivityProject(''); setActivityPage(1); }}>Limpiar</CleanButton>
            )}
          </form>

          {data.activity.length === 0 ? (
            <CleanCard className="px-5 py-14 text-center">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><History className="h-5 w-5" /></span>
              <p className="mt-3 text-sm font-medium text-slate-900">No hay actividad registrada</p>
              <p className="mt-1 text-xs text-slate-500">Prueba con otro filtro o vuelve más tarde.</p>
              {(activityAction !== '' || (activityProject !== '' && activityProject !== '0')) && (
                <CleanButton variant="secondary" size="sm" className="mt-4" onClick={() => { setActivityAction(''); setActivityProject(''); setActivityPage(1); }}>Limpiar filtros</CleanButton>
              )}
            </CleanCard>
          ) : (
            <>
              <CleanCard className="overflow-hidden">
                <ul className="divide-y divide-slate-100">
                  {data.activity.map((item) => (
                    <li key={item.id} className="flex flex-col justify-between gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">
                          {item.label}
                          {item.projectName && <span className="font-normal text-slate-500"> · {item.projectName}</span>}
                        </p>
                        <p className="truncate text-xs text-slate-500">{item.description ?? ''}</p>
                      </div>
                      <div className="whitespace-nowrap text-xs tabular-nums text-slate-500">{item.user ?? 'Sistema'} · {formatDate(item.createdAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                    </li>
                  ))}
                </ul>
              </CleanCard>
              <PaginationControls pagination={data.activityPagination} onChange={setActivityPage} />
            </>
          )}
        </>
      )}

      {tab === 'tareas' && (
        <section className="space-y-5">
          <CleanCard className="p-6 sm:p-8">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><Columns3 className="h-4 w-4" /></span>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Columnas del Kanban</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Renombra, ordena o añade columnas de estado. Se aplican al tablero Kanban, a la lista
                  y a los selectores de estado, solo en <strong>{data.profile.agency}</strong>.
                </p>
              </div>
            </div>

            <form id="save-task-statuses" className="mt-5 space-y-5" onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const statuses = data.taskStatuses.map((status) => ({
                key: status.key,
                label: String(form.get(`label_${status.key}`) ?? ''),
                kind: String(form.get(`kind_${status.key}`) ?? 'open'),
              }));
              kanbanAction.mutate({ action: 'save_task_statuses', statuses: JSON.stringify(statuses) });
            }}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                      <th className="px-3 py-3 text-left font-medium">Nombre</th>
                      <th className="px-3 py-3 text-left font-medium">Tipo</th>
                      <th className="px-3 py-3 text-right font-medium">Orden</th>
                      <th className="px-3 py-3 text-right font-medium">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.taskStatuses.map((status, index) => {
                      const isDefault = data.taskStatusDefaults.includes(status.key);
                      return (
                        <tr key={status.key} className="transition hover:bg-slate-50/60">
                          <td className="min-w-[180px] px-3 py-3.5">
                            <Input name={`label_${status.key}`} defaultValue={status.label} maxLength={40} aria-label={`Nombre de ${status.label}`} />
                            <p className="mt-1 font-mono text-xs text-slate-500">{status.key}</p>
                          </td>
                          <td className="px-3 py-3.5">
                            <Select name={`kind_${status.key}`} defaultValue={status.kind} aria-label={`Tipo de ${status.label}`} className="h-9 w-full text-sm">
                              {Object.entries(KIND_LABELS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
                            </Select>
                          </td>
                          <td className="px-3 py-3.5">
                            <div className="flex items-center justify-end gap-0.5">
                              <IconButton label="Subir columna" disabled={index === 0 || kanbanAction.isPending} onClick={() => kanbanAction.mutate({ action: 'move_task_status', status_key: status.key, direction: 'up' })}><ChevronUp className="h-4 w-4" /></IconButton>
                              <IconButton label="Bajar columna" disabled={index === data.taskStatuses.length - 1 || kanbanAction.isPending} onClick={() => kanbanAction.mutate({ action: 'move_task_status', status_key: status.key, direction: 'down' })}><ChevronDown className="h-4 w-4" /></IconButton>
                            </div>
                          </td>
                          <td className="px-3 py-3.5">
                            <div className="flex items-center justify-end">
                              {isDefault ? (
                                <span className="text-xs text-slate-500">Predeterminada</span>
                              ) : (
                                <IconButton label="Eliminar columna" tone="danger" disabled={kanbanAction.isPending} onClick={async () => { if (await confirm({ title: 'Eliminar columna', description: `¿Eliminar la columna «${status.label}»? Solo es posible si no tiene tareas.`, confirmLabel: 'Eliminar', tone: 'danger' })) kanbanAction.mutate({ action: 'delete_task_status', status_key: status.key }); }}><Trash2 className="h-4 w-4" /></IconButton>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="text-xs text-slate-500">Debe existir al menos una columna de pendientes y una de completadas.</p>
                <LoadingButton type="submit" pending={kanbanAction.isPending} className={cleanButtonClass('primary', 'md')}><Save className="h-4 w-4" /> Guardar cambios</LoadingButton>
              </div>
            </form>
          </CleanCard>

          <CleanCard className="space-y-4 p-6">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Añadir columna</h3>
              <p className="mt-1 text-xs text-slate-500">Crea una columna nueva; podrás moverla y renombrarla después.</p>
            </div>
            <form className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3" onSubmit={(event) => {
              event.preventDefault();
              const formElement = event.currentTarget;
              const form = new FormData(formElement);
              kanbanAction.mutate({ action: 'add_task_status', label: String(form.get('label') ?? ''), kind: String(form.get('kind') ?? 'open') });
              formElement.reset();
            }}>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="new-status-label">Nombre</FieldLabel>
                <Input id="new-status-label" name="label" required maxLength={40} placeholder="Ej: En revisión" />
              </div>
              <div>
                <FieldLabel htmlFor="new-status-kind">Tipo</FieldLabel>
                <Select id="new-status-kind" name="kind" defaultValue="open" className="h-9 w-full text-sm">
                  {Object.entries(KIND_LABELS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
                </Select>
              </div>
              <div className="flex justify-end sm:col-span-3">
                <LoadingButton type="submit" pending={kanbanAction.isPending} className={cleanButtonClass('secondary', 'md')}><Plus className="h-4 w-4" /> Añadir columna</LoadingButton>
              </div>
            </form>
          </CleanCard>

          <CleanCard className="flex flex-col justify-between gap-3 p-5 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Restablecer</h3>
              <p className="mt-0.5 text-xs text-slate-500">Vuelve a las columnas originales. Las columnas personalizadas con tareas se conservan.</p>
            </div>
            <CleanButton variant="secondary" icon={<RotateCcw className="h-4 w-4" />} disabled={kanbanAction.isPending} onClick={async () => { if (await confirm({ title: 'Restablecer columnas', description: 'Se volverán a las columnas predeterminadas. Las columnas personalizadas con tareas se conservan.', confirmLabel: 'Restablecer' })) kanbanAction.mutate({ action: 'reset_task_statuses' }); }}>Restablecer</CleanButton>
          </CleanCard>

          <CleanCard className="p-5">
            <h3 className="text-sm font-semibold text-slate-900">Ejemplo</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Puedes añadir «En revisión» entre «En curso» y la columna final, o crear «Bloqueado». El tipo
              determina el comportamiento: las columnas de tipo <strong>Completada</strong> cuentan como tareas terminadas
              en el progreso y el dashboard.
            </p>
          </CleanCard>
        </section>
      )}

      {tab === 'permisos' && data.permissions && (
        <section className="space-y-5">
          <Callout tone="brand" icon={<ShieldCheck className="h-4 w-4" />} title="Permisos por rol">
            Activa o desactiva módulos para cada rol. Los cambios se aplican inmediatamente al sidebar y a las páginas.
            No es posible conceder módulos fuera del alcance máximo de cada rol.
          </Callout>

          <CleanCard className="p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600"><Crown className="h-4 w-4" /></span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Administrador</h3>
                  <p className="text-xs text-slate-500">Acceso total permanente</p>
                </div>
              </div>
              <Pill tone="emerald">Todos los módulos</Pill>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {Object.values(data.permissions.modules).map((label) => <span key={label} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">{label}</span>)}
            </div>
            <p className="mt-3 text-xs text-slate-500">El rol administrador no se puede restringir para evitar bloqueos de acceso.</p>
          </CleanCard>

          <form className="space-y-5" onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const permissions: Record<string, Record<string, boolean>> = {};
            ['project_manager', 'colaborador', 'cliente'].forEach((roleKey) => {
              permissions[roleKey] = {};
              Object.keys(data.permissions!.modules).forEach((moduleKey) => {
                if (form.get(`perm_${roleKey}_${moduleKey}`)) permissions[roleKey][moduleKey] = true;
              });
            });
            savePermissions.mutate(JSON.stringify(permissions));
          }}>
            {(['project_manager', 'colaborador', 'cliente'] as const).map((roleKey) => (
              <CleanCard key={roleKey} className="overflow-hidden">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{data.permissions!.labels[roleKey] ?? roleKey}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">{ROLE_DESCRIPTIONS[roleKey]}</p>
                  </div>
                  <Pill tone={ROLE_TONES[roleKey] ?? 'slate'}>{roleKey}</Pill>
                </div>

                <div className="space-y-5 p-5">
                  {Object.entries(data.permissions!.groups).map(([groupLabel, modules]) => (
                    <div key={groupLabel}>
                      <p className="mb-2 text-xs font-medium text-slate-500">{groupLabel}</p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {modules.map((moduleKey) => {
                          const inCeiling = data.permissions!.ceilings[roleKey]?.includes(moduleKey) ?? false;
                          const isCore = data.permissions!.core.includes(moduleKey);
                          const enabled = inCeiling && ((data.permissions!.matrix[roleKey]?.[moduleKey] ?? false) || isCore);
                          const locked = !inCeiling || isCore;
                          return (
                            <label key={moduleKey} className={`flex items-start gap-2.5 rounded-xl px-3 py-2.5 transition ${inCeiling ? 'cursor-pointer hover:bg-slate-50' : 'cursor-not-allowed bg-slate-50/60 opacity-70'}`}>
                              <input type="checkbox" name={`perm_${roleKey}_${moduleKey}`} defaultChecked={enabled} disabled={locked} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600 disabled:opacity-60" />
                              <span className="min-w-0">
                                <span className={`block text-sm ${inCeiling ? 'text-slate-800' : 'text-slate-400'}`}>{data.permissions!.modules[moduleKey]}</span>
                                {isCore ? (
                                  <span className="mt-0.5 block text-xs text-emerald-600">Siempre activo</span>
                                ) : !inCeiling ? (
                                  <span className="mt-0.5 block text-xs text-slate-500">No disponible para este rol</span>
                                ) : null}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </CleanCard>
            ))}

            <CleanCard className="flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="max-w-lg text-xs text-slate-500">
                Los módulos núcleo <strong>Dashboard</strong> y <strong>Configuración</strong> permanecen activos para todos los roles.
                El acceso a proyectos concretos sigue dependiendo de la asignación de cada usuario.
              </p>
              <LoadingButton type="submit" pending={savePermissions.isPending} className={cleanButtonClass('primary', 'md')}><Save className="h-4 w-4" /> Guardar permisos</LoadingButton>
            </CleanCard>
          </form>
        </section>
      )}

      {tab === 'marca' && data.branding && (
        <CleanCard className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-5">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600"><ImageIcon className="h-4 w-4" /></span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Marca de la agencia</h3>
                <p className="text-xs text-slate-500">Nombre y logo que ven tu equipo y tus clientes dentro de la plataforma</p>
              </div>
            </div>
          </div>

          <form key={brandingFormKey} className="space-y-6 p-6 sm:p-8" onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            form.set('action', 'save_branding');
            saveBranding.mutate(form);
          }}>
            <div>
              <FieldLabel>Vista previa actual</FieldLabel>
              <div className="flex flex-col items-center justify-between gap-4 rounded-2xl bg-slate-50 p-5 sm:flex-row">
                <div className="flex items-center gap-3.5">
                  {data.branding.logoUrl ? (
                    <div className="flex h-14 max-w-[200px] items-center justify-center rounded-xl border border-slate-200/70 bg-white p-2 shadow-2xs">
                      <img src={data.branding.logoUrl} alt="Logo actual" className="max-h-full max-w-full object-contain" />
                    </div>
                  ) : (
                    <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white"><Layers className="h-6 w-6" /></div>
                  )}
                  <div>
                    <h4 className="text-base font-semibold text-slate-900">{data.branding.name}</h4>
                    <span className="text-xs text-slate-500">{data.branding.logoUrl ? 'Logo personalizado cargado' : 'Usando icono predeterminado'}</span>
                  </div>
                  <div className="ml-2 flex flex-col items-center gap-1 border-l border-slate-200 pl-4" title="Así se ve con el menú lateral cerrado">
                    {data.branding.logoIconUrl
                      ? <img src={data.branding.logoIconUrl} alt="Icono actual" className="h-10 w-10 rounded-lg border border-slate-200/70 bg-white object-contain p-0.5" />
                      : <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-sm font-semibold text-white">{data.branding.name.trim().charAt(0) || 'V'}</div>}
                    <span className="text-xs text-slate-500">Menú cerrado</span>
                  </div>
                </div>

                {data.branding.logoUrl && (
                  <CleanButton variant="danger-ghost" size="sm" icon={<Trash2 className="h-3.5 w-3.5" />} disabled={removeLogo.isPending} onClick={async () => { if (await confirm({ title: 'Restablecer logo', description: 'Se usará el icono predeterminado de Vértice.', confirmLabel: 'Restablecer' })) removeLogo.mutate('remove_logo'); }}>Restablecer logo</CleanButton>
                )}
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="branding-name">Nombre de la agencia *</FieldLabel>
              <Input id="branding-name" name="app_name" required defaultValue={data.branding.name} placeholder="Ej: Vertice" />
            </div>

            <div>
              <FieldLabel htmlFor="branding-slug">Enlace público de la agencia</FieldLabel>
              <div className="flex items-center overflow-hidden rounded-xl border border-slate-200/70 bg-white">
                <span className="whitespace-nowrap border-r border-slate-200/70 bg-slate-50 px-3 py-2 text-xs text-slate-500">{data.appUrl}/</span>
                <input id="branding-slug" name="agency_slug" required maxLength={60} pattern="[a-z0-9][a-z0-9-]{1,58}[a-z0-9]" defaultValue={data.branding.slug} className="min-w-0 flex-1 border-0 px-3 py-2 font-mono text-sm text-slate-800 focus:outline-none" />
              </div>
              <p className="mt-1 text-xs text-slate-500">Solo minúsculas, números y guiones. Al abrirlo se muestra el login con el logo de tu agencia.</p>
            </div>

            <div>
              <FieldLabel>Logo principal (menú abierto)</FieldLabel>
              <label className="relative block cursor-pointer rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/40 p-6 text-center transition hover:border-slate-300 hover:bg-slate-50">
                <input type="file" name="app_logo" accept="image/png, image/jpeg, image/webp, image/gif" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) { setBrandingPreview(null); return; }
                  const reader = new FileReader();
                  reader.onload = () => setBrandingPreview({ url: String(reader.result ?? ''), name: file.name });
                  reader.readAsDataURL(file);
                }} />
                {brandingPreview ? (
                  <div className="flex items-center justify-center gap-3">
                    <img src={brandingPreview.url} alt="Vista previa" className="h-12 max-w-[180px] rounded border border-slate-200/70 bg-white object-contain p-1" />
                    <span className="text-xs font-medium text-slate-700">{brandingPreview.name}</span>
                  </div>
                ) : (
                  <>
                    <span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Upload className="h-4 w-4" /></span>
                    <p className="text-sm font-medium text-slate-900">Haz clic o arrastra tu archivo de logo aquí</p>
                    <p className="mt-1 text-xs text-slate-500">Formatos recomendados: PNG o WEBP con fondo transparente (máx. 2MB)</p>
                  </>
                )}
              </label>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">Icono para el menú cerrado</span>
                {data.branding.logoIconUrl && (
                  <CleanButton variant="danger-ghost" size="sm" icon={<Trash2 className="h-3.5 w-3.5" />} disabled={removeLogo.isPending} onClick={async () => { if (await confirm({ title: 'Quitar icono', description: 'Con el menú lateral cerrado se mostrará la inicial de la agencia.', confirmLabel: 'Quitar' })) removeLogo.mutate('remove_logo_icon'); }}>Quitar icono</CleanButton>
                )}
              </div>
              <label className="relative block cursor-pointer rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/40 p-5 text-center transition hover:border-slate-300 hover:bg-slate-50">
                <input type="file" name="app_logo_icon" accept="image/png, image/jpeg, image/webp, image/gif" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) { setIconPreview(null); return; }
                  const reader = new FileReader();
                  reader.onload = () => setIconPreview({ url: String(reader.result ?? ''), name: file.name });
                  reader.readAsDataURL(file);
                }} />
                {iconPreview ? (
                  <div className="flex items-center justify-center gap-3">
                    <img src={iconPreview.url} alt="Vista previa del icono" className="h-12 w-12 rounded-lg border border-slate-200/70 bg-white object-contain p-0.5" />
                    <span className="text-xs font-medium text-slate-700">{iconPreview.name}</span>
                  </div>
                ) : (
                  <>
                    <p className="text-sm font-medium text-slate-900">Haz clic o arrastra el icono (isotipo) de tu marca</p>
                    <p className="mt-1 text-xs text-slate-500">Imagen cuadrada, idealmente 256×256 px, PNG o WEBP con fondo transparente (máx. 2MB). Se muestra cuando el menú lateral está cerrado.</p>
                  </>
                )}
              </label>
            </div>

            <div className="flex items-center justify-end border-t border-slate-100 pt-4">
              <LoadingButton type="submit" pending={saveBranding.isPending} className={cleanButtonClass('primary', 'md')}><Save className="h-4 w-4" /> Guardar cambios</LoadingButton>
            </div>
          </form>
        </CleanCard>
      )}
    </div>
  );
}

function PaginationControls({
  pagination,
  onChange,
}: {
  pagination: SettingsData['activityPagination'];
  onChange: (page: number) => void;
}) {
  if (pagination.pages <= 1) return null;

  const pages = Array.from(new Set([1, pagination.page - 1, pagination.page, pagination.page + 1, pagination.pages]))
    .filter((value) => value >= 1 && value <= pagination.pages)
    .sort((a, b) => a - b);

  return (
    <nav className="flex flex-col items-center justify-between gap-3 sm:flex-row" aria-label="Paginación">
      <p className="text-xs tabular-nums text-slate-500">Mostrando <strong className="text-slate-800">{(pagination.page - 1) * pagination.perPage + 1}–{Math.min(pagination.page * pagination.perPage, pagination.total)}</strong> de <strong className="text-slate-800">{pagination.total}</strong></p>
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
