import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { PressableScale } from './PressableScale';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { sendArrivedHome } from '../services/db';
import { firstName } from '../utils/format';
import { success, tapHeavy } from '../utils/haptics';
import { Txt } from './ui';
import { friendly } from '../utils/errors';

const COOLDOWN_MS = 10_000;

/** Botón "Llegué a casa": hace vibrar fuerte el teléfono de la pareja. */
export function ArrivedHomeButton({ variant = 'card' }: { variant?: 'card' | 'compact' }) {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const { colors, isDark } = useTheme();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const lastSent = useRef(0);

  useEffect(() => {
    if (!sent) return undefined;
    const t = setTimeout(() => setSent(false), 4000);
    return () => clearTimeout(t);
  }, [sent]);

  const send = async () => {
    if (!userDoc || !partner || !couple || sending) return;
    if (Date.now() - lastSent.current < COOLDOWN_MS) {
      Alert.alert('Ya le avisaste', `${firstName(partner.displayName)} ya sabe que llegaste 🏠`);
      return;
    }
    tapHeavy();
    setSending(true);
    try {
      await sendArrivedHome({ coupleId: couple.coupleId, sender: userDoc, receiver: partner });
      lastSent.current = Date.now();
      success();
      setSent(true);
    } catch (e) {
      Alert.alert('No se pudo avisar', friendly(e));
    } finally {
      setSending(false);
    }
  };

  if (variant === 'compact') {
    return (
      <PressableScale
        onPress={send}
        disabled={sending}
        accessibilityRole="button"
        accessibilityLabel="Avisar que llegué a casa"
        className="h-12 flex-row items-center rounded-lg border border-teal bg-teal-soft px-4 dark:border-arrived-line dark:bg-arrived-dark"
        style={isDark ? { shadowColor: '#0B8F5A', shadowOpacity: 0.5, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 } : undefined}
      >
        {sending ? (
          <ActivityIndicator color={isDark ? '#FFFFFF' : colors.teal} />
        ) : (
          <>
            <Text className="mr-1.5 text-base">{sent ? '✅' : '🏠'}</Text>
            <Txt tone={isDark ? 'white' : 'teal'} className="font-semibold">
              {sent ? '¡Avisado!' : 'Llegué'}
            </Txt>
          </>
        )}
      </PressableScale>
    );
  }

  return (
    <PressableScale
      onPress={send}
      disabled={sending}
      accessibilityRole="button"
      accessibilityLabel="Avisar que llegué a casa"
      className="flex-row items-center rounded-xl border-2 border-teal bg-teal-soft p-4 dark:border-arrived-line dark:bg-teal-soft-dark"
    >
      <View className="h-12 w-12 items-center justify-center rounded-full bg-teal dark:bg-teal-fill">
        {sending ? <ActivityIndicator color="#FFFFFF" /> : <Text className="text-2xl">{sent ? '✅' : '🏠'}</Text>}
      </View>
      <View className="ml-3 flex-1">
        <Txt className="font-bold" tone="teal">
          {sent ? '¡Le avisaste que llegaste!' : 'Llegué a casa'}
        </Txt>
        <Txt variant="caption" tone="muted">
          Su teléfono vibrará fuerte aunque la app esté cerrada
        </Txt>
      </View>
      <Ionicons name="home" size={22} color={colors.teal} />
    </PressableScale>
  );
}
