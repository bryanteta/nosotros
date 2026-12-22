import type { ChatDisplayStatus, ChatMessage } from '../types/chat';
import { formatLongDate, formatTime } from '../utils/date';

/** Horas del servidor. Solo están las que se registraron: nunca se calculan ni se estiman. */
export interface MessageInfo {
  deliveredAt?: number;
  readAt?: number;
  openedAt?: number;
  /** false: la pareja no comparte lectura ni reproducción */
  shared: boolean;
}
export interface InfoRow {
  key: 'sent' | 'delivered' | 'read' | 'opened' | 'edited';
  label: string;
  /** Hora registrada; si falta, `text` explica por qué */
  at?: number;
  text: string;
}

const when = (ms: number) => {
  const d = new Date(ms);
  return `${formatLongDate(d)}, ${formatTime(d)}`;
};
const OPENED = { image: 'Foto abierta', voice: 'Audio reproducido', video: 'Video reproducido' } as const;

export const statusLabel: Record<ChatDisplayStatus, string> = {
  pending: 'Pendiente',
  sending: 'Enviando',
  failed: 'No se envió',
  sent: 'Enviado',
  delivered: 'Entregado',
  read: 'Leído',
};

/**
 * `info`: undefined = consultando, null = no se pudo consultar.
 * "Aún no" solo se dice cuando las marcas acumulativas lo confirman.
 */
export function infoRows(m: ChatMessage, status: ChatDisplayStatus, info: MessageInfo | null | undefined): InfoRow[] {
  const row = (key: InfoRow['key'], label: string, at: number | null | undefined, otherwise: string): InfoRow =>
    at ? { key, label, at, text: when(at) } : { key, label, text: otherwise };
  if (m.status !== 'sent') return [row('sent', 'Enviado', null, 'Todavía no se ha enviado')];

  const unknown =
    info === undefined ? 'Consultando…' : info === null ? 'No disponible sin conexión' : 'Información no disponible';
  const hidden = info?.shared === false;
  const PRIVATE = 'Tu pareja no comparte esta información';
  const arrived = status === 'delivered' || status === 'read';
  const read = status === 'read';
  const rows = [
    row('sent', 'Enviado', m.createdAt, ''),
    row('delivered', 'Entregado', info?.deliveredAt, arrived ? unknown : 'Aún no'),
    row('read', 'Leído', hidden ? null : info?.readAt, hidden ? PRIVATE : read || !info ? unknown : 'Aún no'),
  ];
  if (m.media?.once) rows.push(row('opened', 'Apertura única consumida', m.openedAt, 'Aún no se ha abierto'));
  else if (m.media && m.type !== 'text')
    rows.push(
      row(
        'opened',
        OPENED[m.type],
        hidden ? null : info?.openedAt,
        // Leído pero sin evento: puede haberse abierto antes de que existiera el registro
        hidden ? PRIVATE : info && !read ? 'Aún no' : info ? 'Sin registro' : unknown,
      ),
    );
  if (m.editedAt) rows.push(row('edited', 'Editado', m.editedAt, ''));
  return rows;
}
