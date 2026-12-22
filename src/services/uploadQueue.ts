/**
 * Cola de subidas del chat, sin React ni red para poder probarla: prepara (comprime), sube de dos en
 * dos, reintenta, se cancela y sigue viva aunque se salga de la pantalla.
 */
import type { ChatOutboxItem } from '../types/chat';
import type { Media } from './chatMedia';

export type UploadStage = 'preparing' | 'waiting' | 'uploading' | 'retrying' | 'failed' | 'done';
export interface UploadState {
  stage: UploadStage;
  /** 0–100 */
  percent: number;
  error?: string;
}
/** El archivo ya no existe o no es válido: reintentar no sirve */
export class UploadRejected extends Error {}

export interface UploadIO {
  prepare: (item: ChatOutboxItem) => Promise<string>;
  send: (item: ChatOutboxItem, uri: string, signal: AbortSignal, progress: (n: number) => void) => Promise<Media>;
  /** Borra las copias locales */
  clean: (item: ChatOutboxItem) => void;
  explain: (e: unknown) => string;
  delay: (attempt: number) => number;
  /** Terminó y ninguna pantalla lo está esperando */
  orphan: (item: ChatOutboxItem, media: Media) => Promise<void>;
}
export interface UploadOwner {
  done: (clientId: string, media: Media) => void;
  rejected: (clientId: string, error: string) => void;
}

type Entry = {
  item: ChatOutboxItem;
  state: UploadState;
  controller: AbortController;
  media?: Media;
  wake?: () => void;
  /** No sirve reintentar sin que la persona haga algo */
  final?: boolean;
};
const ATTEMPTS = 5;

function gate(limit: number) {
  let busy = 0;
  const line: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy >= limit) await new Promise<void>((go) => line.push(go));
    else busy += 1;
    try {
      return await work();
    } finally {
      // El turno pasa directo al siguiente; si no hay nadie, se libera
      const next = line.shift();
      if (next) next();
      else busy -= 1;
    }
  };
}

export function createUploads(io: UploadIO, parallel = 2) {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const preparing = gate(1);
  const sending = gate(parallel);
  let owner: UploadOwner | null = null;

  const set = (e: Entry, state: UploadState) => {
    if (e.state.stage === state.stage && e.state.percent === state.percent && e.state.error === state.error) return;
    e.state = state;
    listeners.forEach((l) => l());
  };
  const alive = (e: Entry) => !e.controller.signal.aborted && entries.get(e.item.clientId) === e;

  async function run(e: Entry) {
    const { item, controller } = e;
    const stopped = () => {
      if (!alive(e)) throw new Error('Cancelado');
    };
    try {
      set(e, { stage: 'preparing', percent: 0 });
      const uri = await preparing(async () => {
        stopped();
        return io.prepare(item);
      });
      let media: Media | undefined;
      for (let attempt = 1; !media; attempt += 1) {
        stopped();
        set(e, { stage: 'waiting', percent: 0 });
        try {
          media = await sending(async () => {
            stopped();
            set(e, { stage: 'uploading', percent: 0 });
            return io.send(item, uri, controller.signal, (n) => {
              if (alive(e)) set(e, { stage: 'uploading', percent: Math.max(e.state.percent, Math.min(99, Math.round(n))) });
            });
          });
        } catch (error) {
          stopped();
          if (error instanceof UploadRejected || attempt >= ATTEMPTS) throw error;
          set(e, { stage: 'retrying', percent: 0 });
          await new Promise<void>((next) => {
            const t = setTimeout(next, io.delay(attempt));
            e.wake = () => {
              clearTimeout(t);
              next();
            };
          });
          e.wake = undefined;
        }
      }
      stopped();
      e.media = media;
      set(e, { stage: 'done', percent: 100 });
      if (owner) owner.done(item.clientId, media);
      else await io.orphan(item, media);
    } catch (error) {
      if (!alive(e)) return;
      const text = io.explain(error);
      e.final = error instanceof UploadRejected;
      set(e, { stage: 'failed', percent: 0, error: text });
      if (e.final) owner?.rejected(item.clientId, text);
    }
  }

  const begin = (item: ChatOutboxItem) => {
    const e: Entry = { item, state: { stage: 'preparing', percent: 0 }, controller: new AbortController() };
    entries.set(item.clientId, e);
    listeners.forEach((l) => l());
    void run(e);
  };
  const drop = (clientId: string): Entry | undefined => {
    const e = entries.get(clientId);
    if (!e) return undefined;
    entries.delete(clientId);
    e.controller.abort();
    e.wake?.();
    listeners.forEach((l) => l());
    return e;
  };

  return {
    /** Empieza, o se engancha a la que ya estaba en marcha */
    start(item: ChatOutboxItem) {
      const e = entries.get(item.clientId);
      if (e?.media) owner?.done(item.clientId, e.media);
      else if (!e) begin(item);
    },
    retry(item: ChatOutboxItem) {
      const e = entries.get(item.clientId);
      if (e && e.state.stage !== 'failed' && e.state.stage !== 'done') return e.wake?.();
      drop(item.clientId);
      begin(item);
    },
    /** Se canceló o ya se confirmó: fuera la subida y las copias locales */
    drop(item: ChatOutboxItem) {
      drop(item.clientId);
      io.clean(item);
    },
    /** Volvió la red o la app: no se espera más, y lo que falló por la red se intenta otra vez */
    wake() {
      for (const e of [...entries.values()]) {
        if (e.wake) e.wake();
        else if (e.state.stage === 'failed' && !e.final) {
          drop(e.item.clientId);
          begin(e.item);
        }
      }
    },
    stopAll() {
      for (const id of [...entries.keys()]) drop(id);
    },
    setOwner(next: UploadOwner | null) {
      owner = next;
    },
    hasOwner: () => owner !== null,
    state: (clientId: string): UploadState | undefined => entries.get(clientId)?.state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}
