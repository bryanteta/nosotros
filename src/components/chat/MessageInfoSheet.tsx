import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';
import type { IoniconName } from '../../constants/categories';
import { useTheme } from '../../context/ThemeContext';
import { fetchMessageInfo } from '../../services/chat';
import { displayStatus } from '../../services/chatLogic';
import { peekThumb } from '../../services/mediaFiles';
import { infoRows, statusLabel, type InfoRow, type MessageInfo } from '../../services/messageInfo';
import type { ChatDisplayStatus, ChatMessage, ChatReadState } from '../../types/chat';
import { BottomSheet } from '../BottomSheet';
import { Txt } from '../ui';

const REFRESH_MS = 10_000;
const STATUS_ICON: Record<ChatDisplayStatus, IoniconName> = {
  pending: 'time-outline',
  sending: 'time-outline',
  failed: 'alert-circle-outline',
  sent: 'checkmark',
  delivered: 'checkmark-done',
  read: 'checkmark-done',
};
const ROW_ICON: Record<InfoRow['key'], IoniconName> = {
  sent: 'checkmark',
  delivered: 'checkmark-done',
  read: 'eye-outline',
  opened: 'play-outline',
  edited: 'create-outline',
};
const KIND: Record<ChatMessage['type'], { icon: IoniconName; label: string }> = {
  text: { icon: 'chatbubble-outline', label: 'Mensaje' },
  image: { icon: 'image-outline', label: 'Foto' },
  video: { icon: 'videocam-outline', label: 'Video' },
  voice: { icon: 'mic-outline', label: 'Nota de voz' },
};

function Preview({ message: m }: { message: ChatMessage }) {
  const { colors } = useTheme();
  const kind = KIND[m.type];
  // Una sola apertura: nunca se enseña el contenido. El resto, solo si ya está en el teléfono
  const picture =
    m.type === 'image' && m.media && !m.media.once && m.status === 'sent' ? peekThumb(m.media.path, !!m.expiresAt) : null;
  const label = m.sticker ? 'Sticker' : m.media?.once ? `${kind.label} de una sola apertura` : kind.label;
  return (
    <View className="mb-4 flex-row items-center rounded-2xl bg-teal-soft p-3 dark:bg-teal-soft-dark">
      {picture ? (
        <Image source={{ uri: picture }} style={{ width: 48, height: 48, borderRadius: 10 }} />
      ) : (
        <Ionicons name={m.sticker ? 'happy-outline' : kind.icon} size={22} color={colors.tealDeep} />
      )}
      <Txt className="ml-3 flex-1" numberOfLines={4}>
        {m.type === 'text' && !m.sticker ? m.body : label}
      </Txt>
    </View>
  );
}

/** Información de un mensaje propio. `message` null = cerrada. */
export function MessageInfoSheet({
  message,
  partnerState,
  onClose,
}: {
  message: ChatMessage | null;
  partnerState: ChatReadState | null;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [found, setFound] = useState<{ id: string; info: MessageInfo | null }>();
  // Conserva el último para que la hoja no se vacíe mientras se cierra
  const last = useRef(message);
  if (message) last.current = message;
  const m = message ?? last.current;

  const id = message?.status === 'sent' ? message.id : null;
  const recipient = partnerState?.userId ?? null;
  const readAt = partnerState?.lastReadAt;
  const deliveredAt = partnerState?.lastDeliveredAt;
  useEffect(() => {
    if (!id) return;
    let live = true;
    const load = () =>
      fetchMessageInfo(id, recipient)
        .then((info) => live && setFound({ id, info }))
        // Sin conexión se queda lo último que se supo de este mismo mensaje
        .catch(() => live && setFound((prev) => (prev?.id === id ? prev : { id, info: null })));
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id, recipient, readAt, deliveredAt]);

  const status = m ? displayStatus(m, partnerState) : 'pending';
  const rows = m ? infoRows(m, status, found?.id === m.id ? found.info : undefined) : [];
  return (
    <BottomSheet visible={!!message} onClose={onClose} title="Información">
      {m ? (
        <View>
          <Preview message={m} />
          <View className="mb-2 flex-row items-center" accessible accessibilityLabel={`Estado: ${statusLabel[status]}`}>
            <Ionicons
              name={STATUS_ICON[status]}
              size={18}
              color={status === 'failed' ? colors.coral : status === 'read' ? colors.teal : colors.muted}
            />
            <Txt className="ml-2 font-semibold">{statusLabel[status]}</Txt>
            {m.editedAt ? (
              <Txt variant="caption" tone="muted" className="ml-2">
                · Editado
              </Txt>
            ) : null}
          </View>
          {rows.map((r) => (
            <View
              key={r.key}
              accessible
              accessibilityLabel={`${r.label}: ${r.text}`}
              className="flex-row items-center border-t border-line py-3 dark:border-line-dark"
            >
              <Ionicons
                name={r.key === 'opened' && m.type === 'image' ? 'image-outline' : ROW_ICON[r.key]}
                size={18}
                color={r.at ? colors.teal : colors.muted}
              />
              <View className="ml-3 flex-1">
                <Txt className="font-medium">{r.label}</Txt>
                <Txt variant="caption" tone="muted">
                  {r.text}
                </Txt>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </BottomSheet>
  );
}
