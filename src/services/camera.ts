/**
 * "En vivo": la cámara de la computadora de casa (carpeta emisora/). Desde la app solo se mira; se enciende y se
 * apaga desde el bot. La emisora pide la sesión de Nosotros y solo deja pasar a esta pareja.
 */
import { EMISORA } from '../config/emisora';
import { supabase } from './supabase';

export type CameraView =
  /** ready: ya hay video. live: seguido, casi sin retraso. chunks: en pedazos, por si lo seguido falla. Llevan la llave: no se guardan */
  | { kind: 'on'; ready: boolean; dark: string; problem: string; live: string; chunks: string }
  | { kind: 'off' }
  /** down: la emisora no responde. denied: no reconoce a esta pareja */
  | { kind: 'down' | 'denied' };

const WAIT_MS = 8_000;
let key: string | null = null;
let turn = 0;

/** fetch con tiempo límite; null si no hubo respuesta */
async function ask(url: string, init?: RequestInit): Promise<Response | null> {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), WAIT_MS);
  try {
    return await fetch(url, { ...init, signal: control.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function enter(): Promise<'ok' | 'down' | 'denied'> {
  const mine = turn;
  const token = await supabase.auth.getSession().then((r) => r.data.session?.access_token, () => undefined);
  if (!token) return 'down';
  const r = await ask(`${EMISORA.url}/entrar`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  if (r?.status === 403) return 'denied';
  const data = r?.ok ? ((await r.json().catch(() => null)) as { key?: unknown } | null) : null;
  // Se cerró la sesión mientras respondía
  if (mine !== turn || typeof data?.key !== 'string') return 'down';
  key = data.key;
  return 'ok';
}

export async function lookCamera(): Promise<CameraView> {
  if (!EMISORA.url) return { kind: 'down' };
  for (let i = 0; i < 2; i += 1) {
    if (!key) {
      const entry = await enter();
      if (entry !== 'ok') return { kind: entry };
    }
    const k = key;
    const r = await ask(`${EMISORA.url}/camara/estado?k=${k}`);
    if (r?.status === 401) {
      // La emisora se reinició: se entra otra vez
      if (key === k) key = null;
      continue;
    }
    const s = r?.ok ? ((await r.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!s || !k) return { kind: 'down' };
    if (s.on !== true) return { kind: 'off' };
    const words = (v: unknown) => (typeof v === 'string' ? v : '');
    const link = (file: string) => `${EMISORA.url}/camara/${file}?k=${k}`;
    return { kind: 'on', ready: s.ready === true, dark: words(s.dark), problem: words(s.problem), live: link('vivo.ts'), chunks: link('vivo.m3u8') };
  }
  return { kind: 'down' };
}

/** Qué hacer según los segundos recibidos que faltan por mostrar: un corte de red deja el video atrasado */
export function catchUp(behind: number): number | 'restart' {
  if (behind > 6) return 'restart';
  return behind > 2 ? 1.25 : behind > 1 ? 1.1 : 1;
}

/** Al cerrar sesión */
export function clearCamera() {
  turn += 1;
  key = null;
}
