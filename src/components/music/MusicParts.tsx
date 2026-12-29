import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { coverUrl, musicPosition } from '../../services/music';
import { clockLabel } from '../../services/musicLogic';

/** Portada, o una nota musical si la canción no trae */
export function Cover({ id, size, radius = 10 }: { id: string | null; size: number; radius?: number }) {
  const { colors } = useTheme();
  const [missing, setMissing] = useState<string | null>(null);
  const uri = id && missing !== id ? coverUrl(id) : null;
  return (
    <View
      accessible={false}
      className="items-center justify-center overflow-hidden bg-teal-soft dark:bg-teal-soft-dark"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      <Ionicons name="musical-notes" size={size * 0.42} color={colors.teal} />
      {uri ? (
        <Image source={{ uri }} onError={() => setMissing(id)} fadeDuration={120} style={{ position: 'absolute', width: size, height: size }} />
      ) : null}
    </View>
  );
}

/** Se vuelve a pintar dos veces por segundo solo mientras se ve y suena */
function usePosition(running: boolean): number {
  const [, again] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => again((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [running]);
  return musicPosition();
}

/** Barra de la canción. Mueve el punto para los dos, solo al soltar. */
export function SeekBar({ seconds, running, onSeek }: { seconds: number; running: boolean; onSeek: (pos: number) => void }) {
  const { colors } = useTheme();
  const now = usePosition(running);
  const [drag, setDrag] = useState<number | null>(null);
  const width = useRef(1);
  const start = useRef(0);
  const live = useRef({ seconds, onSeek });
  live.current = { seconds, onSeek };
  const pan = useMemo(() => {
    const at = (dx: number) => Math.max(0, Math.min(1, start.current + dx / width.current)) * live.current.seconds;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.seconds > 0,
      onMoveShouldSetPanResponder: () => live.current.seconds > 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        start.current = e.nativeEvent.locationX / width.current;
        setDrag(at(0));
      },
      onPanResponderMove: (_e, g) => setDrag(at(g.dx)),
      onPanResponderRelease: (_e, g) => {
        live.current.onSeek(at(g.dx));
        setDrag(null);
      },
      onPanResponderTerminate: () => setDrag(null),
    });
  }, []);
  const shown = drag ?? now;
  const part = seconds > 0 ? Math.min(1, shown / seconds) : 0;
  const label = { fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums' as const] };
  return (
    <View>
      <View
        {...pan.panHandlers}
        onLayout={(e) => {
          width.current = Math.max(1, e.nativeEvent.layout.width);
        }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Avance de la canción"
        accessibilityValue={{ min: 0, max: Math.round(seconds), now: Math.round(shown), text: `${clockLabel(shown)} de ${clockLabel(seconds)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onSeek(Math.max(0, shown + (e.nativeEvent.actionName === 'increment' ? 10 : -10)))}
        style={{ height: 32, justifyContent: 'center' }}
      >
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: colors.line }}>
          <View style={{ height: 4, borderRadius: 2, width: `${part * 100}%`, backgroundColor: colors.teal }} />
        </View>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute', left: `${part * 100}%`, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: colors.teal,
            transform: [{ scale: drag === null ? 1 : 1.3 }],
          }}
        />
      </View>
      <View className="flex-row justify-between" style={{ marginTop: -4 }}>
        <Text maxFontSizeMultiplier={1.3} style={label}>{clockLabel(shown)}</Text>
        <Text maxFontSizeMultiplier={1.3} style={label}>{clockLabel(seconds)}</Text>
      </View>
    </View>
  );
}
