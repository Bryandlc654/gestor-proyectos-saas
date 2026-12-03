import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, Copy, ExternalLink, Eye, EyeOff, History, KeyRound, Lock, Pencil, Plus, Search, ShieldCheck, Trash2, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useConfirm, useToast } from '../../components/feedback';
import { Badge, Card, EmptyState, ErrorState, Input, Select, Skeleton } from '../../components/ui';
import { apiGet, apiPost } from '../../lib/api';
import { errorMessage, FieldLabel, ModalActions, ModalShell } from '../projects/project/shared';
import type { VaultData, VaultEntry, VaultLogEntry, VaultSecret } from '../../types';

/** Segundos que una contraseña queda visible antes de ocultarse sola. */
const REVEAL_SECONDS = 30;

const VISIBILITY_BADGE: Record<VaultEntry['visibility'], { label: string; tone: 'slate' | 'amber' | 'indigo' }> = {
  team: { label: 'Equipo', tone: 'slate' },
  managers: { label: 'Admins y PM', tone: 'amber' },
  private: { label: 'Privado', tone: 'indigo' },
};

const LOG_ACTIONS: Record<string, string> = {
  create: 'Creó',
  update: 'Editó',
  password: 'Cambió la contraseña de',
  reveal: 'Vio la contraseña de',
  copy: 'Copió la contraseña de',
  edit: 'Abrió para editar',
  delete: 'Eliminó',
};

/** Las fechas del servidor llegan como "YYYY-MM-DD HH:MM:SS". */
function formatDateTime(value: string | null, withTime = false): string {
  if (!value) return '';
  const date = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('es-ES', withTime
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' });
}

function hostOf(url: string | null): string {
  if (!url) return '';
  try { return new URL(url).host.replace(/^www\./, ''); } catch { return url; }
}

function generatePassword(length = 20): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?-_=+'];
  const all = sets.join('');
  const random = new Uint32Array(length);
  crypto.getRandomValues(random);
  const chars = Array.from(random, (value, index) => {
    const pool = index < sets.length ? sets[index] : all;
    return pool[value % pool.length];
  });
  // Mezcla Fisher-Yates para que los caracteres obligatorios no queden siempre al inicio.
  const shuffle = new Uint32Array(length);
  crypto.getRandomValues(shuffle);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffle[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function VaultPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [project, setProject] = useState('');
  const [editing, setEditing] = useState<VaultEntry | 'new' | null>(null);
  const [showLog, setShowLog] = useState(false);
  const term = useDebounced(search.trim());

  const query = useQuery({
    queryKey: ['vault', term, category, project],
    queryFn: () => apiGet<VaultData>('vault.php', { q: term, category, project_id: project }),
    placeholderData: (previous) => previous,
  });

  const remove = useMutation({
    mutationFn: (entryId: number) => apiPost<{ message: string }>('vault.php', { action: 'delete', entry_id: entryId }),
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ['vault'] }); toast(result.message); },
    onError: (error) => toast(errorMessage(error, 'No se pudo eliminar el acceso.'), 'error'),
  });

  if (query.isLoading) return <Skeleton className="h-96" />;
  if (query.error || !query.data) return <ErrorState message={errorMessage(query.error, 'No se pudo cargar la bóveda.')} />;
  const data = query.data;
  const filtering = term !== '' || category !== '' || project !== '';

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900"><Lock className="h-5 w-5 text-brand-600" />Bóveda de accesos</h1>
          <p className="mt-0.5 text-xs text-slate-500">Usuarios, contraseñas y enlaces de las plataformas de la agencia y sus clientes. Cifrado AES-256 y registro de cada consulta.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.canViewLog && (
            <button type="button" onClick={() => setShowLog(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><History className="h-3.5 w-3.5" />Registro</button>
          )}
          <button type="button" disabled={!data.configured} onClick={() => setEditing('new')} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-brand-500/25 hover:bg-brand-700 disabled:opacity-60"><Plus className="h-3.5 w-3.5" />Nuevo acceso</button>
        </div>
      </div>

      {!data.configured && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          La bóveda aún no está activada en el servidor (falta la clave de cifrado <code>VAULT_KEY</code>). Contacta con el administrador técnico.
        </div>
      )}

      <Card className="p-3">
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_12rem]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre, enlace o usuario…" className="pl-8" aria-label="Buscar accesos" />
          </div>
          <Select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Categoría">
            <option value="">Todas las categorías</option>
            {Object.entries(data.categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
          <Select value={project} onChange={(event) => setProject(event.target.value)} aria-label="Proyecto">
            <option value="">Todos los proyectos</option>
            <option value="none">Accesos generales (sin proyecto)</option>
            {data.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </div>
      </Card>

      {data.entries.length === 0 ? (
        <EmptyState
          title={filtering ? 'Sin resultados' : 'Tu bóveda está vacía'}
          description={filtering ? 'Prueba con otra búsqueda o quita los filtros.' : 'Guarda aquí los accesos de hosting, dominios, redes sociales, CMS y demás plataformas para que el equipo deje de compartirlos por chat.'}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.entries.map((entry) => (
            <VaultCard
              key={entry.id}
              entry={entry}
              categoryLabel={data.categories[entry.category] ?? entry.category}
              onEdit={() => setEditing(entry)}
              onDelete={async () => {
                if (await confirm({ title: 'Eliminar acceso', description: `Se eliminará "${entry.title}" y su contraseña de forma permanente.`, confirmLabel: 'Eliminar', tone: 'danger' })) remove.mutate(entry.id);
              }}
            />
          ))}
        </div>
      )}
      {data.entries.length >= 500 && <p className="text-center text-[11px] text-slate-400">Se muestran los primeros 500 accesos. Usa la búsqueda o los filtros para encontrar el resto.</p>}

      {editing && <VaultForm data={data} entry={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {showLog && <VaultLogModal onClose={() => setShowLog(false)} />}
    </div>
  );
}

function VaultCard({ entry, categoryLabel, onEdit, onDelete }: { entry: VaultEntry; categoryLabel: string; onEdit: () => void; onDelete: () => void }) {
  const toast = useToast();
  const [secret, setSecret] = useState<VaultSecret | null>(null);
  const [copied, setCopied] = useState<'user' | 'password' | null>(null);
  const [loading, setLoading] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  const flash = (field: 'user' | 'password') => {
    setCopied(field);
    window.setTimeout(() => setCopied(null), 1500);
  };

  const fetchSecret = async (purpose: 'reveal' | 'copy'): Promise<VaultSecret | null> => {
    setLoading(true);
    try {
      return await apiPost<VaultSecret>('vault.php', { action: 'reveal', entry_id: entry.id, purpose });
    } catch (error) {
      toast(errorMessage(error, 'No se pudo obtener la contraseña.'), 'error');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const toggleReveal = async () => {
    if (secret) { setSecret(null); return; }
    const result = await fetchSecret('reveal');
    if (!result) return;
    setSecret(result);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setSecret(null), REVEAL_SECONDS * 1000);
  };

  const copyPassword = async () => {
    const result = secret ?? await fetchSecret('copy');
    if (!result) return;
    try {
      await copyText(result.password);
      flash('password');
      toast('Contraseña copiada al portapapeles.');
    } catch {
      toast('El navegador no permitió copiar. Muestra la contraseña y cópiala a mano.', 'error');
    }
  };

  const badge = VISIBILITY_BADGE[entry.visibility];

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-slate-100 text-sm font-semibold text-slate-600">{entry.title.slice(0, 1).toUpperCase()}</div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{entry.title}</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              <span>{categoryLabel}</span>
              {entry.project && (
                <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: entry.project.color }} />{entry.project.name}</span>
              )}
              <Badge tone={badge.tone}>{entry.visibility !== 'team' && <ShieldCheck className="h-2.5 w-2.5" />}{badge.label}</Badge>
            </div>
          </div>
        </div>
        {entry.canEdit && (
          <div className="flex flex-shrink-0 items-center gap-0.5">
            <button type="button" onClick={onEdit} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Editar" aria-label={`Editar ${entry.title}`}><Pencil className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={onDelete} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Eliminar" aria-label={`Eliminar ${entry.title}`}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        )}
      </div>

      <dl className="space-y-1.5 text-xs">
        {entry.url && (
          <div className="flex items-center gap-2">
            <dt className="w-20 flex-shrink-0 text-slate-400">Enlace</dt>
            <dd className="min-w-0 flex-1"><a href={entry.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 truncate font-medium text-brand-600 hover:underline"><span className="truncate">{hostOf(entry.url)}</span><ExternalLink className="h-3 w-3 flex-shrink-0" /></a></dd>
          </div>
        )}
        {entry.username && (
          <div className="flex items-center gap-2">
            <dt className="w-20 flex-shrink-0 text-slate-400">Usuario</dt>
            <dd className="min-w-0 flex-1 truncate font-mono text-slate-700">{entry.username}</dd>
            <button type="button" onClick={async () => { try { await copyText(entry.username ?? ''); flash('user'); } catch { toast('No se pudo copiar.', 'error'); } }} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Copiar usuario" aria-label="Copiar usuario">
              {copied === 'user' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        )}
        {entry.hasPassword && (
          <div className="flex items-center gap-2">
            <dt className="w-20 flex-shrink-0 text-slate-400">Contraseña</dt>
            <dd className={clsx('min-w-0 flex-1 break-all font-mono', secret ? 'text-slate-900' : 'tracking-widest text-slate-400')}>{secret ? secret.password : '••••••••••'}</dd>
            <button type="button" disabled={loading} onClick={toggleReveal} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50" title={secret ? 'Ocultar' : 'Mostrar'} aria-label={secret ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
              {secret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
            <button type="button" disabled={loading} onClick={copyPassword} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50" title="Copiar contraseña" aria-label="Copiar contraseña">
              {copied === 'password' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        )}
        {secret && secret.notes && (
          <div className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] whitespace-pre-wrap text-slate-600">{secret.notes}</div>
        )}
        {!secret && entry.hasNotes && <p className="text-[11px] text-slate-400">Tiene notas cifradas: se muestran al ver la contraseña.</p>}
      </dl>

      <p className="mt-auto border-t border-slate-100 pt-2 text-[10px] text-slate-400">
        {entry.passwordChangedAt ? `Contraseña actualizada el ${formatDateTime(entry.passwordChangedAt)}` : `Creado el ${formatDateTime(entry.createdAt)}`}
        {entry.createdBy ? ` · por ${entry.createdBy}` : ''}
      </p>
    </Card>
  );
}

function VaultForm({ data, entry, onClose }: { data: VaultData; entry: VaultEntry | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState(entry?.title ?? '');
  const [categoryValue, setCategoryValue] = useState(entry?.category ?? 'hosting');
  const [url, setUrl] = useState(entry?.url ?? '');
  const [username, setUsername] = useState(entry?.username ?? '');
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');
  const [visibility, setVisibility] = useState<VaultEntry['visibility']>(entry?.visibility ?? 'team');
  const [projectId, setProjectId] = useState(entry?.project ? String(entry.project.id) : '');
  const [showPassword, setShowPassword] = useState(entry === null);
  const [loadingSecret, setLoadingSecret] = useState(entry !== null && (entry.hasPassword || entry.hasNotes));

  // Al editar se descifran la contraseña y las notas actuales (queda registrado como "abrió para editar").
  useEffect(() => {
    if (!entry || !(entry.hasPassword || entry.hasNotes)) return;
    let cancelled = false;
    apiPost<VaultSecret>('vault.php', { action: 'reveal', entry_id: entry.id, purpose: 'edit' })
      .then((secret) => { if (!cancelled) { setPassword(secret.password); setNotes(secret.notes); } })
      .catch((error) => { if (!cancelled) { toast(errorMessage(error, 'No se pudo descifrar el acceso.'), 'error'); onClose(); } })
      .finally(() => { if (!cancelled) setLoadingSecret(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id]);

  const save = useMutation({
    mutationFn: () => apiPost<{ message: string }>('vault.php', {
      action: entry ? 'update' : 'create',
      entry_id: entry?.id,
      title,
      category: categoryValue,
      url,
      username,
      password,
      notes,
      visibility,
      project_id: projectId,
    }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['vault'] });
      toast(result.message);
      onClose();
    },
    onError: (error) => toast(errorMessage(error, 'No se pudo guardar el acceso.'), 'error'),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!loadingSecret) save.mutate();
  };

  const visibilityOptions = useMemo(() => Object.entries(data.visibilities).filter(([key]) => key !== 'managers' || data.canRestrictToManagers || entry?.visibility === 'managers'), [data, entry]);
  const fieldClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15';

  return (
    <ModalShell title={entry ? 'Editar acceso' : 'Nuevo acceso'} subtitle="La contraseña y las notas se guardan cifradas." onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4 p-6" autoComplete="off">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <div>
            <FieldLabel>Nombre</FieldLabel>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} required autoFocus maxLength={150} placeholder="Ej: Hostinger · Cliente Acme" />
          </div>
          <div>
            <FieldLabel>Categoría</FieldLabel>
            <Select value={categoryValue} onChange={(event) => setCategoryValue(event.target.value)}>
              {Object.entries(data.categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          </div>
        </div>
        <div>
          <FieldLabel>Enlace de acceso</FieldLabel>
          <Input value={url} onChange={(event) => setUrl(event.target.value)} maxLength={500} placeholder="https://hpanel.hostinger.com" inputMode="url" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel>Usuario o correo</FieldLabel>
            <Input value={username} onChange={(event) => setUsername(event.target.value)} maxLength={255} autoComplete="off" placeholder="usuario@cliente.com" />
          </div>
          <div>
            <FieldLabel>Contraseña</FieldLabel>
            <div className="flex gap-1.5">
              <Input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                disabled={loadingSecret}
                placeholder={loadingSecret ? 'Descifrando…' : ''}
                className="font-mono"
              />
              <button type="button" onClick={() => setShowPassword((value) => !value)} className="rounded-xl border border-slate-200 px-2 text-slate-500 hover:bg-slate-50" title={showPassword ? 'Ocultar' : 'Mostrar'} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
                {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button type="button" disabled={loadingSecret} onClick={() => { setPassword(generatePassword()); setShowPassword(true); }} className="rounded-xl border border-slate-200 px-2 text-slate-500 hover:bg-slate-50 disabled:opacity-50" title="Generar contraseña segura" aria-label="Generar contraseña segura">
                <Wand2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel>Proyecto (opcional)</FieldLabel>
            <Select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              <option value="">Acceso general de la agencia</option>
              {data.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              {entry?.project && !data.projects.some((item) => item.id === entry.project?.id) && <option value={entry.project.id}>{entry.project.name}</option>}
            </Select>
          </div>
          <div>
            <FieldLabel>Quién puede verlo</FieldLabel>
            <Select value={visibility} onChange={(event) => setVisibility(event.target.value as VaultEntry['visibility'])} disabled={entry !== null && entry.visibility === 'private' && !entry.isOwn}>
              {visibilityOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          </div>
        </div>
        <div>
          <FieldLabel>Notas (opcional, cifradas)</FieldLabel>
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} disabled={loadingSecret} rows={3} maxLength={20000} placeholder="Códigos de recuperación, PIN, preguntas de seguridad, 2FA…" className={fieldClass} />
        </div>
        <ModalActions onCancel={onClose}>
          <button type="submit" disabled={save.isPending || loadingSecret} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-60">
            <KeyRound className="h-3.5 w-3.5" />{save.isPending ? 'Guardando…' : 'Guardar acceso'}
          </button>
        </ModalActions>
      </form>
    </ModalShell>
  );
}

function VaultLogModal({ onClose }: { onClose: () => void }) {
  const query = useQuery({ queryKey: ['vault-log'], queryFn: () => apiGet<{ log: VaultLogEntry[] }>('vault.php', { action: 'log' }) });

  return (
    <ModalShell title="Registro de la bóveda" subtitle="Últimos 200 movimientos: quién vio, copió o modificó cada acceso." onClose={onClose} wide>
      <div className="p-6">
        {query.isLoading && <Skeleton className="h-48" />}
        {query.error && <ErrorState message={errorMessage(query.error, 'No se pudo cargar el registro.')} />}
        {query.data && query.data.log.length === 0 && <p className="text-center text-xs text-slate-400">Todavía no hay movimientos.</p>}
        {query.data && query.data.log.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {query.data.log.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 py-2 text-xs">
                <span className="text-slate-700">
                  <span className="font-semibold text-slate-900">{item.user ?? 'Usuario eliminado'}</span>{' '}
                  {(LOG_ACTIONS[item.action] ?? item.action).toLowerCase()}{' '}
                  <span className="font-medium">«{item.entryTitle}»</span>
                </span>
                <span className="flex-shrink-0 text-right text-[10px] text-slate-400">
                  {formatDateTime(item.createdAt, true)}
                  {item.ip && <span className="block">{item.ip}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModalShell>
  );
}
