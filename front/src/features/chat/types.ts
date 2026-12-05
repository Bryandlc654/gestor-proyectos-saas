export type ChannelType = 'public' | 'private' | 'project' | 'dm';

export interface ChatChannel {
  id: number;
  type: ChannelType;
  name: string | null;
  description: string | null;
  projectId: number | null;
  projectName: string | null;
  projectColor: string | null;
  dmUserId: number | null;
  dmUserName: string | null;
  createdBy: number | null;
  isMember: boolean;
  muted: boolean;
  unread: number;
  lastMessageAt: string | null;
}

export interface ChatPerson {
  id: number;
  name: string;
  role: string;
}

export interface ChatMember extends ChatPerson {
  isOwner: boolean;
}

export interface ChatBootstrap {
  me: { id: number; name: string };
  channels: ChatChannel[];
  staff: ChatPerson[];
  isAdmin: boolean;
  realtime: boolean;
}

export interface ChatAttachment {
  id: number;
  name: string;
  size: number;
  mime: string;
  isImage: boolean;
  canPreview: boolean;
  /** Se entrega por la API, que comprueba el acceso al canal */
  url: string;
}

export interface ChatMessage {
  id: number;
  userId: number | null;
  userName: string;
  /** HTML ya saneado por el servidor */
  html: string;
  createdAt: string;
  editedAt: string | null;
  attachments: ChatAttachment[];
}

export interface ChatChannelDetail {
  id: number;
  type: ChannelType;
  title: string;
  description: string | null;
  projectId: number | null;
  access: 'read' | 'write';
  isMember: boolean;
  canManage: boolean;
  members: ChatMember[];
}

export interface ChatMessagesResponse {
  channel: ChatChannelDetail;
  messages: ChatMessage[];
  hasMore: boolean;
}

/** Nombre visible de un canal en la lista. */
export function channelLabel(channel: ChatChannel): string {
  if (channel.type === 'project') return channel.projectName ?? 'Proyecto';
  if (channel.type === 'dm') return channel.dmUserName ?? 'Conversación';
  return channel.name ?? 'Canal';
}

const timeFormat = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
const dayFormat = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });
const fullFormat = new Intl.DateTimeFormat('es', { dateStyle: 'full', timeStyle: 'short' });

export function messageTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}

export function messageFullDate(iso: string): string {
  return fullFormat.format(new Date(iso));
}

/** "Hoy", "Ayer" o la fecha, para separar los mensajes por día. */
export function dayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(date)) / 86_400_000);
  if (diffDays === 0) return 'Hoy';
  if (diffDays === 1) return 'Ayer';
  const label = dayFormat.format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Mismas reglas que App\Upload\AttachmentStorage (50 MB y extensiones permitidas)
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILES_PER_MESSAGE = 10;
const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'key', 'pages', 'numbers',
  'txt', 'csv', 'md', 'rtf', 'json', 'xml',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'tif', 'tiff', 'bmp',
  'zip', 'rar', '7z', 'tar', 'gz',
  'mp3', 'wav', 'm4a', 'ogg', 'aac', 'mp4', 'mov', 'webm', 'avi', 'mkv', 'm4v',
  'fig', 'psd', 'ai', 'sketch', 'xd', 'eps', 'indd',
]);

/** Motivo por el que no se puede adjuntar el archivo, o null si vale. */
export function attachmentError(file: File): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_EXTENSIONS.has(extension)) return `"${file.name}": tipo de archivo no permitido.`;
  if (file.size > MAX_FILE_BYTES) return `"${file.name}" supera el límite de 50 MB.`;
  return null;
}
