import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useTheme } from '../../context/ThemeContext';
import type { ChatDisplayStatus } from '../../types/chat';
import { Txt } from '../ui';

export function DateSeparator({ label }: { label: string }) {
  return (
    <View className="my-3 items-center" accessibilityRole="header">
      <View className="rounded-full bg-teal-soft px-3 py-1 dark:bg-teal-soft-dark">
        <Txt variant="caption" tone="teal" className="font-semibold">
          {label}
        </Txt>
      </View>
    </View>
  );
}

export function UnreadSeparator({ count }: { count: number }) {
  return (
    <View className="my-2 flex-row items-center px-2">
      <View className="h-px flex-1 bg-coral/40" />
      <Txt variant="caption" tone="coral" className="mx-2 font-semibold">
        {count === 1 ? '1 mensaje nuevo' : `${count} mensajes nuevos`}
      </Txt>
      <View className="h-px flex-1 bg-coral/40" />
    </View>
  );
}

const STATUS_LABEL: Record<ChatDisplayStatus, string> = {
  pending: 'Pendiente, se enviará al tener conexión',
  sending: 'Enviando',
  sent: 'Enviado',
  delivered: 'Entregado',
  read: 'Leído',
  failed: 'No se pudo enviar',
};

/** ✓ enviado, ✓✓ entregado, ✓✓ de color leído. Solo con confirmación real. */
export function MessageStatus({ status, onBubble }: { status: ChatDisplayStatus; onBubble: boolean }) {
  const { colors } = useTheme();
  const base = onBubble ? 'rgba(255,255,255,0.8)' : colors.muted;
  let icon: React.ComponentProps<typeof Ionicons>['name'] = 'checkmark';
  let color = base;
  if (status === 'pending') icon = 'time-outline';
  else if (status === 'sending') icon = 'arrow-up-circle-outline';
  else if (status === 'failed') {
    icon = 'alert-circle';
    color = onBubble ? '#FFE3E5' : colors.coral;
  } else if (status === 'delivered') icon = 'checkmark-done';
  else if (status === 'read') {
    icon = 'checkmark-done';
    color = onBubble ? '#FFFFFF' : colors.teal;
  }
  return (
    <Ionicons
      name={icon}
      size={status === 'read' ? 16 : 14}
      color={color}
      accessibilityLabel={STATUS_LABEL[status]}
      style={{ marginLeft: 4, opacity: status === 'sent' || status === 'delivered' ? 0.85 : 1 }}
    />
  );
}

function Dot({ delay }: { delay: number }) {
  const { colors } = useTheme();
  const y = useSharedValue(0);
  useEffect(() => {
    y.value = withDelay(delay, withRepeat(withSequence(withTiming(-3, { duration: 260 }), withTiming(0, { duration: 260 })), -1));
  }, [y, delay]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.muted, marginHorizontal: 2 }, style]} />;
}

export function TypingIndicator({ name }: { name: string }) {
  return (
    <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} className="mb-1 ml-3 flex-row items-center self-start" accessibilityLabel={`${name} está escribiendo`}>
      <View className="flex-row items-center rounded-2xl rounded-bl-md border border-line bg-card px-3 py-3 dark:border-line-dark dark:bg-card-dark">
        <Dot delay={0} />
        <Dot delay={130} />
        <Dot delay={260} />
      </View>
    </Animated.View>
  );
}
