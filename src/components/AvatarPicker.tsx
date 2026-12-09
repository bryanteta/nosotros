import React from 'react';
import { Pressable, View } from 'react-native';
import { AVATARS } from '../constants/avatars';
import { useTheme } from '../context/ThemeContext';
import { tapLight } from '../utils/haptics';
import { AvatarFace } from './Avatar';
import { Txt } from './ui';

export function AvatarPicker({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row flex-wrap justify-between">
      {AVATARS.map((a) => {
        const active = a.id === selected;
        return (
          <Pressable
            key={a.id}
            onPress={() => {
              tapLight();
              onSelect(a.id);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Avatar ${a.name}`}
            className="mb-4 w-[31.5%] items-center"
          >
            <View
              className="rounded-full p-1"
              style={{ borderWidth: 3, borderColor: active ? colors.teal : 'transparent' }}
            >
              <AvatarFace avatarId={a.id} mood={active ? 'in_love' : 'happy'} size={80} />
            </View>
            <Txt variant="caption" tone={active ? 'teal' : 'muted'} className="mt-1 font-semibold">
              {a.name}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}
