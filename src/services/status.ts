import { coalesce } from './coalesce';
import { openRoom } from './roomLifetime';
import { type CoupleStatus, parseStatuses } from './statusLogic';
import { supabase } from './supabase';

export interface StatusDraft {
  preset: string | null;
  emoji: string;
  text: string;
  /** KEEP_EXPIRY = no mover el vencimiento; null = hasta quitarlo */
  minutes: number | null;
  hidden: boolean;
  announce: boolean;
}

function fail(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === 'PGRST202') throw new Error('Falta actualizar la base de datos para usar los estados.');
  if (error.code === '23514') throw new Error('Ese emoji o texto no se puede usar. Prueba con otro.');
  throw new Error(/network|fetch/i.test(error.message) ? 'Revisa tu conexión y vuelve a intentarlo.' : error.message);
}

export async function fetchStatuses(): Promise<CoupleStatus[]> {
  const asked = Date.now();
  const { data, error } = await supabase.rpc('status_get');
  fail(error);
  return parseStatuses(data, asked);
}

export async function saveStatus(d: StatusDraft): Promise<void> {
  const { error } = await supabase.rpc('status_set', {
    preset: d.preset,
    emoji: d.emoji,
    body: d.text.trim(),
    minutes: d.minutes,
    hidden: d.hidden,
    announce: d.announce,
  });
  fail(error);
}

export async function clearStatus(): Promise<void> {
  const { error } = await supabase.rpc('status_clear');
  fail(error);
}

/**
 * Realtime solo dice que algo cambió (sin emoji ni texto); el contenido se pide al servidor,
 * que decide qué sigue vigente y qué está oculto.
 */
export function watchStatuses(coupleId: string, onData: (s: CoupleStatus[]) => void): { refresh: () => Promise<void>; stop: () => void } {
  let live = true;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let failed = 0;
  const refresh = coalesce(async () => {
    clearTimeout(retry);
    try {
      const list = await fetchStatuses();
      failed = 0;
      if (live) onData(list);
    } catch {
      failed += 1;
      if (live && failed <= 4) retry = setTimeout(() => void refresh(), 3_000 * 2 ** failed);
    }
  });
  const close = openRoom('status:' + coupleId, () => {
    const channel = supabase
      .channel('status:' + coupleId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'couple_status', filter: 'couple_id=eq.' + coupleId },
        () => void refresh(),
      )
      // También al reconectar: hay que pedir lo que se perdió
      .subscribe((state) => state === 'SUBSCRIBED' && void refresh());
    return () => supabase.removeChannel(channel);
  });
  void refresh();
  return {
    refresh,
    stop: () => {
      live = false;
      clearTimeout(retry);
      close();
    },
  };
}
