import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Switch, View } from 'react-native';
import { useAppLock } from '../context/AppLockContext';
import { useTheme } from '../context/ThemeContext';
import { LOCK_TIMEOUT_OPTIONS } from '../services/appLockLogic';
import { success, tapLight } from '../utils/haptics';
import { Card, Divider, Txt } from './ui';

/** Ajustes → Privacidad y seguridad: bloqueo con huella, rostro o código del teléfono */
export function PrivacySecurityCard() {
  const { colors } = useTheme();
  const { settings, capability, refreshCapability, setEnabled, setTimeoutSeconds } = useAppLock();
  const [working, setWorking] = useState(false);

  // Si la persona agrega una huella en el teléfono y vuelve, se ve al instante
  useFocusEffect(
    useCallback(() => {
      refreshCapability().catch(() => undefined);
    }, [refreshCapability]),
  );

  const toggle = async (next: boolean) => {
    if (working) return;
    setWorking(true);
    try {
      if (await setEnabled(next)) success();
    } catch (e) {
      Alert.alert('No se pudo guardar', (e as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const available = capability?.available ?? false;
  const title = capability && available ? `Bloquear con ${capability.primary}` : 'Bloqueo de la app';

  return (
    <Card className="mt-4">
      <View className="mb-3 flex-row items-center">
        <Ionicons name="shield-checkmark" size={20} color={colors.teal} />
        <Txt variant="heading" className="ml-2">
          Privacidad y seguridad
        </Txt>
      </View>
      <Divider className="mb-3" />

      <View className="flex-row items-center">
        <Ionicons name={capability?.icon ?? 'finger-print'} size={26} color={colors.teal} />
        <View className="ml-3 flex-1">
          <Txt className="font-semibold">{title}</Txt>
          <Txt variant="caption" tone="muted">
            Pide verificar que eres tú al abrir Nosotros. Tu sesión sigue iniciada.
          </Txt>
        </View>
        {working || !capability ? (
          <ActivityIndicator color={colors.teal} />
        ) : (
          <Switch
            value={settings.enabled}
            onValueChange={toggle}
            disabled={!available && !settings.enabled}
            trackColor={{ true: colors.teal, false: colors.line }}
            thumbColor="#FFFFFF"
            accessibilityLabel="Bloqueo de la app"
          />
        )}
      </View>

      {capability ? (
        <Txt variant="caption" tone="muted" className="mt-3">
          {available
            ? `Disponible en este teléfono: ${capability.methods.join(', ')}.`
            : 'Este teléfono no tiene huella, rostro ni código configurados. Agrega uno en los ajustes del teléfono para usar el bloqueo.'}
        </Txt>
      ) : null}

      {settings.enabled ? (
        <View className="mt-4">
          <Txt className="mb-1 font-semibold">Bloquear al salir</Txt>
          {LOCK_TIMEOUT_OPTIONS.map((o) => {
            const active = settings.timeout === o.value;
            return (
              <Pressable
                key={o.value}
                onPress={() => {
                  if (active) return;
                  tapLight();
                  setTimeoutSeconds(o.value).catch((e: Error) => Alert.alert('No se pudo guardar', e.message));
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                className="flex-row items-center py-2.5"
              >
                <Ionicons
                  name={active ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={active ? colors.teal : colors.muted}
                />
                <Txt className="ml-3">{o.label}</Txt>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <Txt variant="caption" tone="muted" className="mt-3">
        Se guarda solo en este teléfono. Nosotros no recibe ni guarda tu huella ni tu rostro: los verifica tu
        teléfono.
      </Txt>
    </Card>
  );
}
