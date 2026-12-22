import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Switch, View } from 'react-native';
import { useAppLock } from '../context/AppLockContext';
import { useAuth } from '../context/AuthContext';
import { updateNotificationPrivacy } from '../services/db';
import {
  NOTIFICATION_PRIVACY_OPTIONS,
  effectivePrivacy,
  type NotificationPrivacy,
} from '../services/notificationPrivacy';
import { useTheme } from '../context/ThemeContext';
import { CAPTURE_OPTIONS, LOCK_TIMEOUT_OPTIONS, partnerCaptureLabel } from '../services/appLockLogic';
import { useCouple } from '../context/CoupleContext';
import { firstName } from '../utils/format';
import { success, tapLight } from '../utils/haptics';
import { Card, Divider, Txt } from './ui';
import { friendly } from '../utils/errors';

/** Ajustes → Privacidad y seguridad: bloqueo con huella, rostro o código del teléfono */
export function PrivacySecurityCard() {
  const { colors } = useTheme();
  const {
    settings,
    capability,
    refreshCapability,
    setEnabled,
    setTimeoutSeconds,
    privacy,
    setPrivacy,
    partnerCapture,
  } = useAppLock();
  const { partner } = useCouple();
  const partnerLabel = partnerCaptureLabel(partnerCapture);
  const partnerFirst = firstName(partner?.displayName) || 'Tu pareja';
  const { userDoc } = useAuth();
  const [working, setWorking] = useState(false);
  const [savingNotif, setSavingNotif] = useState(false);
  const notifLevel = effectivePrivacy(userDoc?.notificationPrivacy, settings.enabled);

  const saveNotif = async (level: NotificationPrivacy, silent = false) => {
    if (!userDoc) return;
    setSavingNotif(true);
    try {
      await updateNotificationPrivacy(userDoc.uid, level);
      if (!silent) tapLight();
    } catch (e) {
      if (!silent) Alert.alert('No se pudo guardar', friendly(e));
    } finally {
      setSavingNotif(false);
    }
  };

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
      if (await setEnabled(next)) {
        success();
        // Con el bloqueo activo, por defecto las notificaciones son discretas
        if (next && !userDoc?.notificationPrivacy) void saveNotif('generic', true);
      }
    } catch (e) {
      Alert.alert('No se pudo guardar', friendly(e));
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
                  setTimeoutSeconds(o.value).catch((e: Error) => Alert.alert('No se pudo guardar', friendly(e)));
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

      <Divider className="my-4" />

      {/* Apps recientes */}
      <View className="flex-row items-center">
        <Ionicons name="albums-outline" size={24} color={colors.teal} />
        <View className="ml-3 flex-1">
          <Txt className="font-semibold">Ocultar en apps recientes</Txt>
          <Txt variant="caption" tone="muted">
            Al minimizar Nosotros, la vista de apps recientes no muestra conversaciones ni fotos.
          </Txt>
        </View>
        <Switch
          value={privacy.hideInRecents}
          onValueChange={(v) => {
            tapLight();
            setPrivacy({ hideInRecents: v }).catch((e: Error) => Alert.alert('No se pudo guardar', friendly(e)));
          }}
          trackColor={{ true: colors.teal, false: colors.line }}
          thumbColor="#FFFFFF"
          accessibilityLabel="Ocultar en apps recientes"
        />
      </View>

      {/* Capturas de pantalla */}
      <Txt className="mt-5 font-semibold">Capturas y grabaciones de pantalla</Txt>
      <Txt variant="caption" tone="muted" className="mb-1">
        Se aplica en los dos teléfonos: si cualquiera de los dos bloquea una parte, queda bloqueada para ambos.
      </Txt>
      {partnerLabel ? (
        <View className="my-2 flex-row items-center rounded-xl bg-teal-soft p-3 dark:bg-teal-soft-dark">
          <Ionicons name="lock-closed" size={16} color={colors.tealDeep} />
          <Txt variant="caption" tone="teal" className="ml-2 flex-1 text-[13px]">
            {partnerFirst} bloqueó las capturas en {partnerLabel}. También se aplica en este teléfono.
          </Txt>
        </View>
      ) : null}
      {CAPTURE_OPTIONS.map((o) => {
        const active = privacy.capture === o.value;
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              if (active) return;
              tapLight();
              setPrivacy({ capture: o.value }).catch((e: Error) => Alert.alert('No se pudo guardar', friendly(e)));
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
      <Txt variant="caption" tone="muted" className="mt-1">
        {Platform.OS === 'android'
          ? 'En Android, las capturas y grabaciones de las pantallas protegidas salen en negro. '
          : 'En iPhone, las pantallas protegidas se ocultan en capturas y grabaciones (iOS 13 o posterior). '}
        Tu pareja necesita la versión más reciente de Nosotros para que se aplique en su teléfono. Nada impide
        fotografiar la pantalla con otro dispositivo.
      </Txt>

      {/* Notificaciones */}
      <View className="mb-1 mt-5 flex-row items-center">
        <Txt className="flex-1 font-semibold">Contenido de las notificaciones</Txt>
        {savingNotif ? <ActivityIndicator color={colors.teal} /> : null}
      </View>
      {NOTIFICATION_PRIVACY_OPTIONS.map((o) => {
        const active = notifLevel === o.value;
        return (
          <Pressable
            key={o.value}
            disabled={savingNotif}
            onPress={() => {
              if (!active || !userDoc?.notificationPrivacy) void saveNotif(o.value);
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
            <View className="ml-3 flex-1">
              <Txt>{o.label}</Txt>
              <Txt variant="caption" tone="muted">
                {o.example}
              </Txt>
            </View>
          </Pressable>
        );
      })}
      <Txt variant="caption" tone="muted" className="mt-1">
        Se aplica a lo que te llega a ti en todos tus teléfonos. Los avisos del chat los arma el servidor; los demás, la
        app de tu pareja, que necesita la versión 1.2.0 o posterior.
      </Txt>

      <Txt variant="caption" tone="muted" className="mt-3">
        El bloqueo y las apps recientes se guardan solo en este teléfono. Nosotros no recibe ni guarda tu huella ni tu
        rostro: los verifica tu teléfono.
      </Txt>
    </Card>
  );
}
