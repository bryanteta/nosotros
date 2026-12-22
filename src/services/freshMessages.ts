/**
 * Mensajes recién enviados o recibidos en vivo: solo esos se animan, una vez. Al recorrer el
 * historial la lista vuelve a montar las burbujas y sin esto cada una repetiría su entrada.
 */
const FRESH_MS = 2_500;
const fresh = new Map<string, number>();

export function markFresh(clientId: string, now = Date.now()) {
  for (const [id, at] of fresh) if (now - at > FRESH_MS) fresh.delete(id);
  fresh.set(clientId, now);
}

/** true solo la primera vez y solo si acaba de llegar */
export function takeFresh(clientId: string, now = Date.now()): boolean {
  const at = fresh.get(clientId);
  fresh.delete(clientId);
  return at !== undefined && now - at <= FRESH_MS;
}
