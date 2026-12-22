import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import React from 'react';
import { ScreenBoundary } from '../components/ScreenBoundary';
import { TabBar } from '../components/TabBar';
import CalendarScreen from '../screens/CalendarScreen';
import HomeScreen from '../screens/HomeScreen';
import MoodScreen from '../screens/MoodScreen';
import PhotosScreen from '../screens/PhotosScreen';
import PokesScreen from '../screens/PokesScreen';
import type { MainTabParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

export default function MainTabs() {
  return (
    <Tab.Navigator initialRouteName="Home" tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: 'shift' }} screenLayout={({ children }) => <ScreenBoundary>{children}</ScreenBoundary>}>
      <Tab.Screen name="Mood" component={MoodScreen} options={{ title: 'Estado de ánimo' }} />
      <Tab.Screen name="Calendar" component={CalendarScreen} options={{ title: 'Calendario' }} />
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Inicio' }} />
      <Tab.Screen name="Pokes" component={PokesScreen} options={{ title: 'Toques' }} />
      <Tab.Screen name="Photos" component={PhotosScreen} options={{ title: 'Fotos' }} />
    </Tab.Navigator>
  );
}
