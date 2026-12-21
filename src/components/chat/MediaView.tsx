import React, { useEffect, useState } from 'react';
import { Alert, ActivityIndicator, AppState, Image, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppLock } from '../../context/AppLockContext';
import { bucket, type Media } from '../../services/chatMedia';
import { supabase } from '../../services/supabase';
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

export function Voice({ uri }: { uri: string }) {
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
  return (
    <View className="rounded-2xl p-4 bg-card dark:bg-card-dark">
      <View className="flex-row items-center justify-between">
        <Pressable
          disabled={!state.isLoaded}
          onPress={async () => {
            if (state.playing) return player.pause();
            if (state.currentTime >= state.duration - 0.05) await player.seekTo(0);
            player.play();
          }}
        >
          <Txt>{!state.isLoaded ? 'Cargando…' : state.playing ? 'Ⅱ Pausar' : '▶ Escuchar'}</Txt>
        </Pressable>
        <Txt>
          {clock(state.currentTime || 0)} / {clock(state.duration || 0)}
        </Txt>
        <Pressable
          onPress={() => {
            const next = rate === 2 ? 1 : rate + 0.5;
            player.setPlaybackRate(next);
            setRate(next);
          }}
        >
          <Txt className="p-2">{rate}×</Txt>
        </Pressable>
      </View>
      <View style={{ height: 4, backgroundColor: colors.line }}>
        <View
          style={{
            height: 4,
            backgroundColor: colors.teal,
            width: state.duration ? (((100 * state.currentTime) / state.duration + '%') as `${number}%`) : 0,
          }}
        />
      </View>
    </View>
  );
}

export function Movie({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return (
    <VideoView player={player} nativeControls contentFit="contain" style={{ width: '100%', height: '100%' }} />
  );
}

export function Attachment({ media, temporary }: { media: Media; temporary: boolean }) {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const [saving, setSaving] = useState(false);
  async function remember() {
    if (!couple || !userDoc || !FS.cacheDirectory || saving || temporary) return;
    setSaving(true);
    const localUri = FS.cacheDirectory + 'memory-' + Date.now() + '.jpg';
    try {
      const result = await FS.downloadAsync(full, localUri);
      if (result.status !== 200) throw Error();
      await uploadInstantPhoto({
        sender: userDoc,
        partner,
        coupleId: couple.coupleId,
        localUri,
        caption: 'Del chat',
      });
      Alert.alert('Guardado en Fotos');
    } catch {
      Alert.alert('No se pudo guardar en Fotos.');
    } finally {
      setSaving(false);
      void FS.deleteAsync(localUri, { idempotent: true }).catch(() => {});
    }
  }
  const { locked } = useAppLock();
  const { top } = useSafeAreaInsets();
  const [preview, setPreview] = useState('');
  const [full, setFull] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function signed() {
    const result = await supabase.storage.from(bucket).createSignedUrl(media.path, temporary ? 60 : 600);
    if (!result.data) throw Error();
    return result.data.signedUrl;
  }
  useEffect(() => {
    let live = true;
    if (media.type === 'image' && !locked)
      signed()
        .then((url) => {
          if (live) setPreview(url);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [media.path, locked]);
  useEffect(() => {
    if (locked) setFull('');
  }, [locked]);
  async function show() {
    setBusy(true);
    setFailed(false);
    try {
      setFull(await signed());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  if (locked) return null;
  return (
    <>
      <Pressable accessibilityLabel="Abrir adjunto" disabled={busy} onPress={show} style={{ marginVertical: 5 }}>
        {media.type === 'video' && media.cover && (
          <Image
            source={{ uri: 'data:image/jpeg;base64,' + media.cover }}
            style={{ width: 190, height: 125, borderRadius: 12 }}
          />
        )}
        {preview ? (
          <Image
            source={{ uri: preview }}
            onError={() => setPreview('')}
            style={{ width: 190, height: 170, borderRadius: 12 }}
          />
        ) : (
          <View style={{ backgroundColor: '#215D5B', padding: 14, borderRadius: 12 }}>
            <Text style={{ color: 'white' }}>
              {media.type === 'video' ? '▶  Video' : media.type === 'voice' ? '🎙  Escuchar' : '📷  Abrir foto'}{' '}
              {media.duration ? clock(media.duration) : ''}
            </Text>
          </View>
        )}
        {busy && <ActivityIndicator />}
        {failed && <Txt>Reintentar apertura</Txt>}
      </Pressable>
      {!!full && (
        <Modal onRequestClose={() => setFull('')} animationType="fade">
          <View style={{ flex: 1, backgroundColor: '#111', paddingTop: top + 6 }}>
            <Pressable onPress={() => setFull('')}>
              <Text style={{ color: 'white', padding: 16 }}>✕ Cerrar</Text>
            </Pressable>
            {media.type === 'image' && !temporary && (
              <Pressable
                disabled={saving}
                onPress={() =>
                  Alert.alert(
                    'Compartir en Fotos',
                    'Se creará una copia para ambos en Cloudinary, independiente del chat.',
                    [{ text: 'Cancelar' }, { text: 'Compartir', onPress: remember }],
                  )
                }
              >
                <Text style={{ color: 'white', padding: 14 }}>{saving ? 'Guardando…' : 'Compartir en Fotos'}</Text>
              </Pressable>
            )}
            {media.type === 'image' && !temporary && (
              <Pressable
                onPress={() =>
                  saveToGallery(full)
                    .then(() => Alert.alert('Foto guardada'))
                    .catch(() => Alert.alert('No se pudo guardar la foto.'))
                }
              >
                <Text style={{ color: 'white', padding: 16 }}>Guardar en galería</Text>
              </Pressable>
            )}
            <View style={{ flex: 1, justifyContent: 'center' }}>
              {media.type === 'voice' ? (
                <Voice uri={full} />
              ) : media.type === 'video' ? (
                <Movie uri={full} />
              ) : (
                <ScrollView maximumZoomScale={5} contentContainerStyle={{ flexGrow: 1 }}>
                  <Image source={{ uri: full }} style={{ flex: 1 }} resizeMode="contain" />
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

export function VideoCover({ uri }: { uri: string }) {
  return (
    <View style={{ height: 200 }}>
      <Movie uri={uri} />
    </View>
  );
}
