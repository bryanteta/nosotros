/** Reglas de la galería compartida, sin red ni React, para probarlas con Jest. */
import type { ChatMessage } from '../types/chat';
import type { GalleryKind } from './chat';
import { splitLinks } from './chatLogic';

export interface GalleryItem {
  key: string;
  message: ChatMessage;
  url?: string;
}
export type GalleryRow =
  | { kind: 'title'; key: string; label: string }
  | { kind: 'tiles'; key: string; items: GalleryItem[] }
  | { kind: 'item'; key: string; item: GalleryItem };

/** ¿Puede verse aquí? Fuera eliminados, ocultos, de una sola vez, vencidos y sin confirmar */
export function belongs(m: ChatMessage, kind: GalleryKind, hidden: ReadonlySet<string>, now: number): boolean {
  if (m.deletedAt || m.media?.once || m.status !== 'sent' || hidden.has(m.id)) return false;
  if (m.expiresAt && m.expiresAt <= now) return false;
  return kind === 'link' ? m.type === 'text' && !m.sticker : m.type === kind && !!m.media;
}

export function toItems(m: ChatMessage, kind: GalleryKind): GalleryItem[] {
  if (kind !== 'link') return [{ key: m.id, message: m }];
  const urls = splitLinks(m.body ?? '').flatMap((p) => (p.url ? [p.url] : []));
  return [...new Set(urls)].map((url, i) => ({ key: `${m.id}-${i}`, message: m, url }));
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Hoy, Ayer, Esta semana y después por mes */
export function groupLabel(ms: number, now: number): string {
  const d = new Date(ms);
  const n = new Date(now);
  const start = (back: number) => new Date(n.getFullYear(), n.getMonth(), n.getDate() - back).getTime();
  if (ms >= start(0)) return 'Hoy';
  if (ms >= start(1)) return 'Ayer';
  if (ms >= start(6)) return 'Últimos 7 días';
  const month = MONTHS[d.getMonth()].replace(/^./, (c) => c.toUpperCase());
  return d.getFullYear() === n.getFullYear() ? month : `${month} de ${d.getFullYear()}`;
}

/** Filas con títulos por fecha. columns > 1 agrupa en cuadrícula */
export function buildGallery(
  messages: ChatMessage[],
  kind: GalleryKind,
  hidden: ReadonlySet<string>,
  columns: number,
  now: number,
): GalleryRow[] {
  const rows: GalleryRow[] = [];
  let label = '';
  for (const m of messages) {
    if (!belongs(m, kind, hidden, now)) continue;
    const items = toItems(m, kind);
    if (!items.length) continue;
    const next = groupLabel(m.createdAt, now);
    if (next !== label) {
      label = next;
      rows.push({ kind: 'title', key: 't-' + next, label: next });
    }
    for (const item of items) {
      const last = rows[rows.length - 1];
      if (columns === 1) rows.push({ kind: 'item', key: item.key, item });
      else if (last.kind === 'tiles' && last.items.length < columns) last.items.push(item);
      else rows.push({ kind: 'tiles', key: 'r-' + item.key, items: [item] });
    }
  }
  return rows;
}

export const siteOf = (url: string) => /^https?:\/\/(?:www\.)?([^/?#:]+)/i.exec(url)?.[1] ?? url;
