import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import LinkPartnerScreen from '../screens/LinkPartnerScreen';
import LoginScreen from '../screens/LoginScreen';
import SettingsScreen from '../screens/SettingsScreen';
import SetupScreen from '../screens/SetupScreen';
import SplashScreen from '../screens/SplashScreen';
import MainTabs from './MainTabs';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

type Stage = 'splash' | 'login' | 'link' | 'setup' | 'main';

export default function RootNavigator() {
  const { isDark, colors } = useTheme();
  const { firebaseUser, userDoc, initializing } = useAuth();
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
  if (initializing || (firebaseUser && !userDoc)) stage = 'splash';
  else if (!firebaseUser || !userDoc) stage = 'login';
  else if (!userDoc.coupleId) stage = 'link';
  else if (loading || !couple) stage = 'splash';
  else if (!userDoc.avatarId || !couple.anniversaryDate) stage = 'setup';
  else stage = 'main';

  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack.Navigator
        screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: colors.paper } }}
      >
        {stage === 'splash' && <Stack.Screen name="Splash" component={SplashScreen} />}
        {stage === 'login' && <Stack.Screen name="Login" component={LoginScreen} />}
        {stage === 'link' && <Stack.Screen name="LinkPartner" component={LinkPartnerScreen} />}
        {stage === 'setup' && <Stack.Screen name="Setup" component={SetupScreen} />}
        {stage === 'main' && (
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen name="Settings" component={SettingsScreen} options={{ animation: 'slide_from_right' }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
