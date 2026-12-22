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
import { useVideoPlayer, VideoView } from 'expo-video';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppLock } from '../../context/AppLockContext';
import { retryDelay } from '../../services/backoff';
import { clock } from '../../services/clock';
import { suspendVoice } from '../../services/voicePlayer';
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
import { friendly } from '../../utils/errors';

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
      if (!e.isPlaying) return;
      // Un solo sonido a la vez
      suspendVoice();
      started.current?.();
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

/** Miniatura y apertura de un adjunto. `near`: está cerca de la pantalla y puede descargarse */
function useAttachment(media: Media, temporary: boolean, near: boolean, wanted: () => boolean) {
  const { locked } = useAppLock();
  const settings = useMediaSettings();
  const stillWanted = useRef(wanted);
  stillWanted.current = wanted;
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
    thumb(media, temporary, autoDownload(), () => stillWanted.current())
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
      const streamed = media.type === 'video';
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
  const onBroken = () => {
    // El sistema pudo vaciar la caché: se vuelve a pedir
    broken.current += 1;
    setLoaded(false);
    void forgetFiles(media.path.replace(/\.[^.]+$/, '')).then(() => alive.current && setPreview(''));
  };
  return { locked, preview, loaded, setLoaded, onBroken, full, close: () => setFull(''), busy, failed, show };
}

type AttachmentProps = {
  media: Media;
  temporary: boolean;
  /** Solo en mensajes de mi pareja: al verlo o reproducirlo se registra la hora */
  receivedId?: string;
};
export const Attachment = React.memo(AttachmentBase);
function AttachmentBase({ media, temporary, receivedId }: AttachmentProps) {
  const { colors } = useTheme();
  const near = useNear(media.path);
  const isImage = media.type === 'image';
  const { locked, preview, loaded, setLoaded, onBroken, full, close, busy, failed, show } = useAttachment(
    media,
    temporary,
    near,
    () => isNear(media.path),
  );
  if (locked) return null;

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Abrir adjunto" disabled={busy} onPress={show} style={{ marginVertical: 5 }}>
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
                onError={onBroken}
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
        ) : (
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
          close={close}
        />
      ) : null}
    </>
  );
}

/** Cuadro de la galería compartida. Usa las mismas reglas de descarga y caché que el chat */
export const MediaTile = React.memo(function MediaTile({
  media,
  temporary,
  receivedId,
  size,
  label,
  locate,
}: AttachmentProps & { size: number; label: string; locate: () => void }) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // La cuadrícula solo monta lo cercano; lo que ya se quitó no se descarga
  const { locked, preview, setLoaded, onBroken, full, close, busy, failed, show } = useAttachment(
    media,
    temporary,
    true,
    () => mounted.current,
  );
  if (locked) return null;
  const picture = media.type === 'video' ? media.cover && 'data:image/jpeg;base64,' + media.cover : preview;
  return (
    <>
      <Pressable
        onPress={show}
        onLongPress={locate}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={failed ? label + '. No se pudo abrir, toca para reintentar' : label}
        accessibilityHint="Mantén presionado para verlo en el chat"
      >
        <View
          style={{ width: size, height: size, borderRadius: 8, overflow: 'hidden', backgroundColor: '#1B2A2A' }}
          className="items-center justify-center"
        >
          {picture ? (
            <Image
              source={{ uri: picture }}
              resizeMethod="resize"
              resizeMode="cover"
              fadeDuration={120}
              onLoad={() => setLoaded(true)}
              onError={onBroken}
              style={{ position: 'absolute', width: '100%', height: '100%' }}
            />
          ) : null}
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : failed ? (
            <Ionicons name="refresh" size={26} color="#FFFFFF" />
          ) : media.type === 'video' ? (
            <Ionicons name="play-circle" size={34} color="rgba(255,255,255,0.92)" />
          ) : !picture ? (
            <Ionicons name="image-outline" size={24} color="rgba(255,255,255,0.6)" />
          ) : null}
          {temporary ? (
            <View className="absolute left-1.5 top-1.5 rounded-full p-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
              <Ionicons name="time-outline" size={13} color="#FFFFFF" />
            </View>
          ) : null}
          {media.type === 'video' && media.duration ? (
            <Text
              style={{ position: 'absolute', right: 6, bottom: 4, color: '#FFFFFF', fontSize: 11.5, fontWeight: '700', textShadowColor: '#000', textShadowRadius: 4 }}
            >
              {clock(media.duration)}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {full ? (
        <Viewer
          media={media}
          temporary={temporary}
          uri={full}
          seen={() => receivedId && void markOpened(receivedId)}
          close={close}
          locate={() => {
            close();
            locate();
          }}
        />
      ) : null}
    </>
  );
});

// ─── Visor a pantalla completa ───────────────────────────────────────────────
// Existe solo mientras está abierto: al cerrarlo se liberan el reproductor y la imagen original.

function Viewer({
  media,
  temporary,
  uri,
  seen,
  close,
  locate,
}: {
  media: Media;
  temporary: boolean;
  uri: string;
  /** La foto ya se ve, o el video empezó */
  seen: () => void;
  close: () => void;
  /** Ver el mensaje en la conversación (solo desde la galería) */
  locate?: () => void;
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
      if (!(await saveToGallery(uri))) return;
      setSaved(true);
      toast.show('Guardada en tu galería');
    } catch (e) {
      Alert.alert('No se pudo guardar', friendly(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onRequestClose={close} animationType="fade" statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#0B0F0F' }}>
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 0 }}>
          {media.type === 'video' ? (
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
            {media.type === 'video' ? 'Video' : 'Foto'}
          </Text>
          {locate ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ver en el chat"
              hitSlop={10}
              onPress={locate}
              className="h-11 w-11 items-center justify-center rounded-full"
              style={{ backgroundColor: 'rgba(255,255,255,0.14)' }}
            >
              <Ionicons name="chatbubble-ellipses-outline" size={21} color="#FFFFFF" />
            </Pressable>
          ) : (
            <View style={{ width: 44 }} />
          )}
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
