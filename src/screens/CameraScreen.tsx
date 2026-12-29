import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Txt } from '../components/ui';
import { useTheme } from '../context/ThemeContext';
import { useCamera } from '../hooks/useCamera';
import { useCaptureGuard } from '../hooks/useCaptureGuard';

const LOOK_MS = 4_000;
const RETRY_MS = 2_500;

/** Al desmontarse, useVideoPlayer libera el reproductor y deja de gastar datos */
function Live({ url, onBroken }: { url: string; onBroken: () => void }) {
  const source = useMemo(() => ({ uri: url, contentType: 'hls' as const }), [url]);
  const [playing, setPlaying] = useState(false);
  const player = useVideoPlayer(source, (p) => {
    // La cámara no manda sonido: así tampoco detiene la música
    p.muted = true;
    p.play();
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = () => {
      timer ??= setTimeout(onBroken, RETRY_MS);
    };
    const subs = [
      player.addListener('statusChange', ({ status }) => {
        setPlaying(status === 'readyToPlay');
        if (status === 'error') fail();
      }),
      player.addListener('playToEnd', fail),
    ];
    return () => {
      clearTimeout(timer);
      subs.forEach((s) => s.remove());
    };
  }, [player, onBroken]);
  return (
    <>
      <VideoView player={player} nativeControls={false} contentFit="contain" style={{ flex: 1 }} accessibilityLabel="Video en vivo" />
      {playing ? null : (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} className="items-center justify-center">
          <ActivityIndicator color="#FFFFFF" />
        </View>
      )}
    </>
  );
}

const MESSAGES = {
  off: ['La cámara está apagada', 'Se enciende desde el bot de Telegram, con el botón Encender.'],
  down: ['La computadora no responde', 'Revisa que esté encendida y con internet.'],
  denied: ['La computadora no los reconoce', 'Solo pueden ver los dos integrantes de la pareja.'],
} as const;

export default function CameraScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { view, watching, look } = useCamera(LOOK_MS);
  useCaptureGuard('photos');
  const [round, setRound] = useState(0);
  const again = React.useCallback(() => setRound((r) => r + 1), []);
  const message = view && view.kind !== 'on' ? MESSAGES[view.kind] : null;

  return (
    <View className="flex-1 bg-paper dark:bg-paper-dark" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center border-b border-line bg-card px-2 py-2 dark:border-line-dark dark:bg-card-dark">
        <Pressable
          onPress={() => navigation.goBack()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          className="h-10 w-10 items-center justify-center rounded-full active:opacity-60"
        >
          <Ionicons name="chevron-back" size={26} color={colors.ink} />
        </Pressable>
        <Txt className="ml-1 flex-1 text-[17px] font-semibold" numberOfLines={1}>En vivo</Txt>
      </View>

      {message ? (
        <View className="flex-1 items-center justify-center px-10">
          <Txt className="mb-2 text-4xl">📷</Txt>
          <Txt variant="title" className="mb-1 text-center">{message[0]}</Txt>
          <Txt tone="muted" className="mb-5 text-center">{message[1]}</Txt>
          <Button title="Revisar otra vez" icon="refresh" variant="secondary" onPress={look} />
        </View>
      ) : (
        <View className="flex-1 justify-center">
          <View style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000000' }}>
            {view?.kind === 'on' && view.ready && watching ? (
              <Live key={round} url={view.url} onBroken={again} />
            ) : (
              <View className="flex-1 items-center justify-center">
                <ActivityIndicator color="#FFFFFF" />
              </View>
            )}
          </View>
          <View className="px-6 pt-4">
            {view?.kind === 'on' && (view.problem || view.dark) ? (
              <Txt className="mb-1 text-center" accessibilityLiveRegion="polite">{view.problem || view.dark}</Txt>
            ) : null}
            <Txt variant="caption" tone="muted" className="text-center">
              Sin sonido y con unos segundos de retraso. Con datos móviles gasta unos 20 MB por minuto.
            </Txt>
          </View>
        </View>
      )}
    </View>
  );
}
