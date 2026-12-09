import React, { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ARRIVED_MESSAGE } from '../constants/pokes';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { firstName } from '../utils/format';
import { toastIn, toastOut } from '../utils/motion';
import { AvatarFace } from './Avatar';
import { Txt } from './ui';

const DURATION = 4500;

/** Tarjeta flotante común a todos los avisos dentro de la app. */
function Toast({
  id,
  title,
  body,
  accent,
  badge,
  onDismiss,
}: {
  id: string;
  title: string;
  body: string;
  accent: string;
  badge: string;
  onDismiss: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { partner } = useCouple();
  const progress = useSharedValue(1);

  useEffect(() => {
    progress.value = 1;
    progress.value = withTiming(0, { duration: DURATION, easing: Easing.linear });
    const t = setTimeout(onDismiss, DURATION);
    return () => clearTimeout(t);
  }, [id, onDismiss, progress]);

  const barStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  return (
    <Animated.View
      key={id}
      entering={toastIn}
      exiting={toastOut}
      style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 6 }}
      pointerEvents="box-none"
    >
      <Pressable onPress={onDismiss} accessibilityRole="alert" accessibilityLabel={`${title}. ${body}`}>
        <View
          className="overflow-hidden rounded-2xl bg-card dark:bg-card-dark"
          style={{
            shadowColor: '#000',
            shadowOpacity: 0.18,
            shadowRadius: 18,
            shadowOffset: { width: 0, height: 8 },
            elevation: 10,
          }}
        >
          <View className="flex-row items-center px-3.5 py-3">
            <View>
              <AvatarFace avatarId={partner?.avatarId} mood={partner?.currentMood ?? 'happy'} size={44} />
              <View
                className="absolute -bottom-1 -right-1 h-6 w-6 items-center justify-center rounded-full border-2 border-card dark:border-card-dark"
                style={{ backgroundColor: accent }}
              >
                <Text style={{ fontSize: 11 }}>{badge}</Text>
              </View>
            </View>
            <View className="ml-3 flex-1">
              <Txt className="font-bold" numberOfLines={1}>
                {title}
              </Txt>
              <Txt variant="caption" tone="muted" numberOfLines={2} className="mt-0.5">
                {body}
              </Txt>
            </View>
            <Txt variant="caption" tone="muted" className="ml-2 self-start">
              ahora
            </Txt>
          </View>
          <View className="h-[3px] w-full" style={{ backgroundColor: colors.line }}>
            <Animated.View className="h-full" style={[{ backgroundColor: accent }, barStyle]} />
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

/** Aviso en la app cuando llega un toque de la pareja (con la app abierta). */
export function PokeToast() {
  const { incomingPoke, dismissIncomingPoke, partner } = useCouple();
  const { colors } = useTheme();
  if (!incomingPoke) return null;

  const name = firstName(partner?.displayName);
  const arrived = incomingPoke.message === ARRIVED_MESSAGE;
  const isBuzz = incomingPoke.type === 'buzz';

  return (
    <Toast
      id={incomingPoke.id}
      title={arrived ? `${name} llegó a casa` : isBuzz ? `${name} te mandó un zumbido` : `${name} te mandó un toque`}
      body={arrived ? '¡Ya está en casa, sana y salva! 💕' : incomingPoke.message}
      accent={arrived ? colors.teal : colors.coral}
      badge={arrived ? '🏠' : isBuzz ? '⚡' : '💌'}
      onDismiss={dismissIncomingPoke}
    />
  );
}

/** Aviso en la app por lo que hace la pareja: estado, foto, calendario, avatar. */
export function ActivityToast() {
  const { activity, dismissActivity, incomingPoke } = useCouple();
  const { colors } = useTheme();
  // Un toque tiene prioridad: se muestra uno a la vez
  if (!activity || incomingPoke) return null;

  return (
    <Toast
      id={activity.id}
      title={activity.title}
      body={activity.body}
      accent={colors.teal}
      badge={activity.emoji}
      onDismiss={dismissActivity}
    />
  );
}
