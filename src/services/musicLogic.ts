/** Cuentas de "Nuestra música", sin red ni reproductor */

export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  seconds: number;
}
export interface QueueItem {
  q: number;
  id: string;
  /** Quién la puso */
  by: string;
}
export interface MusicRoom {
  current: (Song & QueueItem) | null;
  playing: boolean;
  /** Segundo de la canción a la hora `at` (reloj de la emisora) */
  pos: number;
  at: number;
  queue: QueueItem[];
  loading: boolean;
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
type Raw = Record<string, unknown>;

export function parseSong(v: unknown): Song | null {
  const s = v as Raw | null;
  if (!s || typeof s !== 'object' || !text(s.id)) return null;
  return { id: text(s.id), title: text(s.title) || 'Sin título', artist: text(s.artist), album: text(s.album), seconds: num(s.seconds) };
}
function parseItem(v: unknown): QueueItem | null {
  const s = v as Raw | null;
  return s && typeof s === 'object' && text(s.id) && num(s.q) ? { q: num(s.q), id: text(s.id), by: text(s.by) } : null;
}
export function parseRoom(v: unknown): MusicRoom | null {
  const r = v as Raw | null;
  if (!r || typeof r !== 'object') return null;
  const song = parseSong(r.current);
  const item = parseItem(r.current);
  return {
    current: song && item ? { ...song, ...item } : null,
    playing: r.playing === true && !!song,
    pos: num(r.pos),
    at: num(r.at),
    queue: Array.isArray(r.queue) ? r.queue.flatMap((x) => parseItem(x) ?? []) : [],
    loading: r.loading === true,
  };
}

/** Segundo en el que debería ir la canción a esa hora de la emisora */
export function positionAt(room: MusicRoom, serverNow: number): number {
  const p = room.pos + (room.playing ? Math.max(0, serverNow - room.at) / 1000 : 0);
  return room.current?.seconds ? Math.min(p, room.current.seconds) : p;
}

/** Diferencia con el reloj de la emisora: se queda con la medida que menos tardó en ir y volver */
export function createClock() {
  let samples: { rtt: number; offset: number; at: number }[] = [];
  const best = () => samples.reduce<(typeof samples)[number] | null>((b, s) => (!b || s.rtt < b.rtt ? s : b), null);
  return {
    sample(sent: number, server: number, received: number) {
      const rtt = received - sent;
      if (rtt < 0 || rtt > 10_000) return;
      samples = [...samples.filter((s) => received - s.at < 60_000), { rtt, offset: server + rtt / 2 - received, at: received }].slice(-24);
    },
    /** Aproximación mientras no hay ninguna medida */
    hint(server: number, received: number) {
      if (!samples.length) samples = [{ rtt: 5_000, offset: server - received, at: received }];
    },
    offset: () => best()?.offset ?? 0,
    reset() {
      samples = [];
    },
  };
}

export type Correction = { kind: 'none' } | { kind: 'rate'; rate: number } | { kind: 'seek' };
/**
 * Cómo volver a cuadrar (drift > 0: este teléfono va adelantado). Un poco más lento o rápido no se
 * nota; saltar deja un hueco, así que solo cuando la diferencia es grande.
 */
export function correct(drift: number, rate: number): Correction {
  const off = Math.abs(drift);
  if (off > 0.4) return { kind: 'seek' };
  // Una vez corrigiendo, sigue hasta quedar bien; si no, no persigue el ruido de la medida
  if (off < (rate === 1 ? 0.025 : 0.01)) return rate === 1 ? { kind: 'none' } : { kind: 'rate', rate: 1 };
  const step = Math.min(0.07, Math.max(0.005, Math.round(off * 140) / 200));
  const next = Math.round((drift > 0 ? 1 - step : 1 + step) * 1_000) / 1_000;
  return Math.abs(next - rate) < 0.0001 ? { kind: 'none' } : { kind: 'rate', rate: next };
}

/** ¿Alguien movió la barra desde la notificación? Un atasco de red atrasa, pero nunca salta. */
export function jumped(elapsed: number, moved: number): boolean {
  return moved < -2 || moved - elapsed > 2;
}

export function plain(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
export interface Indexed extends Song {
  key: string;
}
export function indexSongs(songs: Song[]): Indexed[] {
  return songs
    .map((s) => ({ ...s, key: plain(`${s.title} ${s.artist} ${s.album}`) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
/** Todas las palabras, en cualquier orden y sin importar acentos */
export function searchSongs(songs: Indexed[], query: string): Indexed[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return words.length ? songs.filter((s) => words.every((w) => s.key.includes(w))) : songs;
}
export function shuffled<T>(list: T[], random = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export function clockLabel(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
