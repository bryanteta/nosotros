/** Convierte errores técnicos en algo que se entienda. Nunca muestra textos en inglés del servidor. */
const NETWORK =
  /network|failed to fetch|fetch failed|abort|time(d)? ?out|unable to resolve host|failed to connect|connection|socket|econn|ssl|unknownhost|offline|unreachable/i;

export const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : String((e as { message?: unknown } | null)?.message ?? '');

export const isNetworkError = (e: unknown): boolean => NETWORK.test(messageOf(e));

const KNOWN: [RegExp, string][] = [
  [/jwt|refresh token|not authenticated|sesión interrumpida/i, 'Tu sesión terminó. Cierra la app y vuelve a abrirla.'],
  [/row-level security|permission denied|sin pareja/i, 'No tienes permiso para hacer esto. ¿Siguen vinculados?'],
  [/enospc|no space left|disk full|quota/i, 'No queda espacio suficiente. Libera un poco e inténtalo otra vez.'],
  [/payload too large|exceeded the maximum|entity too large/i, 'El archivo es demasiado grande.'],
  [/could not find the (function|table)|does not exist|schema cache/i, 'Esta función aún no está lista en el servidor.'],
];
const ENGLISH = /\b(the|of|is|was|not|with|invalid|undefined|column|relation|violates|exception|cannot|failed)\b/i;

/** Texto para mostrar. Los mensajes propios (ya en español) se conservan. */
export function friendly(e: unknown, fallback = 'Algo no salió bien. Inténtalo otra vez.'): string {
  const text = messageOf(e).trim();
  for (const [test, label] of KNOWN) if (test.test(text)) return label;
  if (isNetworkError(e)) return 'Revisa tu conexión a internet e inténtalo otra vez.';
  if (text && !ENGLISH.test(text)) return text;
  if (text) console.warn('[Nosotros] error sin traducir:', text);
  return fallback;
}
