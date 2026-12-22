import { StickerMessage } from './Stickers';
import { Ionicons } from '@expo/vector-icons';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Linking, PanResponder, Pressable, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { splitLinks } from '../../services/chatLogic';
import type { ChatDisplayStatus, ChatMessage } from '../../types/chat';
import { formatTime } from '../../utils/date';
import { tapLight } from '../../utils/haptics';
import { MessageStatus } from './ChatParts';

const SWIPE_TRIGGER = 56;

export interface QuotedMessage {
  mine: boolean;
  senderName: string;
  body: string | null;
  deleted: boolean;
  missing: boolean;
}

interface Props {
  message: ChatMessage;
  mine: boolean;
  status: ChatDisplayStatus | null;
  groupStart: boolean;
  groupEnd: boolean;
  reactions: Record<string, string> | undefined;
  quoted: QuotedMessage | null;
  favorite: boolean;
  highlighted: boolean;
  onLongPress: (m: ChatMessage) => void;
  onReply: (m: ChatMessage) => void;
  onPressQuote: (m: ChatMessage) => void;
  onPressFailed: (m: ChatMessage) => void;
  onPressReactions: (m: ChatMessage) => void;
  onRetry: (m: ChatMessage) => void;
  onCancelUpload: (m: ChatMessage) => void;
}

import Motion, { ZoomIn } from 'react-native-reanimated';
import { Once } from './Once';
import { Attachment } from './MediaView';
import { VoiceMessage } from './VoiceMessage';
import { VOICE_BODY } from '../../services/voicePlayer';
import { StyleContext, gestures } from './ChatTools';
import { PendingMedia } from './PendingMedia';
import { Reactions } from './Reactions';
import { takeFresh } from '../../services/freshMessages';

function MessageBubbleBase(props: Props) {
  const { message: m, mine, status, groupStart, groupEnd, reactions, quoted, favorite, highlighted } = props;
  const { colors, isDark } = useTheme();
  const deleted = !!m.deletedAt;

  // Deslizar a la derecha para responder
  const dx = useRef(new Animated.Value(0)).current;
  const triggered = useRef(false);
  const handlers = useRef(props);
  handlers.current = props;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dx > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderMove: (_e, g) => {
          const x = Math.max(0, Math.min(g.dx, 90));
          dx.setValue(x);
          if (x >= SWIPE_TRIGGER && !triggered.current) {
            triggered.current = true;
            void tapLight();
          }
        },
        onPanResponderRelease: () => {
          if (triggered.current && !handlers.current.message.deletedAt && handlers.current.message.status === 'sent') {
            handlers.current.onReply(handlers.current.message);
          }
          triggered.current = false;
          Animated.spring(dx, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
        },
        onPanResponderTerminate: () => {
          triggered.current = false;
          Animated.spring(dx, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dx],
  );

  const style = React.useContext(StyleContext);
  // Entrada discreta, solo de lo que se acaba de enviar o recibir
  const [live] = useState(() => takeFresh(m.clientId));
  const enter = useRef(new Animated.Value(live && style.motion ? 0 : 1)).current;
  useEffect(() => {
    if (live && style.motion)
      Animated.timing(enter, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, []);

  // Resaltado temporal al saltar a este mensaje
  const flash = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!highlighted) return;
    flash.setValue(1);
    Animated.timing(flash, { toValue: 0, duration: 1600, delay: 300, useNativeDriver: false }).start();
  }, [highlighted, flash]);

  const hold = useCallback(() => handlers.current.onLongPress(handlers.current.message), []);
  // El texto por defecto sobra: ya se ve que es una nota de voz
  const plainVoice = m.type === 'voice' && !!m.media && !m.media.once && m.body === VOICE_BODY;
  const reactionList = reactions ? Object.values(reactions) : [];
  const textColor = mine ? '#FFFFFF' : colors.ink;
  const metaColor = mine ? 'rgba(255,255,255,0.78)' : colors.muted;
  const bubbleBg = mine ? style.color : colors.card;

  const radius = {
    borderTopLeftRadius: !mine && !groupStart ? 6 : 18,
    borderBottomLeftRadius: !mine && !groupEnd ? 6 : 18,
    borderTopRightRadius: mine && !groupStart ? 6 : 18,
    borderBottomRightRadius: mine && !groupEnd ? 6 : 18,
  };

  const time = formatTime(new Date(m.createdAt));
  const a11y = `${mine ? 'Tú' : 'Tu pareja'}: ${deleted ? 'mensaje eliminado' : m.body ?? ''}. ${time}${m.editedAt ? ', editado' : ''}`;

  return (
    <Animated.View
      style={{
        backgroundColor: flash.interpolate({ inputRange: [0, 1], outputRange: ['transparent', `${colors.coral}33`] }),
        paddingTop: groupStart ? 6 : 1.5,
        paddingBottom: reactionList.length ? 10 : 1.5,
      }}
    >
      {/* Ícono de responder que aparece al deslizar */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 10,
          top: '40%',
          opacity: dx.interpolate({ inputRange: [0, SWIPE_TRIGGER], outputRange: [0, 1], extrapolate: 'clamp' }),
        }}
      >
        <Ionicons name="arrow-undo" size={20} color={colors.teal} />
      </Animated.View>

      <Animated.View
        {...responder.panHandlers}
        style={{
          opacity: enter,
          transform: [
            { translateX: dx },
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
          ],
          alignItems: mine ? 'flex-end' : 'flex-start',
          paddingHorizontal: 12,
        }}
      >
        <Pressable
          onLongPress={() => props.onLongPress(m)}
          delayLongPress={280}
          onPress={m.status === 'failed' && !m.upload ? () => props.onPressFailed(m) : undefined}
          accessibilityLabel={a11y}
          accessibilityHint="Mantén presionado para responder, reaccionar y más opciones"
          style={{ maxWidth: '82%' }}
        >
          {/* El estilo va en un View: NativeWind descarta el style-función del Pressable */}
          <View
            style={{
              minWidth: 64,
              backgroundColor: deleted || m.sticker ? 'transparent' : bubbleBg,
              borderWidth: m.sticker && !deleted ? 0 : deleted || !mine ? 1 : 0,
              borderColor: colors.line,
              paddingHorizontal: 12,
              paddingTop: 8,
              paddingBottom: 6,
              opacity: m.status === 'pending' || m.status === 'sending' ? 0.8 : 1,
              ...radius,
            }}
          >
          {quoted && !deleted ? (
            <Pressable
              onPress={() => props.onPressQuote(m)}
              accessibilityLabel="Ir al mensaje original"
              style={{
                borderLeftWidth: 3,
                borderLeftColor: mine ? 'rgba(255,255,255,0.8)' : colors.coral,
                backgroundColor: m.sticker ? bubbleBg : mine ? 'rgba(0,0,0,0.12)' : isDark ? 'rgba(255,255,255,0.05)' : colors.paper,
                borderRadius: 8,
                paddingHorizontal: 8,
                paddingVertical: 5,
                marginBottom: 6,
              }}
            >
              <Text style={{ color: mine ? '#FFFFFF' : colors.coral, fontSize: 12, fontWeight: '600' }}>
                {quoted.mine ? 'Tú' : quoted.senderName}
              </Text>
              <Text numberOfLines={2} style={{ color: mine ? 'rgba(255,255,255,0.85)' : colors.muted, fontSize: 13, fontStyle: quoted.deleted || quoted.missing ? 'italic' : 'normal' }}>
                {quoted.deleted ? 'Este mensaje fue eliminado' : quoted.missing ? 'Mensaje anterior' : quoted.body}
              </Text>
            </Pressable>
          ) : null}

          {m.upload && m.status !== 'sent' ? (
            <PendingMedia message={m} onRetry={props.onRetry} onCancel={props.onCancelUpload} onLongPress={hold} />
          ) : null}
          {!deleted && m.media && m.status === 'sent' && (m.media.once?<Once message={m} mine={mine}/>:m.type !== 'voice' && <Attachment media={m.media} temporary={!!m.expiresAt} receivedId={mine ? undefined : m.id}/>)}
          {!deleted && m.type === 'voice' && m.media && !m.media.once ? (
            <VoiceMessage
              id={m.clientId}
              path={m.media.path}
              duration={m.media.duration}
              wave={m.media.wave}
              temporary={!!m.expiresAt}
              receivedId={mine ? undefined : m.id}
              createdAt={m.createdAt}
              mine={mine}
              accent={style.color}
              onLongPress={hold}
            />
          ) : null}
          {!deleted && m.type==='text' && gestures.includes(m.body || '') &&
            <Motion.Text entering={live && style.motion ? ZoomIn.springify() : undefined} style={{fontSize:40,textAlign:'center'}}>{m.body?.split(' ')[0]}</Motion.Text>}
          {deleted ? (
            <View className="flex-row items-center">
              <Ionicons name="ban-outline" size={14} color={colors.muted} />
              <Text style={{ color: colors.muted, fontStyle: 'italic', fontSize: 14, marginLeft: 6 }}>Este mensaje fue eliminado</Text>
            </View>
          ) : m.sticker ? <StickerMessage id={m.sticker} messageKey={m.clientId} createdAt={m.createdAt} /> : plainVoice ? null : (
            <Text style={{ color: textColor, fontSize: style.size, lineHeight: style.size + 6 }}>
              {splitLinks(m.body ?? '').map((part, i) =>
                part.url ? (
                  <Text
                    key={i}
                    onPress={() => void Linking.openURL(part.url!).catch(() => undefined)}
                    style={{ textDecorationLine: 'underline', color: mine ? '#FFFFFF' : colors.tealDeep }}
                    accessibilityRole="link"
                  >
                    {part.text}
                  </Text>
                ) : (
                  <Text key={i}>{part.text}</Text>
                ),
              )}
            </Text>
          )}

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 2, ...(m.sticker && !deleted ? {backgroundColor:bubbleBg, borderRadius:10,paddingHorizontal:7,alignSelf:'flex-end' as const}: {}) }}>
            {!!m.expiresAt && <Ionicons name="time-outline" size={13} color={metaColor} style={{marginRight:4}}/>}
            {favorite ? <Ionicons name="star" size={11} color={metaColor} style={{ marginRight: 4 }} /> : null}
            {m.editedAt && !deleted ? <Text style={{ color: metaColor, fontSize: 11, marginRight: 4 }}>Editado</Text> : null}
            <Text style={{ color: deleted ? colors.muted : metaColor, fontSize: 11 }}>{time}</Text>
            {mine && status && !deleted ? <MessageStatus status={status} onBubble motion={style.motion} /> : null}
          </View>
          {m.status === 'failed' && !m.upload ? (
            <Text style={{ color: '#FFE3E5', fontSize: 11, marginTop: 2 }}>Toca para reintentar</Text>
          ) : null}
          </View>
        </Pressable>

        <Reactions list={reactionList} mine={mine} motion={style.motion} onPress={() => props.onPressReactions(m)} />
      </Animated.View>
    </Animated.View>
  );
}

export const MessageBubble = memo(MessageBubbleBase, (a, b) =>
  a.message === b.message &&
  a.status === b.status &&
  a.groupStart === b.groupStart &&
  a.groupEnd === b.groupEnd &&
  a.reactions === b.reactions &&
  a.favorite === b.favorite &&
  a.highlighted === b.highlighted &&
  a.quoted?.body === b.quoted?.body &&
  a.quoted?.deleted === b.quoted?.deleted &&
  a.quoted?.missing === b.quoted?.missing &&
  a.onLongPress === b.onLongPress,
);
