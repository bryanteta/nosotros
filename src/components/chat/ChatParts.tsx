import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';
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

/**
 * ✓ enviado, ✓✓ entregado, ✓✓ de color leído. Solo con confirmación real.
 * El cambio de un estado a otro se funde; al montarse (recorrer el historial) no se anima.
 */
export function MessageStatus({
  status,
  onBubble,
  motion = false,
}: {
  status: ChatDisplayStatus;
  onBubble: boolean;
  motion?: boolean;
}) {
  const { colors } = useTheme();
  const show = useRef(new Animated.Value(1)).current;
  const last = useRef(status);
  useEffect(() => {
    if (last.current === status) return;
    last.current = status;
    if (!motion) return;
    show.setValue(0);
    const change = Animated.timing(show, { toValue: 1, duration: 240, useNativeDriver: true });
    change.start();
    return () => change.stop();
  }, [status, motion, show]);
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
    <Animated.View
      style={{
        marginLeft: 4,
        // Ancho fijo: la hora no se mueve al cambiar de estado
        width: 16,
        alignItems: 'center',
        opacity: show.interpolate({ inputRange: [0, 1], outputRange: [0.15, 1] }),
        transform: [{ scale: show.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
      }}
    >
      <Ionicons
        name={icon}
        size={status === 'read' ? 16 : 14}
        color={color}
        accessibilityLabel={STATUS_LABEL[status]}
        style={{ opacity: status === 'sent' || status === 'delivered' ? 0.85 : 1 }}
      />
    </Animated.View>
  );
}
