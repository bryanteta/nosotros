import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, type FlatList, type LayoutChangeEvent, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { getMood, MOOD_ORDER } from '../constants/moods';
import { useTheme } from '../context/ThemeContext';
import type { MoodKey } from '../types';
import { tapLight } from '../utils/haptics';
import { fadeIn } from '../utils/motion';
import { AvatarFace } from './Avatar';
import { Txt } from './ui';

function CarouselItem({
  mood,
  index,
  itemWidth,
  avatarId,
  scrollX,
  onPress,
}: {
  mood: MoodKey;
  index: number;
  itemWidth: number;
  avatarId: string;
  scrollX: SharedValue<number>;
  onPress: (index: number) => void;
}) {
  const { colors } = useTheme();
  const style = useAnimatedStyle(() => {
    const input = [(index - 1) * itemWidth, index * itemWidth, (index + 1) * itemWidth];
    return {
      opacity: interpolate(scrollX.value, input, [0.4, 1, 0.4], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(scrollX.value, input, [0.7, 1, 0.7], Extrapolation.CLAMP) },
        { translateY: interpolate(scrollX.value, input, [12, 0, 12], Extrapolation.CLAMP) },
      ],
    };
  });
  const size = itemWidth - 18;

  return (
    <Pressable
      onPress={() => onPress(index)}
      accessibilityRole="radio"
      accessibilityLabel={getMood(mood).label}
      style={{ width: itemWidth, alignItems: 'center' }}
    >
      <Animated.View style={style}>
        <View style={{ borderRadius: 999, borderWidth: 3, borderColor: colors.teal, padding: 3, backgroundColor: colors.tealSoft }}>
          <AvatarFace avatarId={avatarId} mood={mood} size={size} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Selector de estado de ánimo: carrusel de avatares grandes que se recorre
 * deslizando, más una tira de emojis para saltar directo a uno.
 */
export function MoodGrid({
  selected,
  onSelect,
  avatarId,
  compact = false,
}: {
  selected: MoodKey;
  onSelect: (mood: MoodKey) => void;
  avatarId: string;
  compact?: boolean;
}) {
  const { colors } = useTheme();
  const itemWidth = compact ? 136 : 160;
  const [width, setWidth] = useState(Dimensions.get('window').width - 40);
  const sidePad = Math.max(0, (width - itemWidth) / 2);

  const listRef = useRef<FlatList<MoodKey>>(null);
  const stripRef = useRef<ScrollView>(null);
  const selectedIndex = Math.max(0, MOOD_ORDER.indexOf(selected));
  const currentIndex = useRef(selectedIndex);
  const scrollX = useSharedValue(selectedIndex * itemWidth);

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollX.value = e.contentOffset.x;
  });

  const goTo = useCallback(
    (index: number, animated = true) => {
      currentIndex.current = index;
      listRef.current?.scrollToOffset({ offset: index * itemWidth, animated });
      stripRef.current?.scrollTo({ x: Math.max(0, index * 48 - width / 2 + 24), animated });
    },
    [itemWidth, width],
  );

  // Si el estado cambia desde fuera (p. ej. al reabrir la hoja), el carrusel lo sigue
  useEffect(() => {
    if (selectedIndex !== currentIndex.current) goTo(selectedIndex);
  }, [selectedIndex, goTo]);

  const choose = (index: number) => {
    if (index === currentIndex.current && MOOD_ORDER[index] === selected) return;
    tapLight();
    goTo(index);
    onSelect(MOOD_ORDER[index]);
  };

  const onMomentumEnd = (x: number) => {
    const index = Math.min(MOOD_ORDER.length - 1, Math.max(0, Math.round(x / itemWidth)));
    if (index !== currentIndex.current || MOOD_ORDER[index] !== selected) {
      currentIndex.current = index;
      tapLight();
      onSelect(MOOD_ORDER[index]);
      stripRef.current?.scrollTo({ x: Math.max(0, index * 48 - width / 2 + 24), animated: true });
    }
  };

  const def = getMood(selected);

  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.FlatList
        ref={listRef as never}
        data={MOOD_ORDER}
        keyExtractor={(m) => m}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={itemWidth}
        decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: sidePad, paddingVertical: 6 }}
        getItemLayout={(_, index) => ({ length: itemWidth, offset: itemWidth * index, index })}
        initialScrollIndex={selectedIndex}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onMomentumScrollEnd={(e) => onMomentumEnd(e.nativeEvent.contentOffset.x)}
        renderItem={({ item, index }) => (
          <CarouselItem
            mood={item}
            index={index}
            itemWidth={itemWidth}
            avatarId={avatarId}
            scrollX={scrollX}
            onPress={choose}
          />
        )}
      />

      <Animated.View key={selected} entering={fadeIn} className="mt-2 items-center">
        <Txt variant="title">
          {def.emoji} {def.label}
        </Txt>
        <Txt variant="caption" tone="muted" className="mt-0.5">
          Desliza para ver más estados
        </Txt>
      </Animated.View>

      <ScrollView
        ref={stripRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingVertical: 12, paddingHorizontal: 4 }}
      >
        {MOOD_ORDER.map((m, i) => {
          const active = m === selected;
          return (
            <Pressable
              key={m}
              onPress={() => choose(i)}
              accessibilityLabel={getMood(m).label}
              style={{
                width: 42,
                height: 42,
                marginHorizontal: 3,
                borderRadius: 21,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2,
                borderColor: active ? colors.teal : 'transparent',
                backgroundColor: active ? colors.tealSoft : colors.card,
              }}
            >
              <Text style={{ fontSize: 20 }}>{getMood(m).emoji}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
