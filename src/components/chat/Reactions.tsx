import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, Text } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

/** Reacciones de un mensaje. Solo se anima un cambio en vivo, no al volver a pasar por el mensaje. */
export function Reactions({
  list,
  mine,
  motion,
  onPress,
}: {
  list: string[];
  mine: boolean;
  motion: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const scale = useRef(new Animated.Value(1)).current;
  const key = list.join(' ');
  const last = useRef(key);
  useEffect(() => {
    const grew = key.length > 0 && last.current !== key;
    last.current = key;
    if (!grew || !motion) return;
    scale.setValue(0.4);
    const pop = Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 9 });
    pop.start();
    return () => pop.stop();
  }, [key, motion, scale]);
  if (!list.length) return null;
  return (
    <Animated.View style={{ position: 'absolute', bottom: -12, [mine ? 'right' : 'left']: 22, transform: [{ scale }] }}>
      <Pressable
        onPress={onPress}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Reacciones: ${key}`}
        style={{
          flexDirection: 'row',
          backgroundColor: colors.card,
          borderColor: colors.line,
          borderWidth: 1,
          borderRadius: 999,
          paddingHorizontal: 6,
          paddingVertical: 1,
        }}
      >
        {list.map((e, i) => (
          <Text key={i} style={{ fontSize: 13 }}>
            {e}
          </Text>
        ))}
      </Pressable>
    </Animated.View>
  );
}
