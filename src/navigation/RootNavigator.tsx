import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  type Theme,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import React, { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { isAppLocked, onAppUnlocked } from '../services/appLock';
import LinkPartnerScreen from '../screens/LinkPartnerScreen';
import LoginScreen from '../screens/LoginScreen';
import CameraScreen from '../screens/CameraScreen';
import ChatScreen from '../screens/ChatScreen';
import GalleryScreen from '../screens/GalleryScreen';
import MusicScreen from '../screens/MusicScreen';
import { ScreenBoundary } from '../components/ScreenBoundary';
import SettingsScreen from '../screens/SettingsScreen';
import SetupScreen from '../screens/SetupScreen';
import SplashScreen from '../screens/SplashScreen';
import MainTabs from './MainTabs';
import type { MainTabParamList, RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

type PushTarget = keyof MainTabParamList | 'Chat';

/** A qué pantalla lleva cada tipo de notificación */
function tabForPush(data: unknown): PushTarget {
  const kind = (data as { kind?: string } | null)?.kind ?? '';
  if (kind === 'chat') return 'Chat';
  if (kind === 'photo') return 'Photos';
  if (kind === 'mood') return 'Mood';
  if (kind === 'poke') return 'Pokes';
  if (kind.startsWith('event')) return 'Calendar';
  return 'Home';
}

type Stage = 'splash' | 'login' | 'link' | 'setup' | 'main';

export default function RootNavigator() {
  const { isDark, colors } = useTheme();
  const { authUser, userDoc, initializing } = useAuth();
  const { couple, loading } = useCouple();

  const navTheme = useMemo<Theme>(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: colors.paper,
        card: colors.card,
        text: colors.ink,
        border: colors.line,
        primary: colors.teal,
        notification: colors.coral,
      },
    };
  }, [isDark, colors]);

  let stage: Stage;
  if (initializing || (authUser && !userDoc)) stage = 'splash';
  else if (!authUser || !userDoc) stage = 'login';
  else if (!userDoc.coupleId) stage = 'link';
  else if (loading || !couple) stage = 'splash';
  else if (!userDoc.avatarId || !couple.anniversaryDate) stage = 'setup';
  else stage = 'main';

  // Tocar una notificación abre la pestaña que corresponde. Si la app aún está
  // arrancando, se guarda y se abre en cuanto se llega a la pantalla principal.
  const pendingTab = useRef<PushTarget | null>(null);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  const openPending = () => {
    const tab = pendingTab.current;
    // Con la app bloqueada no se abre nada: se espera al desbloqueo
    if (!tab || stageRef.current !== 'main' || !navigationRef.isReady() || isAppLocked()) return;
    pendingTab.current = null;
    if (tab === 'Chat') navigationRef.navigate('Chat');
    else navigationRef.navigate('Main', { screen: tab });
  };

  useEffect(() => {
    const handle = (r: Notifications.NotificationResponse | null) => {
      if (!r) return;
      pendingTab.current = tabForPush(r.notification.request.content.data);
      openPending();
    };
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    Notifications.getLastNotificationResponseAsync().then(handle).catch(() => undefined);
    const off = onAppUnlocked(() => setTimeout(openPending, 300));
    return () => {
      sub.remove();
      off();
    };
  }, []);

  useEffect(() => {
    // Espera un instante a que se monte la pantalla principal
    if (stage === 'main') setTimeout(openPending, 300);
  }, [stage]);

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme} onReady={openPending}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack.Navigator
        screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: colors.paper } }}
        screenLayout={({ children, navigation }) => (
          <ScreenBoundary back={navigation.canGoBack() ? () => navigation.goBack() : undefined}>{children}</ScreenBoundary>
        )}
      >
        {stage === 'splash' && <Stack.Screen name="Splash" component={SplashScreen} />}
        {stage === 'login' && <Stack.Screen name="Login" component={LoginScreen} />}
        {stage === 'link' && <Stack.Screen name="LinkPartner" component={LinkPartnerScreen} />}
        {stage === 'setup' && <Stack.Screen name="Setup" component={SetupScreen} />}
        {stage === 'main' && (
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen name="Settings" component={SettingsScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Chat" component={ChatScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Gallery" component={GalleryScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Music" component={MusicScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Camera" component={CameraScreen} options={{ animation: 'slide_from_right' }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
