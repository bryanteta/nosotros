import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import React, { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IoniconName } from '../constants/categories';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import type { MainTabParamList } from '../navigation/types';
import { tapLight } from '../utils/haptics';
import { SPRING } from '../utils/motion';
import { PressableScale } from './PressableScale';

const TABS: Record<keyof MainTabParamList, { icon: IoniconName; active: IoniconName; label: string }> = {
  Mood: { icon: 'happy-outline', active: 'happy', label: 'Ánimo' },
  Calendar: { icon: 'calendar-outline', active: 'calendar', label: 'Calendario' },
  Home: { icon: 'home-outline', active: 'home', label: 'Inicio' },
  Pokes: { icon: 'notifications-outline', active: 'notifications', label: 'Toques' },
  Photos: { icon: 'camera-outline', active: 'camera', label: 'Fotos' },
};

/** Pestaña con transición suave al activarse: el ícono sube un poco y aparece un punto. */
function TabItem({
  focused,
  onPress,
  cfg,
  badge = 0,
}: {
  focused: boolean;
  onPress: () => void;
  badge?: number;
  cfg: { icon: IoniconName; active: IoniconName; label: string };
}) {
  const { colors } = useTheme();
  const f = useSharedValue(focused ? 1 : 0);
  useEffect(() => {
    f.value = withSpring(focused ? 1 : 0, SPRING);
  }, [focused, f]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -2 * f.value }, { scale: 1 + 0.1 * f.value }],
  }));
  const dotStyle = useAnimatedStyle(() => ({ opacity: f.value, transform: [{ scaleX: 0.3 + 0.7 * f.value }] }));

  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.9}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={cfg.label}
      className="flex-1 items-center py-1"
    >
      <Animated.View style={iconStyle}>
        <Ionicons name={focused ? cfg.active : cfg.icon} size={23} color={focused ? colors.teal : colors.muted} />
        {badge > 0 ? (
          <View
            className="absolute -right-2.5 -top-1.5 h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-card px-1 dark:border-bar-dark"
            style={{ backgroundColor: colors.coral }}
          >
            <Text className="text-[10px] font-bold text-white">{badge > 9 ? '9+' : badge}</Text>
          </View>
        ) : null}
      </Animated.View>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.15}
        style={{ color: focused ? colors.teal : colors.muted }}
        className={`mt-0.5 text-[11px] ${focused ? 'font-bold' : 'font-medium'}`}
      >
        {cfg.label}
      </Text>
      <Animated.View className="mt-1 h-[3px] w-4 rounded-full" style={[{ backgroundColor: colors.teal }, dotStyle]} />
    </PressableScale>
  );
}

export function TabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { unreadPokes, unreadPhotos } = useCouple();
  const badges: Partial<Record<keyof MainTabParamList, number>> = { Pokes: unreadPokes, Photos: unreadPhotos };

  return (
    <View
      className="flex-row border-t border-line bg-card px-1 pt-2 dark:border-line-dark dark:bg-bar-dark"
      style={{ paddingBottom: Math.max(insets.bottom, 10) }}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const cfg = TABS[route.name as keyof MainTabParamList];
        const onPress = () => {
          tapLight();
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        };

        if (route.name === 'Home') {
          return (
            <PressableScale
              key={route.key}
              scaleTo={0.9}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={cfg.label}
              className="flex-1 items-center"
              style={{ marginTop: -22 }}
            >
              <View
                className="h-14 w-14 items-center justify-center rounded-full border-4 border-card dark:border-bar-dark"
                style={{
                  backgroundColor: focused ? (isDark ? colors.fill : colors.teal) : colors.tealSoft,
                  shadowColor: colors.teal,
                  shadowOpacity: 0.35,
                  shadowRadius: 10,
                  shadowOffset: { width: 0, height: 4 },
                  elevation: 5,
                }}
              >
                <Ionicons name={focused ? cfg.active : cfg.icon} size={24} color={focused ? '#FFFFFF' : colors.teal} />
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.15}
                style={{ color: focused ? colors.teal : colors.muted }}
                className={`mt-1 text-[11px] ${focused ? 'font-bold' : 'font-medium'}`}
              >
                {cfg.label}
              </Text>
            </PressableScale>
          );
        }

        return <TabItem key={route.key} focused={focused} onPress={onPress} cfg={cfg} badge={badges[route.name as keyof MainTabParamList]} />;
      })}
    </View>
  );
}
