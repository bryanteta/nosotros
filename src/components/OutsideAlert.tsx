import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, Text, Vibration, View } from 'react-native';
import { startAlarm, stopAlarm } from '../../modules/nosotros-alarm';
import { useAppLock } from '../context/AppLockContext';
import { useCouple } from '../context/CoupleContext';
import { firstName } from '../utils/format';
import { friendly } from '../utils/errors';

/** Ventana a pantalla completa cuando la pareja está afuera esperando. */
export function OutsideAlert() {
  const { incomingOutside, partner, answerOutside, dismissOutside } = useCouple();
  const [sending, setSending] = useState(false);
  const visible = !!incomingOutside;
  // Con la app bloqueada la alarma suena igual, pero la ventana espera al desbloqueo
  const { locked } = useAppLock();

  // Suena como despertador mientras la ventana está abierta (si el APK lo permite;
  // si no, al menos vibra en bucle)
  const name = firstName(partner?.displayName);
  useEffect(() => {
    if (!visible) return undefined;
    const ringing = startAlarm(`🚪 ${name} está afuera`, 'Te está esperando en la puerta');
    if (!ringing) Vibration.vibrate(Platform.OS === 'android' ? [0, 900, 500] : [0, 500, 500], true);
    return () => {
      stopAlarm();
      Vibration.cancel();
    };
  }, [visible, name]);

  const answer = async () => {
    setSending(true);
    try {
      await answerOutside();
    } catch (e) {
      Alert.alert('No se pudo avisar', friendly(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible && !locked} animationType="fade" transparent statusBarTranslucent onRequestClose={dismissOutside}>
      <View className="flex-1 items-center justify-center bg-coral px-8">
        <Text style={{ fontSize: 96 }}>🚪</Text>
        <Text className="mt-4 text-center font-display text-[34px] leading-[40px] text-white">{name} está afuera</Text>
        <Text className="mt-3 text-center text-base text-white/90">Te está esperando en la puerta</Text>

        <Pressable
          onPress={answer}
          disabled={sending}
          accessibilityRole="button"
          accessibilityLabel="Ya voy"
          className="mt-12 h-16 w-full items-center justify-center rounded-full bg-white active:scale-[0.97]"
        >
          {sending ? (
            <ActivityIndicator color="#E26D74" />
          ) : (
            <Text className="text-xl font-bold text-coral">¡Ya voy! 🏃</Text>
          )}
        </Pressable>

        <Pressable onPress={dismissOutside} accessibilityRole="button" className="mt-5 p-3">
          <Text className="text-base text-white/80">Cerrar</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
