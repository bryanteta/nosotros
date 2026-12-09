import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AvatarFace } from '../components/Avatar';
import { Txt } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const FEATURES: { icon: '💬' | '📅' | '⚡' | '📸'; text: string }[] = [
  { icon: '💬', text: 'Cuéntense cómo están, en tiempo real' },
  { icon: '📅', text: 'Un calendario solo de ustedes dos' },
  { icon: '⚡', text: 'Toques y zumbidos al instante' },
  { icon: '📸', text: 'Fotos del momento, sin filtros' },
];

export default function LoginScreen() {
  const { signInWithGoogle, signingIn, googleReady, authError } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      className="flex-1 bg-paper px-6 dark:bg-paper-dark"
      style={{ paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 }}
    >
      <Animated.View entering={FadeInDown.duration(600)} className="flex-row items-center justify-center">
        <View className="rounded-full border-4 border-paper dark:border-paper-dark">
          <AvatarFace avatarId="luna" mood="in_love" size={110} />
        </View>
        <View className="-ml-6 rounded-full border-4 border-paper dark:border-paper-dark">
          <AvatarFace avatarId="sol" mood="happy" size={110} />
        </View>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(120).duration(600)} className="mt-8">
        <Txt variant="overline" tone="teal">
          Para dos
        </Txt>
        <Txt variant="display" className="mt-1 font-display-bold text-[44px] leading-[50px]">
          Nosotros
        </Txt>
        <Txt tone="muted" className="mt-2 text-[17px] leading-6">
          El pequeño lugar donde se cuentan cómo están, todos los días.
        </Txt>
      </Animated.View>

      <View className="mt-8">
        {FEATURES.map((f, i) => (
          <Animated.View key={f.text} entering={FadeInDown.delay(240 + i * 80)} className="mb-3 flex-row items-center">
            <Text className="mr-3 text-lg">{f.icon}</Text>
            <Txt>{f.text}</Txt>
          </Animated.View>
        ))}
      </View>

      <View className="flex-1" />

      <Animated.View entering={FadeInUp.delay(400)}>
        {authError ? (
          <Txt tone="coral" className="mb-3 text-center">
            {authError}
          </Txt>
        ) : null}
        <Pressable
          onPress={signInWithGoogle}
          disabled={!googleReady || signingIn}
          accessibilityRole="button"
          className={`h-14 flex-row items-center justify-center rounded-lg border border-line bg-card dark:border-line-dark dark:bg-card-dark ${!googleReady || signingIn ? 'opacity-60' : 'active:opacity-80'}`}
        >
          {signingIn ? (
            <ActivityIndicator color={colors.ink} />
          ) : (
            <>
              <Ionicons name="logo-google" size={20} color="#4285F4" />
              <Txt className="ml-3 font-semibold">Continuar con Google</Txt>
            </>
          )}
        </Pressable>
        <Txt variant="caption" tone="muted" className="mt-4 text-center">
          Solo usamos tu nombre, correo y foto para conectarte con tu pareja.
        </Txt>
      </Animated.View>
    </View>
  );
}
