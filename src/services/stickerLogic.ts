import { AVATARS } from '../constants/avatars';
import type { MoodKey } from '../types';

export interface Sticker {
  id: string;
  pack: string;
  label: string;
  color: string;
  animated: boolean;
  path?: string;
  creator?: string;
  avatar?: string;
  mood?: MoodKey;
  emoji?: string;
}
const packs = [
  ['Amor', 'in_love', '💘 Te amo', '💋 Besito', '🫂 Abrázame', '🥹 Te extraño', '🫶 Mi vida', '🌙 Sueña conmigo'],
  [
    'Risas',
    'excited',
    '😂 ¡No puedo!',
    '😜 Era broma',
    '🤭 Yo no fui',
    '🙃 Todo bien',
    '🍕 ¿Comemos?',
    '😴 Cinco minutos',
  ],
  [
    'Chispa',
    'in_love',
    '🔥 ¿Y si…?',
    '😏 Tú sabes',
    '🫦 Ven aquí',
    '🌶️ Qué peligro',
    '🤫 Tú y yo',
    '😚 Otro beso',
  ],
] as const;
export const palette = ['#FFFFFF', '#FFE380', '#FFB7CF', '#94F5E0', '#CFC2FF'];
export const builtins: Sticker[] = packs.flatMap(([pack, , ...lines], p) =>
  lines.map((line, i) => {
    const [emoji, ...words] = line.split(' ');
    return {
      id: 's' + p + '-' + i,
      pack,
      label: words.join(' '),
      color: palette[(i + p) % 5],
      animated: true,
      emoji,
    };
  }),
);
const moods: [MoodKey, string, string][] = [
  ['in_love', 'Me encantas', '💕'],
  ['happy', '¡Sí!', '✨'],
  ['excited', '¡Vamos!', '🎉'],
  ['hungry', 'Tengo hambre', '🍔'],
  ['tired', 'A dormir', '💤'],
  ['sad', 'Mimos, porfa', '🥺'],
];
for (const a of AVATARS)
  moods.forEach(([mood, label, emoji], i) =>
    builtins.push({
      id: 'a-' + a.id + '-' + i,
      pack: 'Avatares',
      label,
      emoji,
      avatar: a.id,
      mood,
      color: palette[i % 5],
      animated: true,
    }),
  );
export function recent(ids: string[], id: string) {
  return [id, ...ids.filter((v) => v !== id)].slice(0, 24);
}
export function canMakeSticker(m: {
  type: string;
  status: string;
  media?: { once?: boolean };
  deletedAt?: number | null;
  expiresAt?: number | null;
}) {
  return m.status === 'sent' && m.type === 'image' && !!m.media && !m.media.once && !m.deletedAt && !m.expiresAt;
}
// Elimina únicamente píxeles conectados a un borde y cercanos al color de una esquina.
export function cutout(pixels: Uint8Array, w: number, h: number, tolerance = 48) {
  const out = pixels.slice();
  const queue = new Int32Array(w * h);
  const corners = [0, w - 1, w * (h - 1), w * h - 1];
  for (const corner of corners) {
    const base = corner * 4;
    if (!pixels[base + 3]) continue;
    let start = 0,
      end = 0;
    function add(i: number) {
      const k = 4 * i;
      if (!out[k + 3]) return;
      if (
        Math.abs(pixels[k] - pixels[base]) > tolerance ||
        Math.abs(pixels[k + 1] - pixels[base + 1]) > tolerance ||
        Math.abs(pixels[k + 2] - pixels[base + 2]) > tolerance
      )
        return;
      out[k + 3] = 0;
      queue[end++] = i;
    }
    for (let x = 0; x < w; x++) {
      add(x);
      add(w * (h - 1) + x);
    }
    for (let y = 0; y < h; y++) {
      add(y * w);
      add(y * w + w - 1);
    }
    while (start < end) {
      const i = queue[start++];
      if (i % w) add(i - 1);
      if (i % w < w - 1) add(i + 1);
      if (i >= w) add(i - w);
      if (i + w < w * h) add(i + w);
    }
  }
  return out;
}
