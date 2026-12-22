/** Dónde se quedó leyendo el chat. Solo en memoria: al cerrar la app se abre al final, como siempre. */
const KEEP_MS = 60 * 60_000;
export interface Place {
  id: string;
  createdAt: number;
}
let saved: (Place & { chat: string; at: number }) | null = null;

export function rememberPlace(chat: string, place: Place | null, now = Date.now()) {
  if (place && !place.id.startsWith('local:')) saved = { ...place, chat, at: now };
  else if (saved?.chat === chat) saved = null;
}
export function recallPlace(chat: string, now = Date.now()): Place | null {
  if (!saved || saved.chat !== chat || now - saved.at > KEEP_MS) return null;
  return { id: saved.id, createdAt: saved.createdAt };
}
export const forgetPlace = () => {
  saved = null;
};
