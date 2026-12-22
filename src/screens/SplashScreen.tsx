import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Txt } from '../components/ui';

export default function SplashScreen() {
  const pulse = useSharedValue(1);

  useEffect(() => {
    pulse.value = withRepeat(withTiming(1.15, { duration: 650 }), -1, true);
  }, [pulse]);

  // Sin internet y sin nada guardado esto podía quedarse así, sin explicación
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 7000);
    return () => clearTimeout(t);
  }, []);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));

  return (
    <View className="flex-1 items-center justify-center bg-paper dark:bg-paper-dark">
      <Animated.Text style={[{ fontSize: 48 }, style]}>❤️</Animated.Text>
      <Txt variant="title" className="mt-4">
        Nosotros
      </Txt>
      {slow ? (
        <Txt tone="muted" className="mt-3 px-10 text-center" accessibilityLiveRegion="polite">
          Está tardando más de lo normal. Revisa tu conexión: seguimos intentando.
        </Txt>
      ) : null}
    </View>
  );
}
