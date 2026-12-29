import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import type { RootStackParamList } from '../../navigation/types';
import { musicOrder, useMusic } from '../../services/music';
import { tapLight } from '../../utils/haptics';
import { Txt } from '../ui';
import { Cover } from './MusicParts';

/** Lo que suena, para seguir chateando. Solo aparece mientras este teléfono está escuchando. */
export function MiniPlayer({ edge }: { edge: 'top' | 'bottom' }) {
  const { joined, room, held, link } = useMusic();
  const { colors } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const song = room?.current;
  if (!joined || !song) return null;
  const note = held ? 'Sigue al terminar el audio' : link !== 'on' ? 'Reconectando…' : song.artist || 'Nuestra música';
  return (
    <View
      className={`flex-row items-center border-line bg-card px-3 py-1.5 dark:border-line-dark dark:bg-card-dark ${edge === 'top' ? 'border-b' : 'border-t'}`}
    >
      <Pressable
        onPress={() => navigation.navigate('Music')}
        accessibilityRole="button"
        accessibilityLabel={`Nuestra música: ${song.title}. Abrir`}
        className="mr-2 flex-1 flex-row items-center active:opacity-70"
      >
        <Cover id={song.id} size={38} radius={8} />
        <View className="ml-3 flex-1">
          <Txt className="text-[14px] font-semibold" numberOfLines={1}>{song.title}</Txt>
          <Txt variant="caption" tone="muted" numberOfLines={1}>{note}</Txt>
        </View>
      </Pressable>
      <Pressable
        onPress={() => {
          void tapLight();
          void musicOrder({ t: room.playing ? 'pause' : 'play' });
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={room.playing ? 'Pausar para los dos' : 'Reproducir para los dos'}
        className="h-11 w-11 items-center justify-center rounded-full active:opacity-60"
      >
        <Ionicons name={room.playing ? 'pause' : 'play'} size={24} color={colors.teal} />
      </Pressable>
    </View>
  );
}
