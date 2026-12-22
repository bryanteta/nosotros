import { Ionicons } from '@expo/vector-icons';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PixelRatio, Pressable, Text, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { useAuth } from '../../context/AuthContext';
import { useCouple } from '../../context/CoupleContext';
import { useTheme } from '../../context/ThemeContext';
import { useMotion } from '../../hooks/useMotion';
import { clock } from '../../services/clock';
import { nextRate, seekVoice, toggleVoice, useVoice, type VoiceState, type VoiceTrack } from '../../services/voicePlayer';
import { useIsNew, useVoiceSettings } from '../../services/voiceSettings';
import { waveLevels } from '../../services/voiceWave';
import { AvatarFace } from '../Avatar';
import { Waveform } from './Waveform';

export function PlayButton({
  state,
  size = 40,
  background,
  color,
  onPress,
}: {
  state: VoiceState | null;
  size?: number;
  background: string;
  color: string;
  onPress: () => void;
}) {
  const motion = useMotion();
  const status = state?.status;
  const icon = status === 'playing' ? 'pause' : status === 'error' ? 'refresh' : 'play';
  // Al recorrer el historial el botón se vuelve a montar: ahí no se anima
  const shown = useRef(icon);
  const changed = shown.current !== icon;
  useEffect(() => {
    shown.current = icon;
  }, [icon]);
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={
        status === 'playing'
          ? 'Pausar'
          : status === 'loading'
            ? 'Cargando, toca para cancelar'
            : status === 'error'
              ? 'Reintentar'
              : 'Escuchar'
      }
      className="active:opacity-70"
    >
      <View
        className="items-center justify-center rounded-full"
        style={{ width: size, height: size, backgroundColor: background }}
      >
        {status === 'loading' ? (
          <ActivityIndicator color={color} />
        ) : (
          <Animated.View key={icon} entering={motion && changed ? ZoomIn.duration(140) : undefined}>
            <Ionicons name={icon} size={size * 0.48} color={color} style={{ marginLeft: icon === 'play' ? 2 : 0 }} />
          </Animated.View>
        )}
      </View>
    </Pressable>
  );
}

/** Nota de voz dentro de la burbuja */
export const VoiceMessage = memo(function VoiceMessage({
  id,
  path,
  duration = 0,
  wave,
  temporary,
  receivedId,
  createdAt,
  mine,
  author = mine ? 'me' : 'partner',
  accent,
  onLongPress,
}: {
  id: string;
  path: string;
  duration?: number;
  wave?: string;
  temporary: boolean;
  receivedId?: string;
  createdAt: number;
  /** Sobre el color de mi burbuja (textos claros) */
  mine: boolean;
  author?: 'me' | 'partner';
  /** Color de mi burbuja */
  accent: string;
  onLongPress: () => void;
}) {
  const { colors } = useTheme();
  const { userDoc } = useAuth();
  const { partner } = useCouple();
  const state = useVoice(id);
  const { rate } = useVoiceSettings();
  const unheard = useIsNew(receivedId ?? '', receivedId ? createdAt : -1);
  const [drag, setDrag] = useState<number | null>(null);
  const levels = useMemo(() => waveLevels(wave), [wave]);
  const track = useMemo<VoiceTrack>(
    () => ({ id, path, duration, temporary, receivedId }),
    [id, path, duration, temporary, receivedId],
  );

  const total = state?.duration || duration;
  const time = drag ?? state?.time ?? 0;
  const soft = mine ? 'rgba(255,255,255,0.8)' : colors.muted;
  const text = { color: soft, fontSize: 11.5, fontVariant: ['tabular-nums' as const] };
  const face = author === 'me' ? userDoc : partner;
  return (
    <View style={{ width: 256, marginVertical: 4 }} className="flex-row items-center">
      <PlayButton
        state={state}
        background={mine ? '#FFFFFF' : unheard ? colors.coral : colors.fill}
        color={mine ? accent : '#FFFFFF'}
        onPress={() => toggleVoice(track)}
      />
      <View className="mx-2.5 flex-1">
        <Waveform
          levels={levels}
          color={mine ? 'rgba(255,255,255,0.45)' : unheard ? colors.coral : colors.muted}
          playedColor={mine ? '#FFFFFF' : colors.teal}
          time={state?.time ?? 0}
          duration={total}
          playing={state?.status === 'playing'}
          rate={rate}
          active={!!state && state.status !== 'error'}
          onSeek={(ratio) => seekVoice(track, ratio)}
          onDrag={setDrag}
          onLongPress={onLongPress}
        />
        <View style={{ height: 20 * Math.max(1, PixelRatio.getFontScale()) }} className="mt-0.5 flex-row items-center justify-between">
          {state?.status === 'error' ? (
            <Text style={[text, { color: mine ? '#FFE3E5' : colors.coral }]}>No se pudo abrir</Text>
          ) : state || drag !== null ? (
            <>
              <Text style={text}>{clock(time)}</Text>
              <Text style={text}>−{clock(total - time)}</Text>
              <Pressable
                onPress={nextRate}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={`Velocidad ${rate}. Toca para cambiar`}
                className="active:opacity-60"
              >
                <View
                  className="min-w-[36px] items-center rounded-full px-2 py-0.5"
                  style={{ backgroundColor: mine ? 'rgba(255,255,255,0.22)' : colors.tealSoft }}
                >
                  <Text style={{ color: mine ? '#FFFFFF' : colors.tealDeep, fontSize: 11.5, fontWeight: '700' }}>
                    {rate}×
                  </Text>
                </View>
              </Pressable>
            </>
          ) : (
            <View className="flex-row items-center" accessible accessibilityLabel={`Dura ${clock(total)}${unheard ? ', sin escuchar' : ''}`}>
              <Text style={text}>{total ? clock(total) : 'Audio'}</Text>
              {unheard ? (
                <View style={{ width: 7, height: 7, borderRadius: 4, marginLeft: 6, backgroundColor: colors.coral }} />
              ) : null}
            </View>
          )}
        </View>
      </View>
      <View>
        <View className="h-8 w-8 overflow-hidden rounded-full bg-teal-soft dark:bg-teal-soft-dark">
          <AvatarFace avatarId={face?.avatarId} mood={face?.currentMood} size={32} />
        </View>
        <View
          className="absolute -bottom-1 -left-1 h-4 w-4 items-center justify-center rounded-full"
          style={{ backgroundColor: mine ? accent : colors.card }}
        >
          <Ionicons name="mic" size={11} color={mine ? '#FFFFFF' : unheard ? colors.coral : colors.teal} />
        </View>
      </View>
    </View>
  );
});
