import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Animated as Native, Image, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { ArrivedHomeButton } from '../components/ArrivedHomeButton';
import { OutsideButton } from '../components/OutsideButton';
import { AvatarFace } from '../components/Avatar';
import { NotificationPrompt } from '../components/NotificationPrompt';
import { DaysCounterModal } from '../components/DaysCounterModal';
import { MoodSheet } from '../components/MoodSheet';
import { PartnerSheet, StatusPill } from '../components/PartnerSheet';
import { StatusSheet } from '../components/StatusSheet';
import { Button, Screen, Txt } from '../components/ui';
import { AVATAR_TAP_MESSAGE } from '../constants/pokes';
import { getMood } from '../constants/moods';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useStatus } from '../context/StatusContext';
import { useTheme } from '../context/ThemeContext';
import { useCamera } from '../hooks/useCamera';
import { useChatUnread } from '../hooks/useChatUnread';
import { useLoop, wave } from '../hooks/useLoop';
import type { RootStackParamList } from '../navigation/types';
import { sendPoke } from '../services/db';
import { musicAvailable } from '../services/music';
import { daysBetween, formatRelative, fromISODate, tsToDate } from '../utils/date';
import { firstName } from '../utils/format';
import { tapMedium } from '../utils/haptics';
import { useNow } from '../utils/hooks';
import { EASE_OUT, enterUp, popIn } from '../utils/motion';

const AVATAR_SIZE = 200;
const POKE_COOLDOWN_MS = 1500;

const HEART_EMOJIS = ['❤️', '💕', '💗', '💖'];

function FloatingHeart({ onDone }: { onDone: () => void }) {
  const progress = useSharedValue(0);
  const cfg = useMemo(
    () => ({
      drift: (Math.random() - 0.5) * 120,
      rise: 140 + Math.random() * 60,
      spin: (Math.random() - 0.5) * 50,
      size: 22 + Math.random() * 16,
      delay: Math.random() * 120,
      emoji: HEART_EMOJIS[Math.floor(Math.random() * HEART_EMOJIS.length)],
    }),
    [],
  );

  useEffect(() => {
    progress.value = withDelay(cfg.delay, withTiming(1, { duration: 1300, easing: EASE_OUT }));
    const t = setTimeout(onDone, 1300 + cfg.delay + 50);
    return () => clearTimeout(t);
  }, [progress, onDone, cfg.delay]);

  const style = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      // Visible casi todo el recorrido y se desvanece al final
      opacity: p < 0.08 ? p / 0.08 : p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1,
      transform: [
        { translateY: -cfg.rise * p },
        // Trayectoria en curva: se aleja hacia un lado mientras sube
        { translateX: cfg.drift * Math.sin(p * Math.PI * 0.5) },
        { rotate: `${cfg.spin * p}deg` },
        { scale: p < 0.15 ? 0.4 + (p / 0.15) * 0.75 : 1.15 - (p - 0.15) * 0.25 },
      ],
    };
  });

  return <Animated.Text style={[{ position: 'absolute', fontSize: cfg.size }, style]}>{cfg.emoji}</Animated.Text>;
}

/** Onda que se expande desde el avatar al tocarlo */
function Ripple({ onDone, color }: { onDone: () => void; color: string }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 700, easing: EASE_OUT });
    const t = setTimeout(onDone, 720);
    return () => clearTimeout(t);
  }, [p, onDone]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.45 * (1 - p.value),
    transform: [{ scale: 1 + p.value * 0.35 }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: 'absolute', width: AVATAR_SIZE + 34, height: AVATAR_SIZE + 34, borderRadius: 999, borderWidth: 3, borderColor: color },
        style,
      ]}
    />
  );
}

const HALO = AVATAR_SIZE + 140;

/** Resplandor verde muy tenue detrás del avatar (modo oscuro) */
function Halo() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: HALO, height: HALO }}>
      <Svg width={HALO} height={HALO}>
        <Defs>
          <RadialGradient id="halo" cx="50%" cy="50%" r="50%">
            <Stop offset="0.6" stopColor="#0E5A3C" stopOpacity={0.14} />
            <Stop offset="1" stopColor="#0E5A3C" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={HALO / 2} cy={HALO / 2} r={HALO / 2} fill="url(#halo)" />
      </Svg>
    </View>
  );
}

/** Con letra grande o pantalla pequeña la parte central se desplaza en vez de encimarse */
function Hero({ children }: { children: React.ReactNode }) {
  const { height, fontScale } = useWindowDimensions();
  if (fontScale <= 1.15 && height >= 700) return <View className="flex-1 items-center justify-center px-6">{children}</View>;
  return (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 12 }}
    >
      {children}
    </ScrollView>
  );
}

/** Aparece solo mientras la cámara de casa está encendida */
function CameraButton() {
  const { colors } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { view } = useCamera(60_000);
  if (view?.kind !== 'on') return null;
  return (
    <Pressable
      onPress={() => navigation.navigate('Camera')}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel="Ver la cámara en vivo"
      className="mr-2 h-10 w-10 items-center justify-center rounded-full border border-line bg-card active:opacity-70 dark:border-line-dark dark:bg-card-dark"
    >
      <Ionicons name="videocam-outline" size={21} color={colors.coral} />
    </Pressable>
  );
}

export default function HomeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { userDoc } = useAuth();
  const { couple, partner, upcomingEvents } = useCouple();
  const nextEvent = upcomingEvents[0] ?? null;
  const { colors, isDark } = useTheme();
  const now = useNow(30_000);
  const chatUnread = useChatUnread();

  const [counterOpen, setCounterOpen] = useState(false);
  const [moodOpen, setMoodOpen] = useState(false);
  const { mine, partner: partnerStatus } = useStatus();
  const [statusOpen, setStatusOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [hearts, setHearts] = useState<number[]>([]);
  const lastPoke = useRef(0);
  const heartId = useRef(0);

  const since = tsToDate(couple?.anniversaryDate);
  const days = since ? Math.max(0, daysBetween(since, now)) : 0;
  const partnerMood = partner?.currentMood ?? 'happy';
  const moodDef = getMood(partnerMood);
  const partnerName = firstName(partner?.displayName);

  // Animaciones: respiración en reposo + rebote al tocar
  // Solo con Inicio a la vista: detrás del chat seguía gastando medio núcleo del teléfono
  const breathe = useLoop(3600, wave, useIsFocused());
  const bounce = useSharedValue(1);
  const avatarStyle = useAnimatedStyle(() => ({ transform: [{ scale: bounce.value }] }));

  const removeHeart = useRef((id: number) => setHearts((h) => h.filter((x) => x !== id))).current;
  const [ripples, setRipples] = useState<number[]>([]);
  const removeRipple = useRef((id: number) => setRipples((r) => r.filter((x) => x !== id))).current;

  const handleAvatarPress = () => {
    tapMedium();
    // Se aplasta rápido y vuelve con un solo rebote suave
    bounce.value = withSequence(
      withTiming(0.92, { duration: 90, easing: EASE_OUT }),
      withSpring(1, { damping: 11, stiffness: 260, mass: 0.7 }),
    );
    const ids = [1, 2, 3].map(() => {
      heartId.current += 1;
      return heartId.current;
    });
    setHearts((h) => [...h, ...ids].slice(-18));
    setRipples((r) => [...r, ids[0]].slice(-3));

    if (!userDoc || !partner || !couple) return;
    if (Date.now() - lastPoke.current < POKE_COOLDOWN_MS) return;
    lastPoke.current = Date.now();
    sendPoke({ coupleId: couple.coupleId, sender: userDoc, receiver: partner, type: 'preset', message: AVATAR_TAP_MESSAGE }).catch(
      (e: Error) => console.warn('[Nosotros] toque:', e.message),
    );
  };

  return (
    <Screen>
      {/* Barra superior */}
      <View className="flex-row items-center justify-between px-5 pt-2">
        <Pressable
          onPress={() => setCounterOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`${days} días juntos. Ver detalle`}
          className="mr-2 shrink flex-row items-center rounded-full border border-line bg-card px-4 py-2 active:opacity-80 dark:border-line-dark dark:bg-card-dark"
        >
          <Txt className="mr-1.5">❤️</Txt>
          <Txt className="shrink font-semibold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {days === 0 ? 'Hoy empieza todo' : `${days.toLocaleString('es')} ${days === 1 ? 'día' : 'días'} juntos`}
          </Txt>
        </Pressable>
        <View className="flex-row items-center">
          <CameraButton />
          {musicAvailable() ? (
            <Pressable
              onPress={() => navigation.navigate('Music')}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Nuestra música"
              className="mr-2 h-10 w-10 items-center justify-center rounded-full border border-line bg-card active:opacity-70 dark:border-line-dark dark:bg-card-dark"
            >
              <Ionicons name="musical-notes-outline" size={20} color={colors.ink} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => navigation.navigate('Chat')}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={chatUnread ? `Chat, ${chatUnread} mensajes sin leer` : 'Chat'}
            className="h-10 w-10 items-center justify-center rounded-full border border-line bg-card active:opacity-70 dark:border-line-dark dark:bg-card-dark"
          >
            <Ionicons name="chatbubble-ellipses-outline" size={21} color={colors.ink} />
            {chatUnread ? (
              <View className="absolute -right-1 -top-1 min-w-[19px] items-center rounded-full border-2 border-paper bg-coral px-1 dark:border-paper-dark dark:bg-coral-dark">
                <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' }}>{chatUnread > 99 ? '99+' : chatUnread}</Text>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            onPress={() => navigation.navigate('Settings')}
            accessibilityLabel="Perfil"
            className="ml-2 h-10 w-10 overflow-hidden rounded-full border border-line dark:border-line-dark"
          >
            {userDoc?.photoURL ? (
              <Image source={{ uri: userDoc.photoURL }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <AvatarFace avatarId={userDoc?.avatarId} mood={userDoc?.currentMood} size={40} />
            )}
          </Pressable>
        </View>
      </View>

      <NotificationPrompt />

      {/* Protagonista: avatar de la pareja */}
      <Hero>
        <Animated.View entering={enterUp(0)} className="items-center">
          <Txt variant="overline" tone="muted">
          {partner ? `${partnerName} se siente` : 'Conectando con tu pareja…'}
        </Txt>
        <Txt variant="title" className="mb-5 mt-1">
          {moodDef.label} {moodDef.emoji}
        </Txt>
        </Animated.View>

        <Animated.View entering={enterUp(1)} className="items-center justify-center">
          {isDark ? <Halo /> : null}
          {ripples.map((id) => (
            <Ripple key={id} color={colors.teal} onDone={() => removeRipple(id)} />
          ))}
          {hearts.map((id) => (
            <FloatingHeart key={id} onDone={() => removeHeart(id)} />
          ))}
          <Pressable onPress={handleAvatarPress} accessibilityRole="button" accessibilityLabel={`Enviar un toque a ${partnerName}`}>
            <Native.View style={{ transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.025] }) }] }}>
              <Animated.View
                style={[
                  {
                    padding: 14,
                    borderRadius: 999,
                    borderWidth: 3,
                    borderColor: colors.ring,
                    backgroundColor: colors.ringInner,
                  },
                  avatarStyle,
                ]}
              >
                <Animated.View key={`${partner?.avatarId}-${partnerMood}`} entering={popIn}>
                  <AvatarFace avatarId={partner?.avatarId} mood={partnerMood} size={AVATAR_SIZE} />
                </Animated.View>
              </Animated.View>
            </Native.View>
          </Pressable>
        </Animated.View>
        {/* El estado ocupa el sitio de la ayuda: la pantalla no se mueve */}
        {partnerStatus ? (
          <StatusPill onPress={() => setProfileOpen(true)} />
        ) : (
          <Txt variant="caption" tone="muted" className="mt-3">
            Toca para enviarle un toque
          </Txt>
        )}

        {/* Burbuja de estado */}
        <Animated.View entering={enterUp(2)} className="mt-6 w-full items-center">
          <View
            className="h-3 w-3 border-l border-t border-line bg-card dark:border-line-dark dark:bg-card-dark"
            style={{ transform: [{ rotate: '45deg' }], marginBottom: -7, zIndex: 1 }}
          />
          <View className="w-full rounded-xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
            <View className="flex-row items-start">
              <Txt className="mr-2 text-lg">💬</Txt>
              <View className="flex-1">
                <Txt className="text-[16px] font-medium">
                  {partner?.moodText ? `“${partner.moodText}” ${moodDef.emoji}` : `${partnerName} aún no ha escrito nada hoy`}
                </Txt>
                <Txt variant="caption" tone="muted" className="mt-1">
                  • {formatRelative(tsToDate(partner?.moodUpdatedAt), now)}
                </Txt>
              </View>
            </View>
          </View>
        </Animated.View>
      </Hero>

      {/* Cuenta atrás del próximo plan */}
      {nextEvent ? (
        <Pressable
          onPress={() => navigation.navigate('Main', { screen: 'Calendar' })}
          accessibilityRole="button"
          className="mx-5 mb-3 flex-row items-center rounded-xl border border-line bg-card px-4 py-3 active:opacity-80 dark:border-line-dark dark:bg-card-dark"
        >
          <Txt className="mr-3 text-2xl">{({ date: '🍷', intimacy: '💋', period: '🌸', habit: '🌱', other: '📌' } as Record<string, string>)[nextEvent.category] ?? '📅'}</Txt>
          <View className="flex-1">
            <Txt className="font-semibold" numberOfLines={1}>
              {(() => {
                const d = daysBetween(new Date(), fromISODate(nextEvent.date));
                return d <= 0 ? `¡Hoy! ${nextEvent.title}` : d === 1 ? `Mañana: ${nextEvent.title}` : `Faltan ${d} días para ${nextEvent.title}`;
              })()}
            </Txt>
            <Txt variant="caption" tone="muted">
              {nextEvent.reminder ? `⏰ Aviso a las ${nextEvent.time || '09:00'}` : 'Toca para ver el calendario'}
            </Txt>
          </View>
          <Txt tone="muted">›</Txt>
        </Pressable>
      ) : null}

      {/* Acceso rápido */}
      <View className="flex-row items-center px-5 pb-3">
        <ArrivedHomeButton variant="compact" />
        <View className="w-2" />
        <OutsideButton variant="compact" />
      </View>
      <View className="flex-row px-5 pb-4">
        <Button title="Mi mood" icon="add-circle-outline" variant="outline" className="flex-1" onPress={() => setMoodOpen(true)} />
        <View className="w-2" />
        <Button
          title={mine ? `${mine.emoji} ${mine.hidden ? 'Oculto' : 'Mi estado'}` : 'Mi estado'}
          icon={mine ? undefined : 'time-outline'}
          variant="outline"
          className="flex-1"
          onPress={() => setStatusOpen(true)}
        />
      </View>

      <DaysCounterModal visible={counterOpen} onClose={() => setCounterOpen(false)} since={since} now={now} />
      <StatusSheet visible={statusOpen} onClose={() => setStatusOpen(false)} />
      <PartnerSheet visible={profileOpen} onClose={() => setProfileOpen(false)} />
      <MoodSheet visible={moodOpen} onClose={() => setMoodOpen(false)} />
    </Screen>
  );
}
