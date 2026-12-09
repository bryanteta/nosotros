import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import React, { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { formatLongDate } from '../utils/date';
import { Button, Txt } from './ui';

/** Fila con la fecha actual y botón de edición que abre el selector nativo. */
export function DatePickerField({
  value,
  onChange,
  maximumDate,
  label,
}: {
  value: Date;
  onChange: (date: Date) => void;
  maximumDate?: Date;
  label?: string;
}) {
  const { colors, isDark } = useTheme();
  const [iosOpen, setIosOpen] = useState(false);

  const open = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode: 'date',
        maximumDate,
        onChange: (event, date) => {
          if (event.type === 'set' && date) onChange(date);
        },
      });
    } else {
      setIosOpen((v) => !v);
    }
  };

  return (
    <View>
      {label ? (
        <Txt variant="overline" tone="muted" className="mb-2">
          {label}
        </Txt>
      ) : null}
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`Cambiar fecha, actual ${formatLongDate(value)}`}
        className="flex-row items-center rounded-lg border border-line bg-paper px-3 py-2.5 dark:border-line-dark dark:bg-paper-dark"
      >
        <Ionicons name="calendar-outline" size={20} color={colors.muted} />
        <Txt className="ml-3 flex-1">{formatLongDate(value)}</Txt>
        <View className="h-8 w-8 items-center justify-center rounded-md border border-line dark:border-line-dark">
          <Ionicons name="pencil" size={15} color={colors.ink} />
        </View>
      </Pressable>
      {Platform.OS === 'ios' && iosOpen ? (
        <View className="mt-2">
          <DateTimePicker
            value={value}
            mode="date"
            display="inline"
            maximumDate={maximumDate}
            themeVariant={isDark ? 'dark' : 'light'}
            accentColor={colors.teal}
            onChange={(_, date) => {
              if (date) onChange(date);
            }}
          />
          <Button title="Listo" variant="secondary" size="sm" onPress={() => setIosOpen(false)} />
        </View>
      ) : null}
    </View>
  );
}
