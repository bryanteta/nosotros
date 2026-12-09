import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Txt } from '../components/ui';

export default function SplashScreen() {
  const pulse = useSharedValue(1);

  useEffect(() => {
    pulse.value = withRepeat(withTiming(1.15, { duration: 650 }), -1, true);
  }, [pulse]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));

  return (
    <View className="flex-1 items-center justify-center bg-paper dark:bg-paper-dark">
      <Animated.Text style={[{ fontSize: 48 }, style]}>❤️</Animated.Text>
      <Txt variant="title" className="mt-4">
        Nosotros
      </Txt>
    </View>
  );
}
