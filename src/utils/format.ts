const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < 8; i += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

/** Quita guiones/espacios y pasa a mayúsculas: "lv-7492" → "LV7492" */
export function normalizeInviteCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** "LV7492AB" → "LV74-92AB" */
export function formatInviteCode(code: string | null | undefined): string {
  if (!code) return '----';
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function firstName(name: string | null | undefined, fallback = 'Tu pareja'): string {
  const trimmed = (name ?? '').trim();
  return trimmed ? trimmed.split(/\s+/)[0] : fallback;
}

export function inviteShareMessage(code: string): string {
  return `💞 Únete a mí en Nosotros. Mi código de pareja es ${formatInviteCode(code)}`;
}
