/**
 * Une llamadas simultáneas en una sola ejecución. Si se pide otra mientras una está en
 * curso, se repite una vez al terminar: la que ya empezó no ve lo que ocurrió después.
 */
export function coalesce(task: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;
  return () => {
    if (running) {
      again = true;
      return running;
    }
    const run = async () => {
      do {
        again = false;
        await task();
      } while (again);
    };
    running = run().finally(() => {
      running = null;
    });
    return running;
  };
}
