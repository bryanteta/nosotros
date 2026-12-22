import type { Activity } from './chatPresence';

/**
 * Avisa de que estoy escribiendo sin mandar un evento por tecla: uno al empezar, otro cada
 * `every` mientras sigo y uno al parar. Solo recibe si hay texto; nunca el texto.
 */
export function createTyping(send: (a: Activity | null) => void, every = 2_500, idle = 3_000) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    if (!last) return;
    last = 0;
    send(null);
  };
  return {
    stop,
    change(hasText: boolean, reply: boolean) {
      if (!hasText) return stop();
      const now = Date.now();
      if (now - last > every) {
        last = now;
        send(reply ? 'reply' : 'typing');
      }
      clearTimeout(timer);
      timer = setTimeout(stop, idle);
    },
  };
}
