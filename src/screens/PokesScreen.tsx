import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrivedHomeButton } from '../components/ArrivedHomeButton';
import { useKeyboardOverlap } from '../components/KeyboardScroll';
import { OutsideButton } from '../components/OutsideButton';
import { PressableScale } from '../components/PressableScale';
import { Card, Input, SectionTitle, Txt } from '../components/ui';
import { BUZZ_MESSAGE, CUSTOM_MESSAGE_MAX, PRESET_POKES } from '../constants/pokes';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { sendPoke } from '../services/db';
import type { PokeType } from '../types';
import { formatRelative, tsToDate } from '../utils/date';
import { firstName } from '../utils/format';
import { success, tapHeavy, tapMedium } from '../utils/haptics';
import { useNow } from '../utils/hooks';
import { friendly } from '../utils/errors';

export default function PokesScreen() {
  const { userDoc } = useAuth();
  const { couple, partner, recentPokes, unreadPokes, markPokesSeen } = useCouple();
  const isFocused = useIsFocused();
  const lastSentAt = useRef(0);

  // Al estar en esta pestaña, todo lo que llega cuenta como visto
  useEffect(() => {
    if (isFocused && unreadPokes > 0) markPokesSeen();
  }, [isFocused, unreadPokes, markPokesSeen]);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const box = useRef<View>(null);
  const keyboard = useKeyboardOverlap(box);
  const now = useNow(30_000);
  const [sending, setSending] = useState<string | null>(null);
  const [sentKey, setSentKey] = useState<string | null>(null);
  const [custom, setCustom] = useState('');

  const shake = useSharedValue(0);
  const buzzStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  useEffect(() => {
    if (!sentKey) return undefined;
    const t = setTimeout(() => setSentKey(null), 1400);
    return () => clearTimeout(t);
  }, [sentKey]);

  const partnerName = firstName(partner?.displayName);

  const send = async (key: string, type: PokeType, message: string) => {
    if (!userDoc || !partner || !couple) {
      Alert.alert('Un momento', 'Aún estamos conectando con tu pareja.');
      return;
    }
    if (sending) return;
    // Pausa de 5 s entre toques para no saturar a la pareja
    const wait = Math.ceil((lastSentAt.current + 5000 - Date.now()) / 1000);
    if (wait > 0) {
      Alert.alert('Con calma 💕', `Espera ${wait} s para mandar otro toque.`);
      return;
    }
    if (type === 'buzz') {
      tapHeavy();
      shake.value = withSequence(
        withTiming(-8, { duration: 50 }),
        withTiming(8, { duration: 50 }),
        withTiming(-6, { duration: 50 }),
        withTiming(6, { duration: 50 }),
        withTiming(0, { duration: 50 }),
      );
    } else {
      tapMedium();
    }
    setSending(key);
    try {
      await sendPoke({ coupleId: couple.coupleId, sender: userDoc, receiver: partner, type, message });
      lastSentAt.current = Date.now();
      success();
      setSentKey(key);
      if (type === 'custom') setCustom('');
    } catch (e) {
      Alert.alert('No se pudo enviar', friendly(e));
    } finally {
      setSending(null);
    }
  };

  return (
    <View
      ref={box}
      collapsable={false}
      className="flex-1 bg-paper dark:bg-paper-dark"
      style={{ paddingTop: insets.top, paddingBottom: keyboard }}
    >
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          <Txt variant="overline" tone="teal">
            Toques rápidos
          </Txt>
          <Txt variant="display" className="mt-1">
            Enviar a {partnerName} ⚡
          </Txt>
          <Txt tone="muted" className="mt-1">
            Un toque, y le llega con sonido y vibración.
          </Txt>

          <View className="mt-5">
            <OutsideButton />
          </View>
          <View className="mt-3">
            <ArrivedHomeButton />
          </View>

          <View className="mt-3 flex-row flex-wrap justify-between">
            {PRESET_POKES.map((p) => {
              const isSending = sending === p.key;
              const isSent = sentKey === p.key;
              return (
                <PressableScale
                  key={p.key}
                  onPress={() => send(p.key, 'preset', `${p.emoji} ${p.message}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`Enviar: ${p.message}`}
                  className="mb-3 w-[48.5%]"
                >
                  <Card className="h-28 items-center justify-center">
                    {isSending ? (
                      <ActivityIndicator color={colors.teal} />
                    ) : isSent ? (
                      <Ionicons name="checkmark-circle" size={34} color={colors.success} />
                    ) : (
                      <Text className="text-[34px]">{p.emoji}</Text>
                    )}
                    <Txt className="mt-2 font-semibold">{isSent ? '¡Enviado!' : p.message}</Txt>
                  </Card>
                </PressableScale>
              );
            })}
          </View>

          <Animated.View style={buzzStyle}>
            <PressableScale
              onPress={() => send('buzz', 'buzz', BUZZ_MESSAGE)}
              accessibilityRole="button"
              accessibilityLabel="Enviar zumbido rápido"
              className="flex-row items-center rounded-xl border-2 border-coral bg-coral-soft p-4 dark:bg-coral-soft-dark"
            >
              <View className="h-12 w-12 items-center justify-center rounded-full bg-coral">
                {sending === 'buzz' ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="flash" size={24} color="#FFFFFF" />}
              </View>
              <View className="ml-3 flex-1">
                <Txt className="font-bold" tone="coral">
                  {sentKey === 'buzz' ? '¡Bzzz enviado!' : 'Zumbido rápido'}
                </Txt>
                <Txt variant="caption" tone="muted">
                  Vibración intensa en su teléfono
                </Txt>
              </View>
              <Ionicons name="pulse" size={22} color={colors.coral} />
            </PressableScale>
          </Animated.View>

          {recentPokes.length > 0 ? (
            <>
              <SectionTitle>Recientes</SectionTitle>
              {recentPokes.slice(0, 6).map((p) => {
                const mine = p.senderId === userDoc?.uid;
                return (
                  <View key={p.id} className="mb-2 flex-row items-center">
                    <Ionicons
                      name={mine ? 'arrow-up-circle' : 'arrow-down-circle'}
                      size={18}
                      color={mine ? colors.teal : colors.coral}
                    />
                    <Txt className="ml-2 flex-1" numberOfLines={1}>
                      <Txt className="font-semibold">{mine ? 'Tú' : partnerName}: </Txt>
                      {p.message}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      {formatRelative(tsToDate(p.createdAt), now)}
                    </Txt>
                  </View>
                );
              })}
            </>
          ) : null}
        </ScrollView>

        <View className="flex-row items-center border-t border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
          <Input
            value={custom}
            onChangeText={setCustom}
            placeholder="Escribe un mensajito…"
            maxLength={CUSTOM_MESSAGE_MAX}
            className="mr-2 flex-1"
            returnKeyType="send"
            onSubmitEditing={() => custom.trim() && send('custom', 'custom', custom)}
          />
          <PressableScale
            onPress={() => send('custom', 'custom', custom)}
            disabled={!custom.trim() || !!sending}
            accessibilityLabel="Enviar mensaje"
            className={`h-12 w-12 items-center justify-center rounded-full bg-teal dark:bg-teal-fill ${!custom.trim() ? 'opacity-40' : 'active:opacity-80'}`}
          >
            {sending === 'custom' ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="send" size={20} color="#FFFFFF" />}
          </PressableScale>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
