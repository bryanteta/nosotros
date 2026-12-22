/** Reglas puras del límite de la caché (sin disco ni red), para probarlas con Jest. */
export interface CacheEntry {
  size: number;
  /** último uso, en ms */
  at: number;
}

export function totalSize(entries: Iterable<CacheEntry>): number {
  let sum = 0;
  for (const e of entries) sum += e.size;
  return sum;
}

/**
 * Archivos que hay que borrar, del menos usado al más reciente, si se pasó del límite.
 * Baja hasta el 90 % para no estar borrando con cada foto nueva. `keep` nunca se borra.
 */
export function toEvict(entries: Map<string, CacheEntry>, limit: number, keep?: string): string[] {
  let total = totalSize(entries.values());
  if (total <= limit) return [];
  const out: string[] = [];
  for (const [name, e] of [...entries].sort((a, b) => a[1].at - b[1].at)) {
    if (total <= limit * 0.9) break;
    if (name === keep) continue;
    out.push(name);
    total -= e.size;
  }
  return out;
}
