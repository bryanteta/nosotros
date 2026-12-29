/**
 * El único reproductor de notas de voz. Existe solo mientras suena algo (o poco después de
 * pausar): al salir, bloquear, perder el foco de audio o terminar, se libera.
 *
 * En Android expo-audio reanuda por su cuenta lo que sonaba al volver a la app o al acabar una
 * llamada. Por eso aquí no se "pausa" en esos casos: se libera y se recuerda la posición.
 */
import { type AudioPlayer, type AudioStatus, createAudioPlayer } from 'expo-audio';
import { useSyncExternalStore } from 'react';
import type { ChatMessage } from '../types/chat';
import { audioBusy } from './audioMode';
import { markOpened } from './chat';
import { original, peekOriginal, streamUrl } from './mediaFiles';
import { changeVoice, markHeard, RATES, voiceSettings } from './voiceSettings';

export interface VoiceTrack {
  id: string;
  path: string;
  temporary?: boolean;
  duration?: number;
  /** Mensaje de mi pareja: al sonar se registra la reproducción */
  receivedId?: string;
  /** `path` ya es un archivo del teléfono (antes de enviar) */
  local?: boolean;
}
export interface VoiceState {
  status: 'loading' | 'playing' | 'paused' | 'error';
  time: number;
  duration: number;
}

const UPDATE_MS = 200;
const IDLE_MS = 30_000;
const SETTLE_MS = 350;

let track: VoiceTrack | null = null;
let state: VoiceState | null = null;
let player: AudioPlayer | null = null;
let subscription: { remove(): void } | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let turn = 0;
let started = false;
let following: ((id: string) => VoiceTrack | null) | null = null;

const listeners = new Set<() => void>();
function set(next: VoiceState | null) {
  state = next;
  audioBusy('voz', next?.status === 'playing' || next?.status === 'loading');
  listeners.forEach((l) => l());
}
/** Un solo temporizador para todo: comprobar una parada o liberar por inactividad */
function later(ms: number, run: () => void) {
  clearTimeout(timer);
  timer = setTimeout(run, ms);
}

function release() {
  clearTimeout(timer);
  subscription?.remove();
  subscription = undefined;
  const old = player;
  player = null;
  if (!old) return;
  try {
    old.pause();
    old.remove();
    old.release();
  } catch {
    // ya estaba liberado
  }
}

function settle() {
  if (!player || !state) return;
  const now = player.currentStatus;
  if (now.playbackState === 'idle') {
    release();
    set({ ...state, status: 'error' });
  } else if (state.status === 'playing' && !player.playing && now.playbackState === 'ready') suspendVoice();
}

function onStatus(s: AudioStatus) {
  if (!track || !state) return;
  if (s.playbackState === 'ended' || s.didJustFinish) return finish();
  const duration = s.duration > 0 ? s.duration : state.duration;
  if (s.playing) {
    clearTimeout(timer);
    if (!started) {
      started = true;
      if (track.receivedId) {
        markHeard(track.receivedId);
        void markOpened(track.receivedId);
      }
    }
    return set({ status: 'playing', time: s.currentTime, duration });
  }
  // Una llamada u otra app quitó el audio. Al buscar también se detiene un instante: se espera
  if (s.playbackState === 'idle' || (started && state.status === 'playing' && s.playbackState === 'ready'))
    later(SETTLE_MS, settle);
}

function finish() {
  const done = track;
  stopVoice();
  const next = done && voiceSettings().auto ? following?.(done.id) : null;
  if (next) void start(next);
}

async function start(next: VoiceTrack, from = 0) {
  release();
  turn += 1;
  const mine = turn;
  track = next;
  started = false;
  set({ status: 'loading', time: from, duration: next.duration ?? 0 });
  try {
    // Se descarga solo al tocar; lo temporal se escucha con un enlace breve, sin guardarlo
    const uri = next.local
      ? next.path
      : next.temporary
        ? (peekOriginal(next.path, true) ?? (await streamUrl(next.path, true)))
        : await original(next.path);
    if (mine !== turn) return;
    player = createAudioPlayer({ uri }, { updateInterval: UPDATE_MS });
    subscription = player.addListener('playbackStatusUpdate', (s) => {
      if (mine === turn) onStatus(s);
    });
    if (from > 0) await player.seekTo(from);
    if (mine !== turn) return;
    player.setPlaybackRate(voiceSettings().rate);
    player.play();
  } catch {
    if (mine !== turn) return;
    release();
    set({ status: 'error', time: from, duration: next.duration ?? 0 });
  }
}

export function toggleVoice(next: VoiceTrack) {
  if (track?.id !== next.id || !state || state.status === 'error') return void start(next);
  if (state.status === 'loading') return stopVoice();
  if (state.status === 'playing') {
    player?.pause();
    set({ ...state, status: 'paused' });
    return later(IDLE_MS, release);
  }
  if (!player) return void start(next, state.time);
  clearTimeout(timer);
  player.play();
  set({ ...state, status: 'playing' });
}

/** `ratio` de 0 a 1. Si no estaba sonando, empieza desde ahí. */
export function seekVoice(next: VoiceTrack, ratio: number) {
  const duration = (track?.id === next.id && state?.duration) || next.duration || 0;
  // Nunca justo al final: terminaría sin oírse nada
  const time = Math.max(0, Math.min(ratio * duration, duration - 0.3));
  if (track?.id !== next.id || !state || !player || state.status === 'loading') return void start(next, time);
  set({ ...state, time });
  void player.seekTo(time).catch(() => undefined);
}

export function nextRate() {
  const rate = RATES[(RATES.indexOf(voiceSettings().rate) + 1) % RATES.length];
  changeVoice({ rate });
  player?.setPlaybackRate(rate);
}

/** Al salir de la app, bloquearla o recibir una llamada: libera y recuerda dónde iba */
export function suspendVoice() {
  if (!state) return;
  if (state.status === 'loading') return stopVoice();
  release();
  if (state.status === 'playing') set({ ...state, status: 'paused' });
}

/** Sin `id`, detiene lo que suene. Con `id`, solo si es ese audio. */
export function stopVoice(id?: string) {
  if (id && track?.id !== id) return;
  turn += 1;
  release();
  track = null;
  if (state) set(null);
}

export const currentVoice = () => track;
export function setFollowing(find: typeof following) {
  following = find;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Solo cambia para el audio activo: los demás no se vuelven a pintar */
export const useVoice = (id: string) => useSyncExternalStore(subscribe, () => (track?.id === id ? state : null));

// ─── Mensajes ────────────────────────────────────────────────────────────────
export const VOICE_BODY = '🎙 Nota de voz';
export function voiceTrack(m: ChatMessage, uid: string): VoiceTrack | null {
  if (m.type !== 'voice' || !m.media || m.media.once || m.deletedAt) return null;
  return {
    id: m.clientId,
    path: m.media.path,
    temporary: !!m.expiresAt,
    duration: m.media.duration,
    receivedId: m.senderId === uid ? undefined : m.id,
  };
}
/** El mensaje siguiente, solo si también es un audio. `messages`: más nuevo primero. */
export function followingVoice(messages: ChatMessage[], id: string, uid: string): VoiceTrack | null {
  const at = messages.findIndex((m) => m.clientId === id);
  return at > 0 ? voiceTrack(messages[at - 1], uid) : null;
}
