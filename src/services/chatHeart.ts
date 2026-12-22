/** Corazón del chat: un aviso en vivo que no crea mensajes ni se guarda en ningún sitio. */
export const HEART_COOLDOWN_MS = 3_000;

/** Deja pasar una vez cada `ms`. Sirve para no enviar de más y para ignorar ráfagas recibidas. */
export function limiter(ms: number, now: () => number = () => Date.now()) {
  let last = -Infinity;
  return () => {
    const at = now();
    // Si el reloj del teléfono retrocede, no se queda bloqueado
    if (at >= last && at - last < ms) return false;
    last = at;
    return true;
  };
}

/** Lo que cada persona anuncia en el canal privado mientras tiene el chat abierto */
export interface RoomPeer {
  spark?: unknown;
  heart?: unknown;
}
export const allowsHeart = (peers: RoomPeer[]) => peers.some((p) => p.heart === true);
