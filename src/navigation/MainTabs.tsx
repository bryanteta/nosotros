import { type BottomTabBarProps, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import React from 'react';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { MiniPlayer } from '../components/music/MiniPlayer';
import { ScreenBoundary } from '../components/ScreenBoundary';
import { TabBar } from '../components/TabBar';
import CalendarScreen from '../screens/CalendarScreen';
import HomeScreen from '../screens/HomeScreen';
import MoodScreen from '../screens/MoodScreen';
import PhotosScreen from '../screens/PhotosScreen';
import PokesScreen from '../screens/PokesScreen';
import type { MainTabParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

const tabBar = (props: BottomTabBarProps) => (
  <>
    <ErrorBoundary area="la música" fallback={null}>
      <MiniPlayer edge="bottom" />
    </ErrorBoundary>
    <TabBar {...props} />
  </>
);

export default function MainTabs() {
  return (
    <Tab.Navigator initialRouteName="Home" tabBar={tabBar} screenOptions={{ headerShown: false, animation: 'shift' }} screenLayout={({ children }) => <ScreenBoundary>{children}</ScreenBoundary>}>
      <Tab.Screen name="Mood" component={MoodScreen} options={{ title: 'Estado de ánimo' }} />
      <Tab.Screen name="Calendar" component={CalendarScreen} options={{ title: 'Calendario' }} />
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Inicio' }} />
      <Tab.Screen name="Pokes" component={PokesScreen} options={{ title: 'Toques' }} />
      <Tab.Screen name="Photos" component={PhotosScreen} options={{ title: 'Fotos' }} />
    </Tab.Navigator>
  );
}
