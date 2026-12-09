import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { CATEGORIES, CATEGORY_ORDER } from '../constants/categories';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { addCalendarEvent, notifyPartner } from '../services/firebase';
import type { EventCategory } from '../types';
import { formatDayMonth, fromISODate, toISODate } from '../utils/date';
import { success } from '../utils/haptics';
import { BottomSheet } from './BottomSheet';
import { DatePickerField } from './DatePickerField';
import { Button, Chip, Input, Txt } from './ui';

export function EventFormSheet({
  visible,
  onClose,
  initialDate,
}: {
  visible: boolean;
  onClose: () => void;
  initialDate: string;
}) {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const [category, setCategory] = useState<EventCategory>('date');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(initialDate);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setDate(initialDate);
      setTitle('');
      setNotes('');
    }
  }, [visible, initialDate]);

  const save = async () => {
    if (!userDoc || !couple) return;
    const finalTitle = title.trim() || CATEGORIES[category].shortLabel;
    setSaving(true);
    try {
      await addCalendarEvent(couple.coupleId, userDoc.uid, { category, title: finalTitle, date, notes });
      notifyPartner({
        sender: userDoc,
        partner,
        kind: 'event_added',
        emoji: '📅',
        title: 'agregó algo al calendario',
        body: `${CATEGORIES[category].shortLabel}: ${finalTitle} · ${formatDayMonth(fromISODate(date))}`,
      });
      success();
      onClose();
    } catch (e) {
      Alert.alert('No se pudo guardar', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Nuevo registro">
      <Txt variant="overline" tone="muted" className="mb-2">
        Categoría
      </Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-4">
        {CATEGORY_ORDER.map((key) => (
          <Chip
            key={key}
            label={CATEGORIES[key].label}
            icon={CATEGORIES[key].icon}
            color={CATEGORIES[key].color}
            selected={category === key}
            onPress={() => setCategory(key)}
          />
        ))}
      </ScrollView>

      <Txt variant="overline" tone="muted" className="mb-2">
        Título
      </Txt>
      <Input value={title} onChangeText={setTitle} placeholder={CATEGORIES[category].placeholder} maxLength={60} />

      <View className="mt-4">
        <DatePickerField label="Fecha" value={fromISODate(date)} onChange={(d) => setDate(toISODate(d))} />
      </View>

      <Txt variant="overline" tone="muted" className="mb-2 mt-4">
        Notas (opcional)
      </Txt>
      <Input
        value={notes}
        onChangeText={setNotes}
        placeholder="Detalles, síntomas, recordatorios…"
        multiline
        maxLength={240}
        className="min-h-[80px]"
        style={{ textAlignVertical: 'top' }}
      />

      <Button title="Guardar para los dos" icon="checkmark" onPress={save} loading={saving} className="mt-5" />
    </BottomSheet>
  );
}
