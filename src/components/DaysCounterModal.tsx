import React from 'react';
import { Modal, Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { popIn } from '../utils/motion';
import { formatLongDate, nextAnniversary, relationshipBreakdown } from '../utils/date';
import { Button, Divider, Txt } from './ui';

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View className="w-1/2 items-center py-3">
      <Txt variant="title">{value}</Txt>
      <Txt variant="caption" tone="muted">
        {label}
      </Txt>
    </View>
  );
}

export function DaysCounterModal({
  visible,
  onClose,
  since,
  now,
}: {
  visible: boolean;
  onClose: () => void;
  since: Date | null;
  now: Date;
}) {
  if (!since) return null;
  const b = relationshipBreakdown(since, now);
  const next = nextAnniversary(since, now);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center px-6">
        <Pressable className="absolute inset-0 bg-black/45" onPress={onClose} accessibilityLabel="Cerrar" />
        <Animated.View entering={popIn} style={{ width: '100%' }}>
          <View className="rounded-2xl border border-line bg-card p-6 dark:border-line-dark dark:bg-card-dark">
            <Txt variant="overline" tone="muted" className="text-center">
              Juntos desde el {formatLongDate(since)}
            </Txt>
            <Txt variant="display" className="mt-3 text-center">
              ❤️ {b.totalDays.toLocaleString('es')}
            </Txt>
            <Txt tone="muted" className="mb-4 text-center">
              días juntos
            </Txt>
            <Divider />
            <View className="flex-row flex-wrap py-2">
              <Stat value={b.years} label={b.years === 1 ? 'año' : 'años'} />
              <Stat value={b.months} label={b.months === 1 ? 'mes' : 'meses'} />
              <Stat value={b.weeks} label={b.weeks === 1 ? 'semana' : 'semanas'} />
              <Stat value={b.days} label={b.days === 1 ? 'día' : 'días'} />
            </View>
            <Divider />
            <Txt tone="muted" className="mt-4 text-center">
              {b.totalWeeks} semanas · {b.totalMonths} meses en total
            </Txt>
            <View className="mt-4 rounded-lg bg-coral-soft p-3 dark:bg-coral-soft-dark">
              <Txt className="text-center font-semibold" tone="coral">
                {next.daysLeft === 0
                  ? `🎉 ¡Hoy cumplen ${next.years} ${next.years === 1 ? 'año' : 'años'}!`
                  : `Faltan ${next.daysLeft} días para su ${next.years}.º aniversario`}
              </Txt>
            </View>
            <Button title="Cerrar" variant="outline" onPress={onClose} className="mt-5" />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
