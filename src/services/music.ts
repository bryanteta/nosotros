/**
 * "Nuestra música": los dos escuchan lo mismo a la vez. La emisora (carpeta emisora/) manda: dice qué
 * suena y desde qué hora; cada teléfono se ajusta a esa hora con su propio reproductor.
 *
 * Con la pantalla apagada Android congela los temporizadores de JavaScript, pero siguen llegando los
 * mensajes de la emisora y los avisos del reproductor. Por eso todo lo importante (reconectar, medir
 * el reloj, cuadrar) se revisa en pump(), que se llama desde esos avisos.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { type AudioPlayer, type AudioStatus, createAudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';
import { useSyncExternalStore } from 'react';
import { EMISORA } from '../config/emisora';
import { isAudioBusy, setMusicMode, watchAudioBusy } from './audioMode';
import { clearSongs, fetchSong, localSong } from './musicFiles';
import { correct, createClock, type Indexed, indexSongs, jumped, type MusicRoom, parseRoom, parseSong, positionAt } from './musicLogic';
import { onBackOnline } from './network';
import { supabase } from './supabase';

export interface MusicState {
  /** denied: la emisora no reconoce a esta pareja */
  link: 'off' | 'connecting' | 'on' | 'lost' | 'denied';
  /** Este teléfono está sonando con la sala (aunque esté en pausa) */
  joined: boolean;
  room: MusicRoom | null;
  /** uid de quienes escuchan */
  people: string[];
  songs: Indexed[] | null;
  songsFailed: boolean;
  /** Espera a que termine una nota de voz */
  held: boolean;
  /** ms que este teléfono se adelanta, para compensar audífonos con retraso */
  nudge: number;
}
export const musicAvailable = () => EMISORA.url !== '';

const NUDGE_KEY = 'nosotros.musica.ajuste';
export const NUDGE_MAX = 500;
const TICK_MS = 250;
/** Tras una orden propia, los avisos del reproductor no se toman como un toque en la notificación */
const OWN_MS = 1_500;
const SILENCE_MS = 45_000;
const CONNECT_MS = 12_000;

const EMPTY: MusicState = { link: 'off', joined: false, room: null, people: [], songs: null, songsFailed: false, held: false, nudge: 0 };
let state = EMPTY;
const listeners = new Set<() => void>();
function set(part: Partial<MusicState>) {
  state = { ...state, ...part };
  listeners.forEach((l) => l());
}

// ─── Conexión ────────────────────────────────────────────────────────────────
const clock = createClock();
const serverNow = () => Date.now() + clock.offset();
let socket: WebSocket | null = null;
let key: string | null = null;
let rev = '';
let viewers = 0;
let turn = 0;
let failed = 0;
let nextTry = 0;
let startedAt = 0;
let heardAt = 0;
let pingedAt = 0;
let pending: { t: 'play' | 'pause'; at: number } | null = null;

const active = () => AppState.currentState !== 'background';
const wanted = () => musicAvailable() && (state.joined || (viewers > 0 && active()));
const say = (o: object) => {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(o));
  return true;
};
function ping(times: number) {
  pingedAt = Date.now();
  for (let i = 0; i < times; i += 1) say({ t: 'ping', c: Date.now() });
}

function drop(link: MusicState['link']) {
  turn += 1;
  const old = socket;
  socket = null;
  startedAt = 0;
  if (old) {
    old.onopen = old.onmessage = old.onclose = old.onerror = null;
    old.close();
  }
  if (state.link !== link) set({ link });
}
function retryLater() {
  failed += 1;
  nextTry = Date.now() + Math.min(30_000, 500 * 2 ** Math.min(failed, 6));
  drop(wanted() ? 'lost' : 'off');
}

async function connect() {
  turn += 1;
  const mine = turn;
  startedAt = Date.now();
  if (state.link !== 'lost') set({ link: 'connecting' });
  let hello: object;
  if (key) hello = { t: 'hello', key };
  else {
    const token = await supabase.auth.getSession().then((r) => r.data.session?.access_token, () => undefined);
    if (mine !== turn) return;
    if (!token) return retryLater();
    hello = { t: 'hello', token };
  }
  const ws = new WebSocket(EMISORA.url.replace(/^http/, 'ws') + '/sala');
  socket = ws;
  ws.onopen = () => ws.send(JSON.stringify({ ...hello, listening: state.joined, lag: cueLag() }));
  ws.onmessage = (e) => {
    if (mine === turn) receive(String(e.data));
  };
  ws.onclose = (e) => {
    if (mine !== turn) return;
    if (e.code === 4401) {
      // La emisora se reinició o la llave venció: se entra otra vez con la sesión
      key = null;
      drop('lost');
      nextTry = 0;
      return pump();
    }
    if (e.code === 4403) return drop('denied');
    retryLater();
  };
}

function receive(raw: string) {
  heardAt = Date.now();
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw);
  } catch {
    return;
  }
  if (m.t === 'pong') {
    clock.sample(Number(m.c), Number(m.s), heardAt);
    return rescue();
  }
  if (m.t === 'welcome') {
    key = String(m.key);
    failed = 0;
    startedAt = 0;
    clock.reset();
    set({ link: 'on' });
    ping(8);
    if (pending && heardAt - pending.at < 60_000) say({ t: pending.t });
    pending = null;
    if (m.rev !== rev || !state.songs) void loadSongs();
  } else if (m.t === 'library') {
    if (m.rev !== rev) void loadSongs();
  } else if (m.t === 'room') {
    clock.hint(Number(m.s), heardAt);
    const room = parseRoom(m.room);
    if (!room) return;
    set({ room, people: Array.isArray(m.listening) ? m.listening.map(String) : [] });
    follow(m.why === 'start');
  } else rescue();
  pump();
}

/** Revisión barata y frecuente: conexión, reloj y sincronía */
function pump() {
  const t = Date.now();
  if (!wanted()) {
    if (socket || startedAt || (state.link !== 'off' && state.link !== 'denied')) drop('off');
    return;
  }
  if (state.link === 'denied') return;
  if (state.link === 'on') {
    if (t - heardAt > SILENCE_MS) return retryLater();
    if (t - pingedAt > 10_000) ping(4);
  } else if (startedAt) {
    if (t - startedAt > CONNECT_MS) retryLater();
  } else if (t >= nextTry) void connect();
}

let loading = 0;
export async function loadSongs(): Promise<void> {
  if (!key) return;
  loading += 1;
  const mine = loading;
  set({ songsFailed: false });
  try {
    const r = await fetch(`${EMISORA.url}/canciones?k=${key}`);
    if (!r.ok) throw new Error(String(r.status));
    const data = (await r.json()) as { rev?: string; songs?: unknown[] };
    if (mine !== loading) return;
    rev = String(data.rev);
    set({ songs: indexSongs((data.songs ?? []).flatMap((s) => parseSong(s) ?? [])) });
  } catch {
    if (mine === loading) set({ songsFailed: true });
  }
}
export const coverUrl = (id: string) => (key ? `${EMISORA.url}/portada/${id}?k=${key}` : null);
const audioUrl = (id: string) => `${EMISORA.url}/audio/${id}?k=${key}`;

// ─── Reproductor ─────────────────────────────────────────────────────────────
let player: AudioPlayer | null = null;
let subscription: { remove(): void } | undefined;
let loaded: number | null = null;
let loadedAt = 0;
let ownAt = 0;
let seekAt = 0;
let rate = 1;
/** Lo que tarda en oírse tras pedir un salto o el inicio, aprendido en este teléfono */
let seekLag = 0.05;
let startLag = 0.2;
/** Con la pantalla apagada se suma lo que tarda el aviso en llegar: la emisora lo manda así de antes */
let lateLag = 0.25;
const cueLag = () => Math.round(lateLag * 1000);
/** Qué se está midiendo. late: arrancó con el aviso de la emisora */
let measuring: 'seek' | 'start' | 'late' | null = null;
let last: { pos: number; at: number } | null = null;
let startTimer: ReturnType<typeof setTimeout> | undefined;

const target = (room: MusicRoom) => positionAt(room, serverNow() + state.nudge);
function setRate(next: number) {
  if (!player || rate === next) return;
  rate = next;
  player.setPlaybackRate(next);
}
function own() {
  ownAt = Date.now();
  last = null;
}
function seek(to: number) {
  own();
  seekAt = Date.now();
  void player?.seekTo(Math.max(0, to)).catch(() => undefined);
}
function info(room: MusicRoom) {
  const c = room.current;
  return { title: c?.title ?? 'Nuestra música', artist: c?.artist || 'Nosotros', artworkUrl: (c && coverUrl(c.id)) || undefined };
}

function begin() {
  const room = state.room;
  clearTimeout(startTimer);
  if (!player || !room?.playing || state.held || !state.joined || loaded !== room.current?.q) return;
  if (player.playing) return;
  const late = target(room) - player.currentTime;
  // Recién empezada: se deja correr y se alcanza sin que se note
  const jump = Math.abs(late) > 0.4;
  if (jump) seek(target(room) + seekLag);
  own();
  seekAt = Date.now();
  measuring = jump ? 'seek' : active() ? 'start' : 'late';
  setRate(1);
  player.play();
}

/** Lleva el reproductor a lo que dice la sala */
function follow(cue = false) {
  const room = state.room;
  if (!player || !room || !state.joined) return;
  clearTimeout(startTimer);
  const c = room.current;
  if (!c || state.held || room.loading) {
    own();
    player.pause();
    if (!c) loaded = null;
    return;
  }
  if (loaded !== c.q) {
    own();
    player.pause();
    player.replace({ uri: localSong(c.id) ?? audioUrl(c.id) });
    loaded = c.q;
    loadedAt = Date.now();
    rate = 1;
    player.setPlaybackRate(rate);
    player.updateLockScreenMetadata(info(room));
  }
  const next = room.queue[0];
  if (next && key) void fetchSong(next.id, audioUrl(next.id));
  if (!room.playing) {
    own();
    player.pause();
    if (Math.abs(player.currentTime - room.pos) > 0.05) seek(room.pos);
    return;
  }
  const wait = room.at - serverNow() - state.nudge;
  if (wait > 20 && !(cue && !active() && wait < 600)) {
    // Todavía no es la hora: quedarse listo en el punto exacto. Con la pantalla apagada este
    // temporizador no corre; la emisora vuelve a avisar un poco antes de la hora (cue).
    own();
    player.pause();
    if (Math.abs(player.currentTime - room.pos) > 0.02) seek(room.pos);
    startTimer = setTimeout(begin, Math.max(0, wait - startLag * 1000));
    if (cue) ping(1);
    return;
  }
  if (!player.playing) begin();
  else sync();
}

/** Debería estar sonando y no arrancó: se perdió el aviso, o el temporizador quedó congelado */
function rescue() {
  const room = state.room;
  if (!player || player.playing || !room?.playing || serverNow() < room.at + 150) return;
  if (Date.now() - ownAt > 100 && player.currentStatus.playbackState === 'ready') begin();
}

function sync() {
  const room = state.room;
  const t = Date.now();
  if (!player || !room?.playing || !player.playing || state.held || loaded !== room.current?.q) return;
  if (t - seekAt < (measuring ? 500 : 250)) return;
  const drift = player.currentTime - target(room);
  if (measuring) {
    // Aprende cuánto tarda este teléfono, para acertar a la próxima
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
    if (Math.abs(drift) < 1) {
      if (measuring === 'seek') seekLag = clamp(seekLag - drift * 0.6, 0.6);
      else if (measuring === 'start') startLag = clamp(startLag - drift * 0.4, 0.4);
      else {
        lateLag = clamp(lateLag - drift * 0.4, 0.4);
        say({ t: 'lag', ms: cueLag() });
      }
    }
    measuring = null;
  }
  const c = correct(drift, rate);
  if (c.kind === 'rate') setRate(c.rate);
  else if (c.kind === 'seek' && t - seekAt > 1_500) {
    setRate(1);
    measuring = 'seek';
    seek(target(room) + seekLag);
  }
}

/** Botones de la notificación, audífonos o una llamada: lo que pase aquí les pasa a los dos */
function command(t: 'play' | 'pause') {
  own();
  if (!say({ t })) pending = { t, at: Date.now() };
}
function onStatus(s: AudioStatus) {
  pump();
  const room = state.room;
  const t = Date.now();
  if (!player || !room?.current || state.held || loaded !== room.current.q) return;
  if (s.playbackState === 'idle') {
    // Se cortó la descarga: se vuelve a cargar
    if (t - loadedAt > 3_000 && state.link === 'on') {
      loaded = null;
      follow();
    }
    return;
  }
  const mine = t - ownAt < OWN_MS;
  if (s.playing) {
    const pos = s.currentTime;
    if (!mine && last && jumped((t - last.at) / 1000, pos - last.pos)) {
      own();
      say({ t: 'seek', pos });
      return;
    }
    last = { pos, at: t };
    if (!room.playing && !room.loading && !mine) return command('play');
    return sync();
  }
  last = null;
  if (s.playbackState === 'ready' && room.playing && !mine && serverNow() > room.at + OWN_MS) command('pause');
}

function openPlayer() {
  if (player) return;
  player = createAudioPlayer(null, { updateInterval: TICK_MS });
  loaded = null;
  rate = 1;
  subscription = player.addListener('playbackStatusUpdate', onStatus);
  player.setActiveForLockScreen(true, state.room ? info(state.room) : { title: 'Nuestra música', artist: 'Nosotros' });
}
function closePlayer() {
  clearTimeout(startTimer);
  subscription?.remove();
  subscription = undefined;
  const old = player;
  player = null;
  loaded = null;
  if (!old) return;
  try {
    old.pause();
    old.setActiveForLockScreen(false);
    old.remove();
    old.release();
  } catch {
    // ya estaba liberado
  }
}

watchAudioBusy((held) => {
  if (!state.joined) return;
  set({ held });
  follow();
});

// ─── Lo que usa la pantalla ──────────────────────────────────────────────────
let ticker: ReturnType<typeof setInterval> | undefined;
function wake() {
  clearInterval(ticker);
  ticker = undefined;
  if (!wanted()) return pump();
  // Con la app a la vista, también se revisa aunque no suene nada
  if (active()) {
    ticker = setInterval(() => {
      pump();
      if (player) onStatus(player.currentStatus);
    }, 1_000);
  }
  return pump();
}
let watching = false;
function watchSystem() {
  if (watching) return;
  watching = true;
  AppState.addEventListener('change', (s) => {
    if (s === 'active') nextTry = 0;
    wake();
  });
  onBackOnline(() => {
    nextTry = 0;
    pump();
  });
  void AsyncStorage.getItem(NUDGE_KEY).then((v) => {
    const n = Number(v);
    if (v && Number.isFinite(n)) set({ nudge: Math.max(-NUDGE_MAX, Math.min(NUDGE_MAX, n)) });
  });
}

/** Conecta mientras la pantalla esté abierta. Devuelve cómo cerrarla. */
export function viewMusic(): () => void {
  if (!musicAvailable()) return () => undefined;
  watchSystem();
  viewers += 1;
  if (state.link === 'denied') set({ link: 'off' });
  nextTry = 0;
  wake();
  return () => {
    viewers -= 1;
    wake();
  };
}
export function retryMusic() {
  if (state.link === 'denied') set({ link: 'off' });
  nextTry = 0;
  pump();
  if (state.link === 'on' && state.songsFailed) void loadSongs();
}

export async function joinMusic(): Promise<void> {
  if (state.joined || !musicAvailable()) return;
  watchSystem();
  set({ joined: true, held: isAudioBusy() });
  await setMusicMode(true).catch(() => undefined);
  if (!state.joined) return;
  openPlayer();
  say({ t: 'listen', on: true });
  wake();
  follow();
}
export function leaveMusic() {
  if (!state.joined) return;
  say({ t: 'listen', on: false });
  closePlayer();
  pending = null;
  set({ joined: false, held: false });
  void setMusicMode(false).catch(() => undefined);
  wake();
}
type Order =
  | { t: 'play' | 'pause' | 'next' | 'prev' | 'clear' }
  | { t: 'seek'; pos: number }
  | { t: 'now'; id: string }
  | { t: 'add'; ids: string[] }
  | { t: 'jump' | 'remove' | 'top'; q: number };
/** Una orden para los dos. Si no estaba escuchando, primero se une. false: sin conexión */
export async function musicOrder(o: Order): Promise<boolean> {
  if (state.link !== 'on') return false;
  await joinMusic();
  return say(o);
}
export function setNudge(ms: number) {
  const nudge = Math.max(-NUDGE_MAX, Math.min(NUDGE_MAX, ms));
  set({ nudge });
  void AsyncStorage.setItem(NUDGE_KEY, String(nudge)).catch(() => undefined);
}
/** Segundo de la canción ahora mismo, para la barra */
export const musicPosition = () => (state.room ? positionAt(state.room, serverNow()) : 0);

/** Al cerrar sesión o desvincularse */
export async function clearMusic(): Promise<void> {
  leaveMusic();
  drop('off');
  key = null;
  rev = '';
  loading += 1;
  set({ ...EMPTY, nudge: state.nudge });
  await clearSongs();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const musicState = () => state;
export const useMusic = () => useSyncExternalStore(subscribe, musicState);
