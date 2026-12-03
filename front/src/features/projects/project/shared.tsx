import { X } from 'lucide-react';
import { createContext, useContext, type ReactNode } from 'react';
import clsx from 'clsx';
import { Modal } from '../../../components/feedback';
import { CleanButton, IconButton } from '../../../components/clean';
import { initials } from '../../../lib/format';
import type { ProjectDetail, ProjectInsightsData, ProjectTabsData } from '../../../types';

export type ProjectTask = ProjectDetail['tasks'][number];
export type TabKey = 'resumen' | 'tareas' | 'conversacion' | 'archivos' | 'aprobaciones' | 'actas' | 'docs' | 'finanzas';
export type TaskView = 'tablero' | 'lista' | 'cronograma' | 'checklists';

/** Permisos efectivos de la vista (en "Ver como cliente" todo queda en solo lectura). */
export interface ProjectPermissions {
  manage: boolean;
  editTasks: boolean;
  changeStatus: boolean;
  deleteTasks: boolean;
  comment: boolean;
  moderate: boolean;
  createTickets: boolean;
  changeTicketStatus: boolean;
  deleteTickets: boolean;
  uploadFiles: boolean;
  manageStructure: boolean;
  manageChecklists: boolean;
  manageMilestones: boolean;
}

export interface ProjectContextValue {
  projectId: number;
  data: ProjectDetail;
  tabs: ProjectTabsData | undefined;
  insights: ProjectInsightsData | undefined;
  /** El usuario es cliente o la agencia está usando "Ver como cliente". */
  clientView: boolean;
  preview: boolean;
  perms: ProjectPermissions;
  currentUserId: number | null;
  doneKeys: string[];
  openTask: (taskId: number) => void;
  openNewTask: () => void;
  setTaskStatus: (taskId: number, status: string) => void;
  goTo: (tab: TabKey, params?: Record<string, string>) => void;
  refresh: { project: () => void; tabs: () => void; insights: () => void; all: () => void };
}

export const ProjectContext = createContext<ProjectContextValue | null>(null);

export function useProject(): ProjectContextValue {
  const value = useContext(ProjectContext);
  if (!value) throw new Error('useProject debe usarse dentro de ProjectPage');
  return value;
}

export const KIND_DOT: Record<string, string> = { open: 'bg-slate-400', in_progress: 'bg-amber-500', done: 'bg-emerald-500' };
export const KIND_BAR: Record<string, string> = { open: 'bg-slate-400', in_progress: 'bg-amber-500', done: 'bg-emerald-500' };

// Etiquetas pastel de la línea "Limpio": fondo suave, texto del mismo tono, sin borde.
export const PRIORITY_STYLE: Record<string, string> = {
  urgente: 'bg-rose-50 text-rose-700',
  critica: 'bg-rose-50 text-rose-700',
  alta: 'bg-amber-50 text-amber-700',
  media: 'bg-brand-50 text-brand-700',
  baja: 'bg-slate-100 text-slate-600',
};

export function PriorityBadge({ priority }: { priority: string }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${PRIORITY_STYLE[priority] ?? PRIORITY_STYLE.baja}`}>{priority}</span>;
}

export function todayIso(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function daysUntil(value: string): number {
  return Math.ceil((new Date(`${value}T23:59:59`).getTime() - Date.now()) / 86400000);
}

/** Convierte "2026-11-16 22:15:03" o "2026-11-16" en Date sin depender del formato del navegador. */
export function parseDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const normalized = value.includes('T') ? value : value.length <= 10 ? `${value}T00:00:00` : value.replace(' ', 'T');
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value: string | null | undefined): string {
  const date = parseDateTime(value);
  if (!date) return value ?? '';
  return date.toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function relativeTime(value: string): string {
  const date = parseDateTime(value);
  if (!date) return value;
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `hace ${days} d`;
  return date.toLocaleDateString('es', { day: '2-digit', month: 'short' });
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

const AVATAR_TONES = ['bg-sky-100 text-sky-700', 'bg-violet-100 text-violet-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-700', 'bg-rose-100 text-rose-700', 'bg-teal-100 text-teal-700'];

/** Tono pastel estable para una persona (siempre el mismo para el mismo nombre). */
export function avatarTone(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function Avatar({ name, url, size = 'h-7 w-7 text-[10px]' }: { name: string; url?: string | null; size?: string }) {
  return (
    <span className={`flex flex-shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ring-2 ring-white ${url ? 'bg-slate-100' : avatarTone(name)} ${size}`} title={name}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : initials(name)}
    </span>
  );
}

export function SegmentedControl<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: string; icon?: ReactNode }>; onChange: (value: T) => void }) {
  return (
    <div className="flex items-center rounded-full bg-slate-100 p-1" role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25 ${value === option.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
        >
          {option.icon}
          <span className={option.icon ? 'hidden sm:inline' : ''}>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Modal del módulo con la cabecera de la línea "Limpio" (icono opcional + título + descripción).
 * El contenido decide su propio relleno; para formularios nuevos es preferible CleanModal.
 */
export function ModalShell({ title, subtitle, onClose, children, wide, icon }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean; icon?: ReactNode }) {
  const titleId = `project-modal-${title.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <Modal open onClose={onClose} labelledBy={titleId} panelClassName={clsx('flex max-h-[calc(100vh-2rem)] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl', wide ? 'max-w-2xl' : 'max-w-lg')}>
      <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
        {icon && <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">{icon}</span>}
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-base font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        <IconButton label="Cerrar" onClick={onClose}><X className="h-4 w-4" /></IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </Modal>
  );
}

export function FieldLabel({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <label className="mb-1.5 flex items-baseline justify-between gap-2 text-xs font-medium text-slate-700">
      <span>{children}</span>
      {hint && <span className="font-normal text-slate-400">{hint}</span>}
    </label>
  );
}

export function ModalActions({ onCancel, children }: { onCancel: () => void; children: ReactNode }) {
  return (
    <div className="mt-2 flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
      <CleanButton variant="ghost" onClick={onCancel}>Cancelar</CleanButton>
      {children}
    </div>
  );
}

/** Las APIs PHP clásicas responden 200 con success=false: lo convertimos en error. */
export async function ensureOk<T extends { success?: boolean; message?: string }>(promise: Promise<T>): Promise<T> {
  const result = await promise;
  if (result && result.success === false) throw new Error(result.message || 'No se pudo completar la acción.');
  return result;
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
