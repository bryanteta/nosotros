import { Ionicons } from '@expo/vector-icons';
import React, { memo, useEffect, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../../context/ThemeContext';
import { useMotion } from '../../hooks/useMotion';
import type { Activity, HeaderState } from '../../services/chatPresence';
import type { MoodKey } from '../../types';
import { AvatarFace } from '../Avatar';
import { Txt } from '../ui';

const GREEN = '#34B46F';
const ROW = 46;

// ─── Encabezado ──────────────────────────────────────────────────────────────

/** Punto verde sobre el avatar: no ocupa sitio, así que el nombre no se mueve */
export function OnlineDot({ on }: { on: boolean }) {
  const { colors } = useTheme();
  const motion = useMotion();
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    v.value = motion ? withTiming(on ? 1 : 0, { duration: 220 }) : on ? 1 : 0;
  }, [on, motion, v]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ scale: v.value }] }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          right: -1,
          bottom: -1,
          width: 13,
          height: 13,
          borderRadius: 7,
          borderWidth: 2,
          borderColor: colors.card,
          backgroundColor: GREEN,
        },
        style,
      ]}
    />
  );
}

/** Línea de estado de alto fijo: el texto nuevo entra mientras el anterior sale */
export const StatusLine = memo(function StatusLine({ state }: { state: HeaderState }) {
  const { colors } = useTheme();
  const motion = useMotion();
  // Alto fijo, pero según la letra del teléfono: con letra grande se cortaba
  const height = 18 * Math.max(1, useWindowDimensions().fontScale);
  const color = state.tone === 'alert' ? colors.coral : state.tone === 'live' ? colors.teal : colors.muted;
  return (
    <View
      style={{ height, overflow: 'hidden' }}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={state.label}
    >
      <Animated.View
        key={state.key}
        entering={motion ? FadeInDown.duration(200) : undefined}
        exiting={motion ? FadeOutUp.duration(140) : undefined}
        style={{ position: 'absolute', left: 0, right: 0, height, flexDirection: 'row', alignItems: 'center' }}
      >
        {state.key === 'recording' ? <Ionicons name="mic" size={12} color={color} style={{ marginRight: 3 }} /> : null}
        <Text style={{ fontSize: 12, lineHeight: 17, color, flexShrink: 1 }} numberOfLines={1}>
          {state.label}
        </Text>
      </Animated.View>
    </View>
  );
});

// ─── Escribiendo / grabando ──────────────────────────────────────────────────

function Dot({ index, motion }: { index: number; motion: boolean }) {
  const { colors } = useTheme();
  const v = useSharedValue(0);
  useEffect(() => {
    if (!motion) {
      v.value = 0;
      return;
    }
    // Un turno por punto y una pausa común: suben uno detrás de otro
    v.value = withDelay(
      index * 150,
      withRepeat(
        withSequence(withTiming(1, { duration: 220 }), withTiming(0, { duration: 220 }), withDelay(460, withTiming(0))),
        -1,
      ),
    );
    return () => cancelAnimation(v);
  }, [index, motion, v]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.45 + v.value * 0.55,
    transform: [{ translateY: -4 * v.value }],
  }));
  return (
    <Animated.View
      style={[{ width: 7, height: 7, borderRadius: 4, marginHorizontal: 2, backgroundColor: colors.muted }, style]}
    />
  );
}

const BARS = [
  { low: 0.35, high: 0.8, ms: 340 },
  { low: 0.25, high: 1, ms: 420 },
  { low: 0.45, high: 0.7, ms: 300 },
  { low: 0.2, high: 0.95, ms: 460 },
  { low: 0.35, high: 0.75, ms: 380 },
  { low: 0.25, high: 0.9, ms: 320 },
  { low: 0.4, high: 0.65, ms: 440 },
];
function Bar({ low, high, ms, motion }: (typeof BARS)[number] & { motion: boolean }) {
  const { colors } = useTheme();
  const v = useSharedValue(low);
  useEffect(() => {
    if (!motion) {
      v.value = (low + high) / 2;
      return;
    }
    v.value = low;
    v.value = withRepeat(withTiming(high, { duration: ms, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(v);
  }, [low, high, ms, motion, v]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: v.value }] }));
  return (
    <Animated.View
      style={[{ width: 3, height: 18, borderRadius: 2, marginHorizontal: 1.5, backgroundColor: colors.teal }, style]}
    />
  );
}

type Shown = 'typing' | 'recording';
const shownFor = (a: Activity | null): Shown | null =>
  a === 'typing' || a === 'reply' ? 'typing' : a === 'recording' ? 'recording' : null;

/**
 * Burbuja de la pareja al final de la lista. Está siempre montada y abre o cierra su propio
 * espacio, para que los mensajes no salten. Las ondas son decorativas: no reflejan su voz.
 */
export const PartnerActivity = memo(function PartnerActivity({
  activity,
  name,
  avatarId,
  mood,
}: {
  activity: Activity | null;
  name: string;
  avatarId?: string | null;
  mood?: MoodKey;
}) {
  const motion = useMotion();
  const now = shownFor(activity);
  // Mientras sale conserva lo último que mostraba
  const [last, setLast] = useState<Shown | null>(now);
  const v = useSharedValue(now ? 1 : 0);
  useEffect(() => {
    if (now) setLast(now);
    v.value = motion ? withTiming(now ? 1 : 0, { duration: now ? 220 : 170 }) : now ? 1 : 0;
    if (now) return;
    const t = setTimeout(() => setLast(null), motion ? 190 : 0);
    return () => clearTimeout(t);
  }, [now, motion, v]);
  const space = useAnimatedStyle(() => ({ height: ROW * v.value, opacity: v.value }));
  const pop = useAnimatedStyle(() => ({ transform: [{ translateY: 10 * (1 - v.value) }, { scale: 0.92 + 0.08 * v.value }] }));
  const shown = now ?? last;
  return (
    <Animated.View style={[{ overflow: 'hidden' }, space]} pointerEvents="none">
      {shown ? (
        <Animated.View
          accessible
          accessibilityLabel={`${name} está ${shown === 'typing' ? 'escribiendo' : 'grabando un audio'}`}
          className="absolute bottom-1 left-3 flex-row items-end"
          style={[{ transformOrigin: 'left bottom' }, pop]}
        >
          <View className="mr-1.5 h-7 w-7 overflow-hidden rounded-full bg-teal-soft dark:bg-teal-soft-dark">
            <AvatarFace avatarId={avatarId} mood={mood} size={28} />
          </View>
          <View className="h-9 flex-row items-center rounded-2xl rounded-bl-md border border-line bg-card px-3 dark:border-line-dark dark:bg-card-dark">
            {shown === 'typing' ? (
              [0, 1, 2].map((i) => <Dot key={i} index={i} motion={motion} />)
            ) : (
              <>
                <Mic />
                {BARS.map((b, i) => (
                  // Al parar se congelan en el acto; el resto es solo la salida
                  <Bar key={i} {...b} motion={motion && now === 'recording'} />
                ))}
              </>
            )}
          </View>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
});
function Mic() {
  const { colors } = useTheme();
  return <Ionicons name="mic" size={16} color={colors.coral} style={{ marginRight: 6 }} />;
}

// ─── Corazón ─────────────────────────────────────────────────────────────────

/** Corazón junto al nombre. `resting`: acaba de enviarse y hay que esperar */
export function HeartButton({ name, resting, send }: { name: string; resting: boolean; send: () => void }) {
  const { colors } = useTheme();
  const motion = useMotion();
  const v = useSharedValue(1);
  useEffect(() => {
    if (!motion || resting) {
      v.value = motion ? withTiming(1, { duration: 150 }) : 1;
      return;
    }
    v.value = withRepeat(
      withSequence(
        withTiming(1.14, { duration: 140 }),
        withTiming(1, { duration: 160 }),
        withTiming(1.09, { duration: 130 }),
        withTiming(1, { duration: 220 }),
        withDelay(1300, withTiming(1, { duration: 1 })),
      ),
      -1,
    );
    return () => cancelAnimation(v);
  }, [motion, resting, v]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: v.value }] }));
  return (
    <Animated.View entering={motion ? FadeIn.duration(220) : undefined} exiting={motion ? FadeOut.duration(160) : undefined}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Enviar un corazón a ${name}`}
        accessibilityState={{ disabled: resting }}
        disabled={resting}
        hitSlop={{ top: 12, bottom: 14, left: 6, right: 10 }}
        className="h-6 w-7 items-center justify-center"
        onPress={send}
      >
        <Animated.View style={style}>
          <Ionicons name="heart" size={17} color={colors.coral} style={{ opacity: resting ? 0.4 : 1 }} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

function Rising({ size, x, delay, color }: { size: number; x: number; delay: number; color: string }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(delay, withTiming(1, { duration: 1500, easing: Easing.out(Easing.cubic) }));
    return () => cancelAnimation(v);
  }, [delay, v]);
  const style = useAnimatedStyle(() => ({
    opacity: v.value === 0 ? 0 : v.value < 0.6 ? 0.95 : 0.95 * (1 - (v.value - 0.6) / 0.4),
    transform: [
      { translateX: x + Math.sin(v.value * Math.PI * 2) * 8 },
      { translateY: -210 * v.value },
      { scale: 0.4 + Math.min(1, v.value * 3) * 0.6 },
    ],
  }));
  return (
    <Animated.View style={[{ position: 'absolute', bottom: 0 }, style]}>
      <Ionicons name="heart" size={size} color={color} />
    </Animated.View>
  );
}

const BURST = [
  { size: 64, x: 0, delay: 0 },
  { size: 28, x: -58, delay: 130 },
  { size: 22, x: 54, delay: 210 },
  { size: 18, x: -22, delay: 320 },
];
/** Corazones que suben sobre el chat sin bloquear los toques. Monta uno nuevo con otra `key`. */
export function HeartBurst({ mine }: { mine: boolean }) {
  const { colors } = useTheme();
  const motion = useMotion();
  if (!motion) return null;
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: 0, right: 0, bottom: 70, alignItems: 'center' }}
    >
      {(mine ? BURST.slice(1) : BURST).map((h) => (
        <Rising key={h.x} {...h} color={colors.coral} />
      ))}
    </View>
  );
}

/** Aviso breve con la opción de devolverlo */
export function HeartNotice({ name, canReturn, giveBack }: { name: string; canReturn: boolean; giveBack: () => void }) {
  const { colors } = useTheme();
  const motion = useMotion();
  return (
    <Animated.View
      entering={motion ? FadeInDown.duration(220) : undefined}
      exiting={motion ? FadeOut.duration(180) : undefined}
      pointerEvents="box-none"
      style={{ position: 'absolute', top: 10, left: 16, right: 16, alignItems: 'center' }}
    >
      <Pressable
        onPress={giveBack}
        disabled={!canReturn}
        accessibilityRole="button"
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${name} te envió un corazón.${canReturn ? ' Toca para devolverlo' : ''}`}
        className="min-h-[44px] max-w-full flex-row items-center rounded-full border border-line bg-card px-4 py-2 active:opacity-70 dark:border-line-dark dark:bg-card-dark"
        style={{ elevation: 3 }}
      >
        <Ionicons name="heart" size={18} color={colors.coral} />
        <Txt className="ml-2 shrink" numberOfLines={1}>
          {name} te envió un corazón
        </Txt>
        {canReturn ? (
          <Txt tone="coral" className="ml-2 font-semibold">
            Devolver
          </Txt>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}
