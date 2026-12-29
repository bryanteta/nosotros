/**
 * Copia de fotos, videos y audios en la emisora (carpeta emisora/, copia.cjs). Es un atajo, nunca un
 * requisito: si no responde, no tiene el archivo o va lenta, todo sigue saliendo de la nube.
 *
 * Los mensajes temporales y de una sola vez no pasan por aquí.
 */
import * as FS from 'expo-file-system/legacy';
import { AppState } from 'react-native';
import { EMISORA } from '../config/emisora';
import { supabase } from './supabase';

const ENTER_MS = 5_000;
/** Sin recibir nada durante este tiempo se usa la nube */
const STALL_MS = 4_000;
/** Tras un fallo no se vuelve a intentar enseguida: cada intento haría esperar a quien mira el chat */
const REST_MS = 5 * 60_000;
const REFUSED_MS = 60 * 60_000;
/** Con cada entrada la emisora puede copiar lo nuevo durante una hora */
const RENEW_MS = 30 * 60_000;

let key: string | null = null;
let enteredAt = 0;
let restUntil = 0;
let entering: Promise<string | null> | null = null;
let turn = 0;

const rest = (ms: number) => {
  restUntil = Date.now() + ms;
};
const address = (path: string, k: string) => `${EMISORA.url}/copia/${path}?k=${k}`;

/** fetch con tiempo límite; null si no hubo respuesta */
async function ask(url: string, init: RequestInit): Promise<Response | null> {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), ENTER_MS);
  try {
    return await fetch(url, { ...init, signal: control.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function login(): Promise<string | null> {
  const mine = turn;
  const token = await supabase.auth.getSession().then((r) => r.data.session?.access_token, () => undefined);
  if (!token || mine !== turn) return null;
  const r = await ask(`${EMISORA.url}/entrar`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  const data = r?.ok ? ((await r.json().catch(() => null)) as { key?: unknown } | null) : null;
  // Se cerró la sesión mientras respondía
  if (mine !== turn) return null;
  if (typeof data?.key !== 'string') {
    rest(r?.status === 403 ? REFUSED_MS : REST_MS);
    return null;
  }
  key = data.key;
  enteredAt = Date.now();
  return key;
}
function enter(): Promise<string | null> {
  if (!EMISORA.url || Date.now() < restUntil) return Promise.resolve(null);
  if (key) return Promise.resolve(key);
  entering ??= login().finally(() => {
    entering = null;
  });
  return entering;
}

/** Baja el archivo de la emisora. false: hay que usar la nube */
export async function pullCopy(path: string, target: string): Promise<boolean> {
  for (let i = 0; i < 2; i += 1) {
    const k = await enter();
    if (!k) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let job: FS.DownloadResumable | undefined;
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void job?.cancelAsync().catch(() => undefined), STALL_MS);
    };
    job = FS.createDownloadResumable(address(path, k), target, {}, watch);
    watch();
    const res = await job.downloadAsync().catch(() => undefined);
    clearTimeout(timer);
    if (res?.status === 200) return true;
    if (res?.status === 401) {
      // La emisora se reinició: se entra otra vez
      if (key === k) key = null;
      continue;
    }
    if (res?.status !== 404) rest(REST_MS);
    return false;
  }
  return false;
}

/** Enlace para reproducir sin descargar, solo si la emisora ya lo tiene */
export async function copyUrl(path: string): Promise<string | null> {
  const k = await enter();
  if (!k) return null;
  const r = await ask(address(path, k), { method: 'HEAD' });
  if (r?.status === 200) return address(path, k);
  if (r?.status === 401 && key === k) key = null;
  else if (r?.status !== 404) rest(REST_MS);
  return null;
}

/** Mientras se usa la app, avisa a la emisora para que copie lo nuevo. Devuelve cómo dejar de hacerlo. */
export function keepCopy(): () => void {
  if (!EMISORA.url) return () => undefined;
  const renew = () => {
    if (AppState.currentState !== 'active' || (key && Date.now() - enteredAt < RENEW_MS)) return;
    key = null;
    void enter();
  };
  renew();
  const sub = AppState.addEventListener('change', renew);
  return () => sub.remove();
}

/** Al cerrar sesión */
export function clearCopy() {
  turn += 1;
  key = null;
  entering = null;
  enteredAt = restUntil = 0;
}
