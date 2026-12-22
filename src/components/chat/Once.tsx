import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, Modal, Pressable, Text, View } from 'react-native';
import * as FS from 'expo-file-system/legacy';
import * as Capture from 'expo-screen-capture';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { stopVoice } from '../../services/voicePlayer';
import { supabase } from '../../services/supabase';
import { SUPABASE } from '../../config/supabase';
import { useAppLock } from '../../context/AppLockContext';
import type { ChatMessage } from '../../types/chat';

type PlayerProps = { uri: string; close: () => void };
function OnceVideo({ uri, close }: PlayerProps) {
  const player = useVideoPlayer(uri);
  useEffect(() => {
    const end = player.addListener('playToEnd', close);
    const error = player.addListener('statusChange', (e) => {
      if (e.status === 'error') close();
    });
    player.play();
    return () => {
      end.remove();
      error.remove();
    };
  }, [player, close]);
  return <VideoView player={player} style={{ flex: 1 }} nativeControls={false} contentFit="contain" />;
}
function OnceAudio({ uri, close }: PlayerProps) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  useEffect(() => {
    player.play();
  }, [player]);
  useEffect(() => {
    if (status.didJustFinish) close();
  }, [status.didJustFinish, close]);
  return (
    <Text style={{ color: 'white', textAlign: 'center' }}>
      🎧 Escuchando · {Math.floor(status.currentTime || 0)} s
    </Text>
  );
}
const remove = (uri: string) => FS.deleteAsync(uri, { idempotent: true }).catch(() => {});
export async function clearInterruptedViews() {
  if (!FS.cacheDirectory) return;
  const files = await FS.readDirectoryAsync(FS.cacheDirectory);
  await Promise.all(files.filter((f) => f.startsWith('nosotros-once-')).map((f) => remove(FS.cacheDirectory + f)));
}

export function Once({ message: m, mine }: { message: ChatMessage; mine: boolean }) {
  const { locked } = useAppLock();
  const [uri, setUri] = useState('');
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState(false);
  const active = useRef('');
  const alive = useRef(true);
  const key = 'once-' + m.id;
  const close = useCallback(() => {
    const old = active.current;
    active.current = '';
    if (alive.current) {
      setUri('');
      setBusy(false);
    }
    if (old) void remove(old);
    void Capture.allowScreenCaptureAsync(key).catch(() => {});
  }, [key]);
  useEffect(() => {
    alive.current = true;
    const app = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && active.current) close();
    });
    return () => {
      alive.current = false;
      app.remove();
      if (active.current) close();
    };
  }, [close]);
  useEffect(() => {
    if (locked && active.current) close();
  }, [locked, close]);
  async function open() {
    if (active.current || !alive.current || locked || AppState.currentState !== 'active' || !FS.cacheDirectory)
      return;
    const suffix = m.media?.path.split('.').pop();
    if (!suffix || !['jpg', 'mov', 'mp4', 'm4a'].includes(suffix)) return;
    const file = FS.cacheDirectory + 'nosotros-once-' + m.id + '-' + Date.now() + '.' + suffix;
    active.current = file;
    setBusy(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error();
      stopVoice();
      await Capture.preventScreenCaptureAsync(key);
      if (file !== active.current) {
        void Capture.allowScreenCaptureAsync(key).catch(() => {});
        return;
      }
      const result = await FS.downloadAsync(SUPABASE.url + '/functions/v1/chat-private?id=' + m.id, file, {
        headers: { Authorization: 'Bearer ' + session.access_token, apikey: SUPABASE.publishableKey },
        sessionType: FS.FileSystemSessionType.FOREGROUND,
      });
      if (file !== active.current) {
        await remove(file);
        return;
      }
      if (result.status === 410) setUsed(true);
      if (result.status !== 200) throw Error();
      setUsed(true);
      setBusy(false);
      setUri(file);
    } catch {
      if (active.current === file) {
        close();
        Alert.alert(
          'No se pudo abrir',
          'Revisa la conexión. Si el servidor ya autorizó la apertura, no se podrá repetir.',
        );
      } else void remove(file);
    }
  }
  return (
    <>
      <Pressable
        disabled={mine || busy || used || !!m.openedAt || locked}
        style={{ backgroundColor: '#245659', padding: 12, borderRadius: 14 }}
        onPress={() =>
          Alert.alert(
            'Una sola apertura',
            'Al cerrar o salir, el archivo desaparecerá. Una interrupción de red puede consumir la apertura. Usa una conexión estable.',
            [{ text: 'Cancelar' }, { text: 'Abrir', onPress: open }],
          )
        }
      >
        <Text style={{ color: 'white' }}>
          {used || m.openedAt
            ? '① Abierto'
            : busy
              ? 'Abriendo…'
              : mine
                ? '① Enviado para una vez'
                : '① Abrir una vez'}
        </Text>
      </Pressable>
      {!!uri && !locked && (
        <Modal onRequestClose={close}>
          <View style={{ flex: 1, backgroundColor: '#101719', paddingVertical: 52 }}>
            <Pressable onPress={close}>
              <Text style={{ color: 'white', padding: 18 }}>✕ Cerrar y descartar</Text>
            </Pressable>
            <View style={{ flex: 1, justifyContent: 'center' }}>
              {m.type === 'voice' ? (
                <OnceAudio uri={uri} close={close} />
              ) : m.type === 'video' ? (
                <OnceVideo uri={uri} close={close} />
              ) : (
                <Image style={{ flex: 1 }} resizeMode="contain" source={{ uri }} onError={close} />
              )}
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}
