import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { getMood } from '../constants/moods';
import { useCouple } from '../context/CoupleContext';
import { useStatus } from '../context/StatusContext';
import type { RootStackParamList } from '../navigation/types';
import { leftLabel, replyFor } from '../services/statusLogic';
import { formatRelative, tsToDate } from '../utils/date';
import { firstName } from '../utils/format';
import { success } from '../utils/haptics';
import { useNow } from '../utils/hooks';
import { AvatarFace } from './Avatar';
import { BottomSheet } from './BottomSheet';
import { Button, Txt } from './ui';

/** Insignia sobre el avatar del chat. No aparece si no hay estado o está oculto. */
export function StatusBadge({ emoji }: { emoji: string }) {
  return (
    <View
      pointerEvents="none"
      className="absolute -right-1.5 -top-1.5 h-[22px] w-[22px] items-center justify-center rounded-full border border-line bg-card dark:border-line-dark dark:bg-card-dark"
    >
      <Text style={{ fontSize: 12, lineHeight: 16 }} allowFontScaling={false}>
        {emoji}
      </Text>
    </View>
  );
}

/** Estado de la pareja en Inicio */
export function StatusPill({ onPress }: { onPress: () => void }) {
  const { partner } = useCouple();
  const { partner: status } = useStatus();
  if (!status) return null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Estado de ${firstName(partner?.displayName)}: ${status.text}. Ver completo`}
      hitSlop={6}
      className="mt-3 max-w-full flex-row items-center rounded-full bg-teal-soft px-4 py-2 active:opacity-70 dark:bg-teal-soft-dark"
    >
      <Text style={{ fontSize: 17 }}>{status.emoji}</Text>
      <Txt className="ml-2 shrink font-semibold" numberOfLines={1}>
        {status.text}
      </Txt>
    </Pressable>
  );
}

function StatusCard({ name, onClose }: { name: string; onClose: () => void }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { partner: status, reply, answered } = useStatus();
  const now = useNow(30_000);
  const [sending, setSending] = useState(false);
  if (!status)
    return (
      <Txt tone="muted" className="mt-5 text-center">
        {name} no tiene un estado temporal ahora.
      </Txt>
    );
  const option = replyFor(status);
  const done = answered === status.rev;

  const respond = async () => {
    if (!option) return;
    if (option.kind === 'chispa') {
      onClose();
      // Android no muestra una hoja mientras otra se está cerrando
      setTimeout(() => navigation.navigate('Chat', { chispa: true }), 280);
      return;
    }
    setSending(true);
    try {
      await reply(status, option);
      success();
    } catch {
      Alert.alert('No se pudo enviar', 'Revisa tu conexión y vuelve a intentarlo.');
    } finally {
      setSending(false);
    }
  };

  return (
    <View className="mt-5 items-center rounded-2xl bg-teal-soft px-5 py-5 dark:bg-teal-soft-dark">
      <Text style={{ fontSize: 44 }}>{status.emoji}</Text>
      <Txt variant="title" className="mt-1 text-center" accessibilityLiveRegion="polite">
        {status.text}
      </Txt>
      <Txt variant="caption" tone="muted" className="mt-1">
        {status.until === null ? 'Sin hora de término' : leftLabel(status.until, now.getTime())}
      </Txt>
      {option ? (
        <Button
          title={done ? 'Enviado' : `${option.emoji} ${option.label}`}
          icon={done ? 'checkmark' : undefined}
          onPress={() => void respond()}
          loading={sending}
          disabled={done}
          className="mt-4 self-stretch"
        />
      ) : null}
    </View>
  );
}

/** Perfil de la pareja: avatar, mood y estado temporal completo. */
export function PartnerSheet({ visible, onClose, name: alias }: { visible: boolean; onClose: () => void; name?: string }) {
  const { partner } = useCouple();
  const mood = getMood(partner?.currentMood ?? 'happy');
  const name = alias || firstName(partner?.displayName);
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <View className="items-center pt-2">
        <View className="overflow-hidden rounded-full bg-teal-soft dark:bg-teal-soft-dark">
          <AvatarFace avatarId={partner?.avatarId} mood={partner?.currentMood} size={92} />
        </View>
        <Txt variant="title" className="mt-3">
          {name}
        </Txt>
        <Txt tone="muted" className="mt-1 text-center">
          {mood.emoji} {mood.label}
          {partner?.moodUpdatedAt ? ` · ${formatRelative(tsToDate(partner.moodUpdatedAt), new Date())}` : ''}
        </Txt>
        {partner?.moodText ? <Txt className="mt-1 text-center">“{partner.moodText}”</Txt> : null}
      </View>
      {visible ? <StatusCard name={name} onClose={onClose} /> : null}
    </BottomSheet>
  );
}
