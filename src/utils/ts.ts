/** Marca de tiempo inmutable (sustituye al Timestamp de Firestore en toda la app). */
export class Timestamp {
  constructor(private readonly ms: number) {}
  toDate(): Date {
    return new Date(this.ms);
  }
  toMillis(): number {
    return this.ms;
  }
}

/** ISO de Postgres → Timestamp (null si viene vacío o no es válido). */
export function ts(iso: string | null | undefined): Timestamp | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : new Timestamp(ms);
}
