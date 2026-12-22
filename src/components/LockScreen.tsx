import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import type { LockCapability } from '../services/appLockLogic';

interface Props {
  capability: LockCapability | null;
  busy: boolean;
  error: string | null;
  /** Al cambiar, se abre el diálogo del sistema una sola vez */
  promptNonce: number;
  onUnlock: () => void;
}

/** Pantalla que tapa la app mientras está bloqueada. No muestra nada privado. */
export function LockScreen({ capability, busy, error, promptNonce, onUnlock }: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const unlockRef = useRef(onUnlock);
  unlockRef.current = onUnlock;

  useEffect(() => {
    if (promptNonce > 0) {
      // Un instante para que la pantalla se pinte antes del diálogo
      const t = setTimeout(() => unlockRef.current(), 250);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [promptNonce]);

  const icon = capability?.icon ?? 'finger-print';
  const method = capability?.primary ?? 'huella digital';

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.paper,
        paddingTop: insets.top,
        paddingBottom: insets.bottom + 24,
        paddingHorizontal: 32,
      }}
      accessibilityViewIsModal
    >
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Image
          source={require('../../assets/icon.png')}
          style={{ width: 88, height: 88, borderRadius: 24 }}
          accessibilityIgnoresInvertColors
          accessible
          accessibilityLabel="Logo de Nosotros"
        />
        <Text
          style={{ marginTop: 20, fontFamily: 'Fraunces_700Bold', fontSize: 30, color: colors.ink }}
          accessibilityRole="header"
        >
          Nosotros
        </Text>
        <Text style={{ marginTop: 8, fontSize: 16, color: colors.muted, textAlign: 'center' }}>
          Nuestros momentos, solo para ti
        </Text>

        <Pressable
          onPress={onUnlock}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Desbloquear con ${method}`}
          style={{
            marginTop: 56,
            width: 96,
            height: 96,
            borderRadius: 48,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.tealSoft,
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          {busy ? (
            <ActivityIndicator color={colors.teal} />
          ) : (
            <Ionicons name={icon} size={46} color={colors.teal} />
          )}
        </Pressable>

        <Text
          style={{ marginTop: 20, minHeight: 40, fontSize: 14, textAlign: 'center', color: error ? colors.coral : colors.muted }}
          accessibilityLiveRegion="polite"
        >
          {error ?? `Usa tu ${method} para entrar`}
        </Text>
      </View>

      <Pressable
        onPress={onUnlock}
        disabled={busy}
        accessibilityRole="button"
        style={{
          height: 54,
          borderRadius: 27,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: isDark ? colors.fill : colors.teal,
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '600' }}>Desbloquear</Text>
      </Pressable>
      <Text style={{ marginTop: 14, fontSize: 12, textAlign: 'center', color: colors.muted }}>
        Si no te reconoce, en el mismo aviso puedes usar el PIN, patrón o contraseña de tu teléfono.
      </Text>
    </View>
  );
}
