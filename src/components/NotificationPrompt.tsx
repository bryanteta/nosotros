import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getNotificationStatus, type NotificationStatus } from '../services/notifications';
import { success } from '../utils/haptics';
import { Button, Txt } from './ui';
import { friendly } from '../utils/errors';

/**
 * Aviso que aparece si este teléfono no puede recibir notificaciones con la
 * app cerrada: permiso denegado o sin token registrado.
 */
export function NotificationPrompt() {
  const { userDoc, enableNotifications } = useAuth();
  const { colors } = useTheme();
  const [status, setStatus] = useState<NotificationStatus | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    getNotificationStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  // Revisa al abrir y cada vez que se vuelve a la app (por ejemplo desde Ajustes del sistema)
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  // Si el permiso ya está concedido pero falta el token, intenta registrarlo solo
  const granted = status?.granted ?? false;
  const hasToken = !!userDoc?.pushToken;
  useEffect(() => {
    if (granted && !hasToken) {
      enableNotifications().catch((e: Error) => setError(friendly(e)));
    }
  }, [granted, hasToken, enableNotifications]);

  if (!status || (granted && hasToken)) return null;

  const activate = async () => {
    setError(null);
    if (!status.granted && !status.canAskAgain) {
      // Android ya no vuelve a preguntar: hay que activarlo en Ajustes del sistema
      Linking.openSettings();
      return;
    }
    setWorking(true);
    try {
      await enableNotifications();
      success();
      refresh();
    } catch (e) {
      setError(friendly(e));
      refresh();
    } finally {
      setWorking(false);
    }
  };

  const needsSettings = !status.granted && !status.canAskAgain;

  return (
    <View className="mx-5 mt-3 rounded-xl border border-coral bg-coral-soft p-3 dark:bg-coral-soft-dark">
      <View className="flex-row items-start">
        <Ionicons name="notifications-off" size={20} color={colors.coral} style={{ marginTop: 2 }} />
        <View className="ml-2 flex-1">
          <Txt className="font-semibold">Activa las notificaciones</Txt>
          <Txt variant="caption" tone="muted" className="mt-0.5">
            {needsSettings
              ? 'Están bloqueadas. Ábrelas en Ajustes → Notificaciones y actívalas para recibir toques con la app cerrada.'
              : 'Sin ellas, los toques, zumbidos y el “Llegué a casa” solo te llegan con la app abierta.'}
          </Txt>
          {error ? (
            <Txt variant="caption" tone="coral" className="mt-1">
              {error}
            </Txt>
          ) : null}
        </View>
      </View>
      <Button
        title={needsSettings ? 'Abrir ajustes' : granted ? 'Reintentar' : 'Activar notificaciones'}
        icon={needsSettings ? 'settings-outline' : 'notifications'}
        size="sm"
        onPress={activate}
        loading={working}
        className="mt-2"
      />
    </View>
  );
}
