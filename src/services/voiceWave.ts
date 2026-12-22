/** Ondas de las notas de voz: 40 niveles de 0 a 15 en una cadena corta que viaja con el mensaje. */
export const BARS = 40;
const FLOOR_DB = -50;

/** Volumen del micrófono (dB) a un nivel entre 0 y 1 */
export const level = (db: number | undefined) =>
  db == null || !Number.isFinite(db) ? 0 : Math.max(0, Math.min(1, 1 - db / FLOOR_DB));

/** Resume cualquier duración en BARS picos, ajustados al más alto para que un audio bajo también se vea */
export function encodeWave(levels: number[]): string | undefined {
  if (!levels.length) return undefined;
  const peaks = Array.from({ length: BARS }, (_, i) => {
    const from = Math.floor((i * levels.length) / BARS);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / BARS));
    return Math.max(...levels.slice(from, to));
  });
  const top = Math.max(0.2, ...peaks);
  return peaks.map((p) => Math.round((p / top) * 15).toString(16)).join('');
}

/** Lo que llega del servidor no se da por bueno: si no tiene la forma esperada, se ignora */
export const parseWave = (v: unknown) =>
  typeof v === 'string' && v.length === BARS && /^[0-9a-f]+$/.test(v) ? v : undefined;

/** Los audios anteriores no traen ondas: se dibuja un patrón neutro y regular, no su sonido real */
const NEUTRAL = Array.from({ length: BARS }, (_, i) => 0.28 + 0.14 * Math.abs(Math.sin(i * 0.8)));
export const waveLevels = (wave?: string) => (wave ? [...wave].map((c) => parseInt(c, 16) / 15) : NEUTRAL);

/** Un solo trazo SVG con todas las barras */
export function wavePath(levels: number[], width: number, height: number): string {
  const step = width / levels.length;
  return levels
    .map((l, i) => {
      const half = Math.max(0.6, (l * (height - 4)) / 2);
      const x = ((i + 0.5) * step).toFixed(1);
      return `M${x} ${(height / 2 - half).toFixed(1)}V${(height / 2 + half).toFixed(1)}`;
    })
    .join('');
}

// ─── Gesto ───────────────────────────────────────────────────────────────────
export const CANCEL_PX = 90;
export const LOCK_PX = 70;
export const MIN_SECONDS = 0.7;
export const MAX_SECONDS = 300;

/** Qué hace el dedo mientras se mantiene pulsado. Gana el eje con más recorrido. */
export function dragAction(dx: number, dy: number): 'cancel' | 'lock' | null {
  if (-dx >= CANCEL_PX && -dx > Math.abs(dy)) return 'cancel';
  if (-dy >= LOCK_PX && -dy > Math.abs(dx)) return 'lock';
  return null;
}
