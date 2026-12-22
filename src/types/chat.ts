/** Tipos del chat privado de pareja. Las fechas van en milisegundos (UTC). */

export type ChatMessageType = 'text' | 'image' | 'video' | 'voice';

/**
 * Estado local de un mensaje propio:
 * - pending: guardado en el teléfono, esperando conexión
 * - sending: enviándose ahora
 * - sent: confirmado por el servidor
 * - failed: el servidor lo rechazó (se puede reintentar)
 * "Entregado" y "Leído" no se guardan aquí: salen de chat_read_state de la pareja.
 */
export type ChatLocalStatus = 'pending' | 'sending' | 'sent' | 'failed';

export type ChatDisplayStatus = ChatLocalStatus | 'delivered' | 'read';

export const CHAT_REACTIONS = ['❤️', '😂', '😍', '🥺', '😘', '😢', '🔥', '👍'] as const;
export type ChatReaction = (typeof CHAT_REACTIONS)[number];

export const CHAT_MAX_LENGTH = 2000;
export const CHAT_PAGE_SIZE = 50;
export const CHAT_EDIT_WINDOW_MS = 15 * 60_000;

export interface ChatMessage {
  /** id del servidor; para mensajes aún no confirmados es `local:<clientId>` */
  id: string;
  clientId: string;
  coupleId: string;
  senderId: string;
  type: ChatMessageType;
  sticker?: string;
  media?: import('../services/chatMedia').Media;
  body: string | null;
  replyToId: string | null;
  createdAt: number;
  openedAt?: number | null;
  expiresAt?: number | null;
  editedAt: number | null;
  deletedAt: number | null;
  status: ChatLocalStatus;
  error?: string;
  /** Foto o video mío que todavía no se confirma */
  upload?: UploadSpec;
}

/** Archivo elegido que hay que preparar y subir antes de enviar su mensaje */
export interface UploadSpec {
  uri: string;
  type: 'image' | 'video';
  duration?: number;
  width?: number;
  /** Compresión de fotos: ancho máximo y calidad */
  maxWidth?: number;
  compress?: number;
  once: boolean;
  /** Elegidos juntos: se envían en el orden elegido */
  batch?: string;
}

/** Mensaje en la cola de salida (se guarda en el teléfono hasta confirmarse). */
export interface ChatOutboxItem {
  clientId: string;
  coupleId: string;
  senderId: string;
  body: string;
  replyToId: string | null;
  createdAt: number;
  attempts: number;
  sticker?: string;
  media?: import('../services/chatMedia').Media;
  upload?: UploadSpec;
  error?: string;
  /** true cuando el servidor lo rechazó por un motivo que no se arregla reintentando solo */
  failed?: boolean;
}

export interface ChatReadState {
  userId: string;
  lastReadAt: number;
  lastDeliveredAt: number;
}

export interface ChatPreferences {
  notify: boolean;
  showPreview: boolean;
  sound: boolean;
  vibrate: boolean;
  /** ms; Infinity = silenciado indefinidamente; null = sin silenciar */
  mutedUntil: number | null;
  /** Compartir cuándo leo y reproduzco (lo aplica el servidor) */
  shareReceipts: boolean;
  /** Avisarme cuando mi pareja comparte un estado */
  statusNotify: boolean;
}

export const DEFAULT_CHAT_PREFERENCES: ChatPreferences = {
  notify: true,
  showPreview: false,
  sound: true,
  vibrate: true,
  mutedUntil: null,
  shareReceipts: true,
  statusNotify: true,
};

/** reacciones[messageId][userId] = emoji */
export type ChatReactionsMap = Record<string, Record<string, string>>;
