import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import type { IoniconName } from '../../constants/categories';
import { CHAT_REACTIONS, type ChatMessage } from '../../types/chat';
import { BottomSheet } from '../BottomSheet';

export interface MessageAction {
  key: string;
  label: string;
  icon: IoniconName;
  danger?: boolean;
  run: () => void;
}

/** Pulsación prolongada: reacciones arriba y acciones debajo. */
export function MessageActions({
  message,
  myReaction,
  actions,
  onReact,
  onClose,
}: {
  message: ChatMessage | null;
  myReaction: string | null;
  actions: MessageAction[];
  onReact: (emoji: string) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const canReact = !!message && !message.deletedAt && message.status === 'sent';
  return (
    <BottomSheet visible={!!message} onClose={onClose}>
      {canReact ? (
        <View className="mb-3 flex-row justify-between rounded-full border border-line bg-paper px-2 py-1.5 dark:border-line-dark dark:bg-paper-dark">
          {CHAT_REACTIONS.map((e) => {
            const selected = myReaction === e;
            return (
              <Pressable
                key={e}
                onPress={() => onReact(e)}
                accessibilityLabel={selected ? `Quitar reacción ${e}` : `Reaccionar con ${e}`}
                className="h-10 w-10 items-center justify-center rounded-full active:scale-110"
                style={{ backgroundColor: selected ? colors.tealSoft : 'transparent' }}
              >
                <Text style={{ fontSize: 24 }}>{e}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {actions.map((a) => (
        <Pressable
          key={a.key}
          onPress={a.run}
          accessibilityRole="button"
          className="flex-row items-center rounded-lg px-2 py-3.5 active:bg-paper dark:active:bg-paper-dark"
        >
          <Ionicons name={a.icon} size={20} color={a.danger ? colors.coral : colors.ink} />
          <Text style={{ marginLeft: 14, fontSize: 16, color: a.danger ? colors.coral : colors.ink }}>{a.label}</Text>
        </Pressable>
      ))}
    </BottomSheet>
  );
}
