import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  Animated,
  AppState,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppLock } from '../../context/AppLockContext';
import { retryDelay } from '../../services/backoff';
import { markOpened } from '../../services/chat';
import type { Media } from '../../services/chatMedia';
import { dropFiles as forgetFiles, NotWanted } from '../../services/fileCache';
import {
  autoDownload,
  isNear,
  original,
  peekOriginal,
  peekThumb,
  streamUrl,
  thumb,
  useNear,
} from '../../services/mediaFiles';
import { useMediaSettings } from '../../services/mediaSettings';
import * as FS from 'expo-file-system/legacy';
import { useAuth } from '../../context/AuthContext';
import { useCouple } from '../../context/CoupleContext';
import { uploadInstantPhoto } from '../../services/db';
import { saveToGallery } from '../../services/saveImage';
import { useTheme } from '../../context/ThemeContext';
import { Txt } from '../ui';

export function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

// ─── Nota de voz ─────────────────────────────────────────────────────────────

export function Voice({ uri, onPlay }: { uri: string; onPlay?: () => void }) {
  const player = useAudioPlayer(uri);
  const state = useAudioPlayerStatus(player);
  const [rate, setRate] = useState(1);
  const { colors } = useTheme();
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') player.pause();
    });
    return () => sub.remove();
  }, [player]);
  const started = useRef(onPlay);
  started.current = onPlay;
  useEffect(() => {
    if (state.playing) started.current?.();
  }, [state.playing]);
  const progress = state.duration ? Math.min(1, (state.currentTime || 0) / state.duration) : 0;
  return (
    <View className="flex-row items-center rounded-2xl bg-card p-3 dark:bg-card-dark">
      <Pressable
        accessibilityLabel={state.playing ? 'Pausar' : 'Escuchar'}
        disabled={!state.isLoaded}
        onPress={async () => {
          if (state.playing) return player.pause();
          if (state.currentTime >= state.duration - 0.05) await player.seekTo(0);
          player.play();
        }}
        className="h-11 w-11 items-center justify-center rounded-full bg-teal dark:bg-teal-fill"
      >
        {state.isLoaded ? (
          <Ionicons
            name={state.playing ? 'pause' : 'play'}
            size={20}
            color="#FFFFFF"
            style={{ marginLeft: state.playing ? 0 : 2 }}
          />
        ) : (
          <ActivityIndicator color="#FFFFFF" />
        )}
      </Pressable>
      <View className="mx-3 flex-1">
        <View className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: colors.line }}>
          <View className="h-1.5 rounded-full" style={{ backgroundColor: colors.teal, width: `${progress * 100}%` }} />
        </View>
        <Txt variant="caption" tone="muted" className="mt-1.5" style={{ fontVariant: ['tabular-nums'] }}>
          {clock(state.currentTime || 0)} / {clock(state.duration || 0)}
        </Txt>
      </View>
      <Pressable
        accessibilityLabel="Cambiar velocidad"
        onPress={() => {
          const next = rate === 2 ? 1 : rate + 0.5;
          player.setPlaybackRate(next);
          setRate(next);
        }}
        className="rounded-full bg-teal-soft px-2.5 py-1 dark:bg-teal-soft-dark"
      >
        <Txt tone="teal" className="text-[13px] font-semibold">
          {rate}×
        </Txt>
      </Pressable>
    </View>
  );
}

/** Al desmontarse, useVideoPlayer libera el reproductor */
export function Movie({ uri, onEnd, onPlay }: { uri: string; onEnd?: () => void; onPlay?: () => void }) {
  const player = useVideoPlayer(uri);
  const ended = useRef(onEnd);
  ended.current = onEnd;
  const started = useRef(onPlay);
  started.current = onPlay;
  useEffect(() => {
    const app = AppState.addEventListener('change', (s) => {
      if (s !== 'active') player.pause();
    });
    const end = player.addListener('playToEnd', () => ended.current?.());
    const play = player.addListener('playingChange', (e) => {
      if (e.isPlaying) started.current?.();
    });
    return () => {
      app.remove();
      end.remove();
      play.remove();
    };
  }, [player]);
  return <VideoView player={player} nativeControls contentFit="contain" style={{ width: '100%', height: '100%' }} />;
}

// ─── Aviso breve dentro del visor ────────────────────────────────────────────

function useToast() {
  const [text, setText] = useState('');
  const fade = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (t: string) => {
    setText(t);
    clearTimeout(timer.current);
    Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    timer.current = setTimeout(
      () => Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true }).start(),
      2200,
    );
  };
  const view = (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', alignSelf: 'center', top: '45%', opacity: fade }}
    >
      <View
        className="flex-row items-center rounded-full px-4 py-2.5"
        style={{ backgroundColor: 'rgba(20,33,31,0.92)' }}
      >
        <Ionicons name="checkmark-circle" size={18} color="#8FCFCC" />
        <Text style={{ color: '#FFFFFF', marginLeft: 8, fontSize: 14, fontWeight: '600' }}>{text}</Text>
      </View>
    </Animated.View>
  );
  return { show, view };
}

function ViewerAction({
  icon,
  label,
  busy,
  done,
  run,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  busy?: boolean;
  done?: boolean;
  run: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={run}
      className="flex-1 items-center py-2 active:opacity-60"
    >
      <View
        className="h-12 w-12 items-center justify-center rounded-full"
        style={{ backgroundColor: done ? 'rgba(79,154,152,0.35)' : 'rgba(255,255,255,0.12)' }}
      >
        {busy ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Ionicons name={done ? 'checkmark' : icon} size={22} color="#FFFFFF" />
        )}
      </View>
      <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12.5, marginTop: 6, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  );
}

// ─── Adjunto dentro de la burbuja ────────────────────────────────────────────

export const Attachment = React.memo(AttachmentBase);
function AttachmentBase({
  media,
  temporary,
  receivedId,
}: {
  media: Media;
  temporary: boolean;
  /** Solo en mensajes de mi pareja: al verlo o reproducirlo se registra la hora */
  receivedId?: string;
}) {
  const { colors } = useTheme();
  const { locked } = useAppLock();
  const settings = useMediaSettings();
  const near = useNear(media.path);
  const isImage = media.type === 'image';
  // Si ya está en el teléfono se pinta al instante
  const [preview, setPreview] = useState(() => (isImage ? peekThumb(media.path, temporary) ?? '' : ''));
  const [loaded, setLoaded] = useState(false);
  const [tries, setTries] = useState(0);
  const [full, setFull] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const opening = useRef(0);
  const broken = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Miniatura: solo cerca de la pantalla y sin bajar el original si no está permitido
  useEffect(() => {
    if (!isImage || locked || preview || !near || broken.current > 2) return;
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    thumb(media, temporary, autoDownload(), () => isNear(media.path))
      .then((uri) => {
        if (live) setPreview(uri);
      })
      .catch(() => {
        if (live && autoDownload() && tries < 4) retry = setTimeout(() => setTries(tries + 1), retryDelay(tries + 2));
      });
    return () => {
      live = false;
      clearTimeout(retry);
    };
  }, [isImage, media, temporary, locked, preview, near, settings, tries]);
  // Las notas de voz pesan poco: se adelantan si la descarga automática está permitida
  useEffect(() => {
    if (media.type !== 'voice' || temporary || locked || !near || !autoDownload()) return;
    original(media.path, false, () => isNear(media.path)).catch(() => undefined);
  }, [media, temporary, locked, near, settings]);
  useEffect(() => {
    if (!locked) return;
    opening.current += 1;
    setFull('');
    setBusy(false);
  }, [locked]);

  async function show() {
    opening.current += 1;
    const turn = opening.current;
    setBusy(true);
    setFailed(false);
    try {
      // El original solo se descarga aquí. Los videos se ven mientras se descargan
      const streamed = media.type === 'video' || (temporary && !isImage);
      const uri = streamed
        ? peekOriginal(media.path, temporary) ?? (await streamUrl(media.path, temporary))
        : await original(media.path, temporary);
      if (!alive.current || turn !== opening.current) return;
      setFull(uri);
      if (isImage && !preview)
        thumb(media, temporary, true)
          .then((v) => alive.current && setPreview(v))
          .catch(() => undefined);
    } catch (e) {
      if (alive.current && turn === opening.current) setFailed(!(e instanceof NotWanted));
    } finally {
      if (alive.current && turn === opening.current) setBusy(false);
    }
  }
  if (locked) return null;

  return (
    <>
      <Pressable accessibilityLabel="Abrir adjunto" disabled={busy} onPress={show} style={{ marginVertical: 5 }}>
        {isImage ? (
          <View
            style={{
              width: 220,
              height: 200,
              borderRadius: 14,
              overflow: 'hidden',
              backgroundColor: 'rgba(0,0,0,0.12)',
            }}
            className="items-center justify-center"
          >
            {preview ? (
              <Image
                source={{ uri: preview }}
                // Decodifica la foto al tamaño de la miniatura (mucho más ligero al desplazar)
                resizeMethod="resize"
                fadeDuration={150}
                onLoad={() => setLoaded(true)}
                onError={() => {
                  // El sistema pudo vaciar la caché: se vuelve a pedir
                  broken.current += 1;
                  setLoaded(false);
                  void forgetFiles(media.path.replace(/\.[^.]+$/, '')).then(() => alive.current && setPreview(''));
                }}
                style={{ position: 'absolute', width: '100%', height: '100%' }}
                resizeMode="cover"
              />
            ) : null}
            {!loaded && !busy ? (
              <Ionicons
                name={!media.mini && !autoDownload() ? 'arrow-down-circle-outline' : 'image-outline'}
                size={28}
                color="rgba(255,255,255,0.7)"
              />
            ) : null}
          </View>
        ) : media.type === 'video' ? (
          <View style={{ width: 220, height: 150, borderRadius: 14, overflow: 'hidden', backgroundColor: '#111' }}>
            {media.cover ? (
              <Image
                source={{ uri: 'data:image/jpeg;base64,' + media.cover }}
                style={{ width: '100%', height: '100%' }}
                resizeMode="cover"
              />
            ) : null}
            <View className="absolute inset-0 items-center justify-center">
              <View
                className="h-12 w-12 items-center justify-center rounded-full"
                style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
              >
                <Ionicons name="play" size={24} color="#FFFFFF" style={{ marginLeft: 3 }} />
              </View>
            </View>
            {media.duration ? (
              <View
                className="absolute bottom-2 right-2 rounded-full px-2 py-0.5"
                style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '600' }}>{clock(media.duration)}</Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View
            className="flex-row items-center rounded-2xl bg-card px-3 py-2.5 dark:bg-card-dark"
            style={{ minWidth: 190 }}
          >
            <View className="h-9 w-9 items-center justify-center rounded-full bg-teal dark:bg-teal-fill">
              <Ionicons name="play" size={18} color="#FFFFFF" style={{ marginLeft: 2 }} />
            </View>
            <View className="ml-3">
              <Text style={{ color: colors.ink, fontWeight: '600', fontSize: 14 }}>Nota de voz</Text>
              {media.duration ? (
                <Text style={{ color: colors.muted, fontSize: 12 }}>{clock(media.duration)}</Text>
              ) : null}
            </View>
          </View>
        )}
        {busy ? (
          <View className="absolute inset-0 items-center justify-center">
            <ActivityIndicator color="#FFFFFF" />
          </View>
        ) : null}
        {failed ? (
          <View className="mt-1 flex-row items-center">
            <Ionicons name="refresh" size={14} color={colors.coral} />
            <Text style={{ color: colors.coral, fontSize: 12.5, marginLeft: 4 }}>
              No se pudo abrir · toca para reintentar
            </Text>
          </View>
        ) : null}
      </Pressable>
      {full ? (
        <Viewer
          media={media}
          temporary={temporary}
          uri={full}
          seen={() => receivedId && void markOpened(receivedId)}
          close={() => setFull('')}
        />
      ) : null}
    </>
  );
}

// ─── Visor a pantalla completa ───────────────────────────────────────────────
// Existe solo mientras está abierto: al cerrarlo se liberan el reproductor y la imagen original.

function Viewer({
  media,
  temporary,
  uri,
  seen,
  close,
}: {
  media: Media;
  temporary: boolean;
  uri: string;
  /** La foto ya se ve, o el audio o video empezó a sonar */
  seen: () => void;
  close: () => void;
}) {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const { top, bottom } = useSafeAreaInsets();
  const toast = useToast();
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const isImage = media.type === 'image';

  async function remember() {
    if (!couple || !userDoc || !FS.cacheDirectory || sharing || temporary) return;
    setSharing(true);
    const localUri = FS.cacheDirectory + 'memory-' + Date.now() + '.jpg';
    try {
      await FS.copyAsync({ from: uri, to: localUri });
      await uploadInstantPhoto({
        sender: userDoc,
        partner,
        coupleId: couple.coupleId,
        localUri,
        caption: 'Del chat',
      });
      setShared(true);
      toast.show('Compartida en Fotos');
    } catch {
      Alert.alert('No se pudo compartir', 'Revisa tu conexión e inténtalo otra vez.');
    } finally {
      setSharing(false);
      void FS.deleteAsync(localUri, { idempotent: true }).catch(() => {});
    }
  }

  async function save() {
    if (saving || saved) return;
    setSaving(true);
    try {
      await saveToGallery(uri);
      setSaved(true);
      toast.show('Guardada en tu galería');
    } catch (e) {
      Alert.alert('No se pudo guardar', (e as Error).message || 'Inténtalo otra vez.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onRequestClose={close} animationType="fade" statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#0B0F0F' }}>
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: media.type === 'voice' ? 20 : 0 }}>
          {media.type === 'voice' ? (
            <Voice uri={uri} onPlay={seen} />
          ) : media.type === 'video' ? (
            <Movie
              uri={uri}
              onPlay={seen}
              onEnd={() => {
                // Visto completo: se guarda para no gastar datos la próxima vez
                if (!temporary && uri.startsWith('http') && autoDownload())
                  original(media.path).catch(() => undefined);
              }}
            />
          ) : (
            <ScrollView
              maximumZoomScale={5}
              minimumZoomScale={1}
              centerContent
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ flexGrow: 1 }}
            >
              <Image source={{ uri }} style={{ flex: 1 }} resizeMode="contain" onLoad={seen} />
            </ScrollView>
          )}
        </View>

        {/* Barra superior */}
        <View
          style={{ position: 'absolute', top: top + 8, left: 12, right: 12 }}
          className="flex-row items-center justify-between"
        >
          <Pressable
            accessibilityLabel="Cerrar"
            hitSlop={10}
            onPress={close}
            className="h-11 w-11 items-center justify-center rounded-full"
            style={{ backgroundColor: 'rgba(255,255,255,0.14)' }}
          >
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 15, fontWeight: '600' }}>
            {media.type === 'video' ? 'Video' : media.type === 'voice' ? 'Nota de voz' : 'Foto'}
          </Text>
          <View style={{ width: 44 }} />
        </View>

        {/* Acciones de la foto */}
        {isImage && !temporary ? (
          <View
            style={{ paddingBottom: bottom + 14, paddingTop: 14, backgroundColor: 'rgba(11,15,15,0.85)' }}
            className="flex-row px-10"
          >
            <ViewerAction
              icon="download-outline"
              label={saved ? 'Guardada' : 'Guardar'}
              busy={saving}
              done={saved}
              run={save}
            />
            <ViewerAction
              icon="images-outline"
              label={shared ? 'En Fotos' : 'Compartir en Fotos'}
              busy={sharing}
              done={shared}
              run={() => {
                if (shared) return;
                Alert.alert(
                  'Compartir en Fotos',
                  'Se guardará una copia en la sección Fotos para los dos, aparte del chat.',
                  [
                    { text: 'Cancelar', style: 'cancel' },
                    { text: 'Compartir', onPress: remember },
                  ],
                );
              }}
            />
          </View>
        ) : null}
        {toast.view}
      </View>
    </Modal>
  );
}

export function VideoCover({ uri }: { uri: string }) {
  return (
    <View style={{ height: 200 }}>
      <Movie uri={uri} />
    </View>
  );
}
