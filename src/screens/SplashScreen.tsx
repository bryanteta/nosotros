import React, { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { Txt } from '../components/ui';
import { useLoop, wave } from '../hooks/useLoop';

export default function SplashScreen() {
  const beat = useLoop(1300, wave, true);

  // Sin internet y sin nada guardado esto podía quedarse así, sin explicación
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 7000);
    return () => clearTimeout(t);
  }, []);

  return (
    <View className="flex-1 items-center justify-center bg-paper dark:bg-paper-dark">
      <Animated.Text style={{ fontSize: 48, transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) }] }}>❤️</Animated.Text>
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
