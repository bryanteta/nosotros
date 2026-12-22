import { Ionicons } from '@expo/vector-icons';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import React, { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Switch, View } from 'react-native';
import { CATEGORIES, CATEGORY_ORDER } from '../constants/categories';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { addCalendarEvent, notifyPartner, updateCalendarEvent } from '../services/db';
import type { CalendarEvent, EventCategory } from '../types';
import { formatDayMonth, fromISODate, toISODate } from '../utils/date';
import { success } from '../utils/haptics';
import { BottomSheet } from './BottomSheet';
import { DatePickerField } from './DatePickerField';
import { Button, Chip, Input, Txt } from './ui';
import { friendly } from '../utils/errors';

const QUICK_TIMES = ['09:00', '12:00', '18:00', '20:00'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Crear un registro nuevo, o editar uno existente si se pasa `event`. */
export function EventFormSheet({
  visible,
  onClose,
  initialDate,
  event = null,
}: {
  visible: boolean;
  onClose: () => void;
  initialDate: string;
  event?: CalendarEvent | null;
}) {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const { colors } = useTheme();
  const [category, setCategory] = useState<EventCategory>('date');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(initialDate);
  const [notes, setNotes] = useState('');
  const [reminder, setReminder] = useState(false);
  const [time, setTime] = useState('09:00');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setCategory(event?.category ?? 'date');
    setTitle(event?.title ?? '');
    setDate(event?.date ?? initialDate);
    setNotes(event?.notes ?? '');
    setReminder(event?.reminder ?? false);
    setTime(event?.time || '09:00');
  }, [visible, initialDate, event]);

  const pickTime = () => {
    if (Platform.OS !== 'android') return;
    const [h, m] = time.split(':').map(Number);
    const value = new Date();
    value.setHours(h, m, 0, 0);
    DateTimePickerAndroid.open({
      value,
      mode: 'time',
      is24Hour: true,
      onChange: (e, d) => {
        if (e.type === 'set' && d) setTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
      },
    });
  };

  const save = async () => {
    if (!userDoc || !couple) return;
    const finalTitle = title.trim() || CATEGORIES[category].shortLabel;
    const input = { category, title: finalTitle, date, notes, reminder, time: reminder ? time : '' };
    setSaving(true);
    try {
      if (event) await updateCalendarEvent(couple.coupleId, event.id, input);
      else await addCalendarEvent(couple.coupleId, userDoc.uid, input);
      notifyPartner({
        sender: userDoc,
        partner,
        kind: event ? 'event_edited' : 'event_added',
        emoji: '📅',
        title: event ? 'cambió algo del calendario' : 'agregó algo al calendario',
        body: `${CATEGORIES[category].shortLabel}: ${finalTitle} · ${formatDayMonth(fromISODate(date))}${reminder ? ` · ⏰ ${time}` : ''}`,
      });
      success();
      onClose();
    } catch (e) {
      Alert.alert('No se pudo guardar', friendly(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={event ? 'Editar registro' : 'Nuevo registro'}>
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

      <View className="mt-4 flex-row items-center justify-between rounded-lg border border-line px-3 py-2 dark:border-line-dark">
        <View className="flex-1 flex-row items-center">
          <Ionicons name="alarm-outline" size={20} color={reminder ? colors.coral : colors.muted} />
          <View className="ml-3 flex-1">
            <Txt className="font-semibold">Recordatorio</Txt>
            <Txt variant="caption" tone="muted">
              Les suena a los dos ese día, aunque la app esté cerrada
            </Txt>
          </View>
        </View>
        <Switch
          value={reminder}
          onValueChange={setReminder}
          trackColor={{ true: colors.coral, false: colors.line }}
          thumbColor="#FFFFFF"
        />
      </View>
      {reminder ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2">
          {QUICK_TIMES.map((t) => (
            <Chip key={t} label={t} selected={time === t} onPress={() => setTime(t)} />
          ))}
          <Pressable onPress={pickTime} accessibilityRole="button" className="justify-center">
            <Chip
              label={QUICK_TIMES.includes(time) ? 'Otra hora…' : `⏰ ${time}`}
              icon="time-outline"
              selected={!QUICK_TIMES.includes(time)}
              onPress={pickTime}
            />
          </Pressable>
        </ScrollView>
      ) : null}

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

      <Button
        title={event ? 'Guardar cambios' : 'Guardar para los dos'}
        icon="checkmark"
        onPress={save}
        loading={saving}
        className="mt-5"
      />
    </BottomSheet>
  );
}
