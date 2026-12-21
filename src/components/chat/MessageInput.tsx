import { Ionicons } from '@expo/vector-icons';
import React, { forwardRef } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { CHAT_MAX_LENGTH } from '../../types/chat';

export interface ComposerContext {
  kind: 'reply' | 'edit';
  title: string;
  body: string;
}

interface Props {
  onMic?: () => void;
  extras?: React.ReactNode;
  value: string;
  onChangeText: (t: string) => void;
  onSticker?: () => void;
  onSend: () => void;
  context: ComposerContext | null;
  onCancelContext: () => void;
  bottomInset: number;
}

/** Barra de escritura: multilínea con altura dinámica, respuesta/edición y enviar. */
export const MessageInput = forwardRef<TextInput, Props>(function MessageInput(
  { extras, onSticker, onMic, value, onChangeText, onSend, context, onCancelContext, bottomInset },
  ref,
) {
  const { colors } = useTheme();
  const trimmed = value.trim();
  const tooLong = value.length > CHAT_MAX_LENGTH;
  const canSend = trimmed.length > 0 && !tooLong;
  const nearLimit = value.length > CHAT_MAX_LENGTH - 200;

  return (
    <View
      className="border-t border-line bg-card dark:border-line-dark dark:bg-card-dark"
      style={{ paddingBottom: Math.max(bottomInset, 8) }}
    >
      {context ? (
        <View className="flex-row items-center px-3 pt-2">
          <View
            className="flex-1 rounded-lg bg-paper px-3 py-2 dark:bg-paper-dark"
            style={{ borderLeftWidth: 3, borderLeftColor: context.kind === 'edit' ? colors.teal : colors.coral }}
          >
            <Text
              style={{
                color: context.kind === 'edit' ? colors.teal : colors.coral,
                fontSize: 12,
                fontWeight: '600',
              }}
            >
              {context.title}
            </Text>
            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13 }}>
              {context.body}
            </Text>
          </View>
          <Pressable
            onPress={onCancelContext}
            hitSlop={10}
            accessibilityLabel="Cancelar"
            className="ml-2 h-9 w-9 items-center justify-center"
          >
            <Ionicons name="close" size={20} color={colors.muted} />
          </Pressable>
        </View>
      ) : null}

      <View className="flex-row items-end px-3 pt-2">
        {extras}
        <View className="min-h-[44px] flex-1 flex-row items-center rounded-3xl border border-line bg-paper px-2 dark:border-line-dark dark:bg-paper-dark">
          {onSticker && <Pressable accessibilityLabel="Stickers" accessibilityRole="button" hitSlop={5} onPress={onSticker} style={{paddingRight:6}}>
            <Ionicons name="happy-outline" size={23} color={colors.muted}/>
          </Pressable>}
          <TextInput
            ref={ref}
            value={value}
            onChangeText={onChangeText}
            placeholder="Mensaje…"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={CHAT_MAX_LENGTH + 50}
            textAlignVertical="center"
            accessibilityLabel="Mensaje"
            style={{ flex:1, color: colors.ink, fontSize: 16, maxHeight: 132, paddingTop: 10, paddingBottom: 10 }}
          />
        </View>
        {!trimmed && onMic ? (
          <Pressable
            onPress={onMic}
            accessibilityRole="button"
            accessibilityLabel="Grabar nota de voz"
            className="ml-2 h-11 w-11 items-center justify-center rounded-full"
            style={{ backgroundColor: colors.tealDeep }}
          >
            <Ionicons name="mic" size={21} color={colors.paper} />
          </Pressable>
        ) : (
          <Pressable
            onPress={onSend}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityLabel={context?.kind === 'edit' ? 'Guardar cambios' : 'Enviar'}
            className="ml-2 h-11 w-11 items-center justify-center rounded-full active:opacity-80"
            style={{ backgroundColor: canSend ? colors.coral : colors.line }}
          >
            <Ionicons
              name={context?.kind === 'edit' ? 'checkmark' : 'send'}
              size={19}
              color="#FFFFFF"
              style={{ marginLeft: context?.kind === 'edit' ? 0 : 2 }}
            />
          </Pressable>
        )}
      </View>
      {nearLimit ? (
        <Text
          style={{
            color: tooLong ? colors.coral : colors.muted,
            fontSize: 11,
            textAlign: 'right',
            paddingHorizontal: 18,
            paddingTop: 2,
          }}
        >
          {value.length.toLocaleString('es')} / {CHAT_MAX_LENGTH.toLocaleString('es')}
        </Text>
      ) : null}
    </View>
  );
});
