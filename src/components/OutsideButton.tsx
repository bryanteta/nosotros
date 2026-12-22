import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { OUTSIDE_MAX_ATTEMPTS } from '../constants/pokes';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { firstName } from '../utils/format';
import { tapHeavy } from '../utils/haptics';
import { PressableScale } from './PressableScale';
import { Txt } from './ui';

/**
 * "Estoy afuera": en el teléfono de la pareja suena como alarma (aunque esté en
 * silencio) y se repite cada 30 s hasta que toque "¡Ya voy!".
 */
export function OutsideButton({ variant = 'card' }: { variant?: 'card' | 'compact' }) {
  const { partner, outside, startOutside, cancelOutside } = useCouple();
  const { colors, isDark } = useTheme();
  const name = firstName(partner?.displayName);

  // Si su teléfono no puede recibir la alarma, que se note (no solo un texto pequeño)
  const shownError = React.useRef<number | null>(null);
  useEffect(() => {
    if (outside?.status !== 'error' || shownError.current === outside.startedAt) return;
    shownError.current = outside.startedAt;
    Alert.alert(
      `No le sonó la alarma a ${name}`,
      `${outside.error ?? 'No se pudo enviar.'}\n\nSi abre la app sí lo verá. Para que suene con la app cerrada, ${name} debe abrir Nosotros → Ajustes → activar notificaciones.`,
    );
  }, [outside, name]);

  // "Ya viene" / "no contestó" se quitan solos después de un rato
  useEffect(() => {
    if (!outside || (outside.status !== 'answered' && outside.status !== 'error')) return undefined;
    const t = setTimeout(cancelOutside, outside.status === 'answered' ? 15_000 : 8_000);
    return () => clearTimeout(t);
  }, [outside, cancelOutside]);

  const start = () => {
    if (!partner) return;
    tapHeavy();
    startOutside();
  };

  const status = outside?.status;
  const active = status === 'sending' || status === 'waiting';

  const label = (() => {
    switch (status) {
      case 'sending':
        return 'Avisando…';
      case 'waiting':
        return `Sonando en su teléfono (${outside!.attempts}/${OUTSIDE_MAX_ATTEMPTS})`;
      case 'answered':
        return `¡${name} ya viene! 🏃`;
      case 'timeout':
        return `${name} no contestó`;
      case 'error':
        return 'No se pudo avisar';
      default:
        return 'Estoy afuera';
    }
  })();

  const caption = (() => {
    switch (status) {
      case 'waiting':
      case 'sending':
        return 'Se repite cada 30 s hasta que toque "¡Ya voy!". Deja la app abierta.';
      case 'answered':
        return 'Vio tu aviso y va a abrirte';
      case 'timeout':
        return 'Sonó 10 veces sin respuesta. Toca para volver a intentar.';
      case 'error':
        return outside?.error ?? 'Revisa tu conexión';
      default:
        return 'Le suena como alarma aunque tenga el teléfono en silencio';
    }
  })();

  const onPress = () => {
    if (active) {
      Alert.alert('¿Ya te abrieron?', 'Se dejará de avisar.', [
        { text: 'Seguir avisando', style: 'cancel' },
        { text: 'Dejar de avisar', onPress: cancelOutside },
      ]);
      return;
    }
    start();
  };

  if (variant === 'compact') {
    return (
      <PressableScale
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        className="h-12 flex-row items-center rounded-lg border border-coral bg-coral-soft px-4 dark:border-outside-line dark:bg-outside-dark"
        style={isDark ? { shadowColor: '#D23A3A', shadowOpacity: 0.5, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 } : undefined}
      >
        {status === 'sending' ? (
          <ActivityIndicator color={isDark ? '#FFFFFF' : colors.coral} />
        ) : (
          <>
            <Text className="mr-1.5 text-base">{status === 'answered' ? '🏃' : active ? '🔔' : '🚪'}</Text>
            <Txt tone={isDark ? 'white' : 'coral'} className="font-semibold">
              {status === 'answered' ? '¡Ya viene!' : active ? `Sonando ${outside!.attempts}/${OUTSIDE_MAX_ATTEMPTS}` : 'Afuera'}
            </Txt>
          </>
        )}
      </PressableScale>
    );
  }

  return (
    <View className="rounded-xl border-2 border-coral dark:border-outside-line bg-coral-soft dark:bg-coral-soft-dark p-4">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        className="flex-row items-center"
      >
        <View className="h-12 w-12 items-center justify-center rounded-full bg-coral">
          {status === 'sending' ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text className="text-2xl">{status === 'answered' ? '🏃' : active ? '🔔' : '🚪'}</Text>
          )}
        </View>
        <View className="ml-3 flex-1">
          <Txt className="font-bold" tone="coral">
            {label}
          </Txt>
          <Txt variant="caption" tone="muted">
            {caption}
          </Txt>
        </View>
        <Ionicons name={active ? 'close-circle-outline' : 'notifications'} size={22} color={colors.coral} />
      </Pressable>
    </View>
  );
}
