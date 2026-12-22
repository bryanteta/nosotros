import { STATUS_PRESETS, STATUS_TEXT_MAX, type StatusReply } from '../constants/status';

/** Estado vigente de una persona. Independiente del mood. */
export interface CoupleStatus {
  userId: string;
  /** Cambia en cada edición */
  rev: number;
  preset: string | null;
  emoji: string;
  text: string;
  hidden: boolean;
  /** Quien lo compartió pidió avisar y yo lo permito */
  announce: boolean;
  /** Hora de este teléfono, calculada con lo que falta según el servidor. null = hasta quitarlo */
  until: number | null;
}

type Row = Record<string, unknown>;

/** `asked`: hora local antes de pedirlo. Así la espera de la red nunca alarga un estado. */
export function parseStatuses(rows: unknown, asked: number): CoupleStatus[] {
  if (!Array.isArray(rows)) return [];
  return (rows as Row[]).flatMap((r) => {
    if (typeof r?.user_id !== 'string' || typeof r.emoji !== 'string' || typeof r.body !== 'string') return [];
    const left = r.left_ms === null || r.left_ms === undefined ? null : Number(r.left_ms);
    if (left !== null && !(left > 0)) return [];
    return [
      {
        userId: r.user_id,
        rev: Number(r.rev) || 0,
        preset: typeof r.preset === 'string' ? r.preset : null,
        emoji: r.emoji,
        text: r.body,
        hidden: r.hidden === true,
        announce: r.announce === true,
        until: left === null ? null : asked + left,
      },
    ];
  });
}

/** ms hasta el próximo vencimiento, o null si nada caduca */
export function nextExpiry(list: CoupleStatus[], now: number): number | null {
  const ends = list.flatMap((s) => (s.until === null ? [] : [s.until]));
  return ends.length ? Math.max(0, Math.min(...ends) - now) : null;
}

/** Solo si conserva el texto sugerido: con uno propio no se supone qué necesita */
export function presetFor(text: string): string | null {
  return STATUS_PRESETS.find((p) => p.label === text.trim())?.key ?? null;
}

export function replyFor(s: CoupleStatus): StatusReply | null {
  return STATUS_PRESETS.find((p) => p.key === s.preset && p.label === s.text)?.reply ?? null;
}

export function leftLabel(until: number | null, now: number): string {
  if (until === null) return 'Hasta que lo quite';
  const min = Math.max(1, Math.ceil((until - now) / 60_000));
  if (min < 60) return `Termina en ${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `Termina en ${h} h ${min % 60} min` : `Termina en ${h} h`;
}

export function statusProblem(emoji: string, text: string): string | null {
  if (!emoji) return 'Elige un emoji.';
  const t = text.trim();
  if (!t) return 'Escribe cómo estás o elige una sugerencia.';
  if (t.length > STATUS_TEXT_MAX) return `Máximo ${STATUS_TEXT_MAX} caracteres.`;
  return null;
}

const within = (c: number, a: number, b: number) => c >= a && c <= b;
const isFlag = (c: number) => within(c, 0x1f1e6, 0x1f1ff);
const isEmojiBase = (c: number) =>
  within(c, 0x1f000, 0x1faff) || within(c, 0x2190, 0x2bff) || [0xa9, 0xae, 0x203c, 0x2049, 0x3030, 0x303d, 0x3297, 0x3299].includes(c);
const isModifier = (c: number) => c === 0xfe0f || c === 0x20e3 || within(c, 0x1f3fb, 0x1f3ff) || within(c, 0xe0020, 0xe007f);

/** Primer emoji completo de lo escrito (con tono de piel, banderas y uniones), o ''. Sin \p{…}: Hermes. */
export function firstEmoji(value: string): string {
  const cps = Array.from(value);
  const code = (i: number) => (i < cps.length ? cps[i].codePointAt(0)! : 0);
  for (let i = 0; i < cps.length; i += 1) {
    if (!isEmojiBase(code(i)) || isModifier(code(i))) continue;
    let end = i + 1;
    if (isFlag(code(i)) && isFlag(code(end))) end += 1;
    for (;;) {
      if (isModifier(code(end))) end += 1;
      else if (code(end) === 0x200d && isEmojiBase(code(end + 1))) end += 2;
      else break;
    }
    const emoji = cps.slice(i, end).join('');
    return end - i <= 16 ? emoji : '';
  }
  return '';
}
