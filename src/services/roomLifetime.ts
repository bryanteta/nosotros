// Supabase reutiliza canales con el mismo nombre hasta que termina unsubscribe.
// Esperar el cierre evita volver a suscribirse a un canal que aún está saliendo.
const closing = new Map<string, Promise<unknown>>();
export function openRoom(topic: string, open: () => () => Promise<unknown>) {
  let disposed = false;
  let close: (() => Promise<unknown>) | undefined;
  const start = () => {
    if (!disposed) close = open();
  };
  const previous = closing.get(topic);
  if (previous) void previous.then(start);
  else start();
  return () => {
    disposed = true;
    if (!close) return;
    const ending = close().catch(() => undefined);
    closing.set(topic, ending);
    void ending.then(() => {
      if (closing.get(topic) === ending) closing.delete(topic);
    });
  };
}
