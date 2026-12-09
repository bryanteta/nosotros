import React from 'react';
import { View } from 'react-native';
import { PressableScale } from './PressableScale';
import { MOOD_ORDER, MOODS } from '../constants/moods';
import { useTheme } from '../context/ThemeContext';
import type { MoodKey } from '../types';
import { tapLight } from '../utils/haptics';
import { AvatarFace } from './Avatar';
import { Txt } from './ui';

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
  return (
    <View className="flex-row flex-wrap justify-between">
      {MOOD_ORDER.map((key) => {
        const def = MOODS[key];
        const active = key === selected;
        return (
          <PressableScale
            key={key}
            onPress={() => {
              tapLight();
              onSelect(key);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={def.label}
            className={`mb-3 w-[31.5%] items-center rounded-xl border-2 ${compact ? 'py-2' : 'py-3'}`}
            style={{
              borderColor: active ? colors.teal : colors.line,
              backgroundColor: active ? colors.tealSoft : colors.card,
            }}
          >
            <AvatarFace avatarId={avatarId} mood={key} size={compact ? 48 : 64} />
            <Txt variant="caption" className="mt-1.5 font-semibold">
              {def.emoji} {def.label}
            </Txt>
          </PressableScale>
        );
      })}
    </View>
  );
}
