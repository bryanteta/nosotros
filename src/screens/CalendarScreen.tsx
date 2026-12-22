import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Dimensions, Pressable, ScrollView, Text, View } from 'react-native';
import { EventFormSheet } from '../components/EventFormSheet';
import { Card, Chip, Screen, SectionTitle, Txt } from '../components/ui';
import { CATEGORIES, CATEGORY_ORDER } from '../constants/categories';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { deleteCalendarEvent, notifyPartner, subscribeEventsBetween, subscribeUpcomingEvents } from '../services/db';
import type { CalendarEvent, EventCategory } from '../types';
import {
  WEEKDAY_INITIALS,
  addMonths,
  daysInMonth,
  formatDayMonth,
  formatShortDate,
  fromISODate,
  monthLabel,
  startOfMonth,
  toISODate,
} from '../utils/date';
import { firstName } from '../utils/format';
import { tapLight, warning } from '../utils/haptics';
import { friendly } from '../utils/errors';

const SCREEN_WIDTH = Dimensions.get('window').width;

function EventRow({
  event,
  onPress,
  onLongPress,
  authorName,
  past = false,
}: {
  event: CalendarEvent;
  onPress: () => void;
  onLongPress: () => void;
  authorName: string;
  past?: boolean;
}) {
  const { colors } = useTheme();
  const cat = CATEGORIES[event.category] ?? CATEGORIES.other;
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350} className="mb-2 active:opacity-80">
      <Card className="flex-row items-center p-3" style={past ? { opacity: 0.6 } : undefined}>
        <View className="mr-3 h-10 w-10 items-center justify-center rounded-lg" style={{ backgroundColor: `${cat.color}1F` }}>
          <Ionicons name={cat.icon} size={20} color={cat.color} />
        </View>
        <View className="flex-1">
          <Txt className="font-semibold" numberOfLines={1}>
            {event.title}
          </Txt>
          <Txt variant="caption" tone="muted" numberOfLines={2}>
            {formatShortDate(fromISODate(event.date))}
            {event.reminder ? ` · ⏰ ${event.time || '09:00'}` : ''} · {cat.shortLabel} · {authorName}
            {event.notes ? ` — ${event.notes}` : ''}
          </Txt>
        </View>
        <Ionicons name="ellipsis-vertical" size={16} color={colors.muted} />
      </Card>
    </Pressable>
  );
}

export default function CalendarScreen() {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const { colors, isDark } = useTheme();
  const todayISO = toISODate(new Date());

  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState(todayISO);
  const [filters, setFilters] = useState<EventCategory[]>(CATEGORY_ORDER);
  const [monthEvents, setMonthEvents] = useState<CalendarEvent[]>([]);
  const [upcoming, setUpcoming] = useState<CalendarEvent[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [past, setPast] = useState<CalendarEvent[]>([]);
  const [gridWidth, setGridWidth] = useState(0);

  const coupleId = couple?.coupleId;
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const totalDays = daysInMonth(year, monthIndex);
  const startISO = toISODate(new Date(year, monthIndex, 1));
  const endISO = toISODate(new Date(year, monthIndex, totalDays));

  useEffect(() => {
    if (!coupleId) return undefined;
    return subscribeEventsBetween(coupleId, startISO, endISO, setMonthEvents);
  }, [coupleId, startISO, endISO]);

  useEffect(() => {
    if (!coupleId) return undefined;
    return subscribeUpcomingEvents(coupleId, todayISO, setUpcoming);
  }, [coupleId, todayISO]);

  // Pasados: últimos 60 días, del más reciente al más viejo
  useEffect(() => {
    if (!coupleId) return undefined;
    const from = new Date();
    from.setDate(from.getDate() - 60);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return subscribeEventsBetween(coupleId, toISODate(from), toISODate(yesterday), (events) => setPast([...events].reverse()));
  }, [coupleId, todayISO]);

  const visible = (e: CalendarEvent) => filters.includes(e.category);

  const byDay = useMemo(() => {
    const map: Record<string, EventCategory[]> = {};
    monthEvents.filter(visible).forEach((e) => {
      const list = map[e.date] ?? [];
      if (!list.includes(e.category)) list.push(e.category);
      map[e.date] = list;
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthEvents, filters]);

  const selectedEvents = monthEvents.filter((e) => e.date === selected && visible(e));
  const upcomingEvents = upcoming.filter(visible).slice(0, 8);
  const pastEvents = past.filter(visible).slice(0, 8);

  const openEdit = (event: CalendarEvent) => {
    tapLight();
    setEditing(event);
    setFormOpen(true);
  };

  const showOptions = (event: CalendarEvent) => {
    warning();
    Alert.alert(event.title, undefined, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Editar', onPress: () => openEdit(event) },
      { text: 'Eliminar', style: 'destructive', onPress: () => confirmDelete(event) },
    ]);
  };

  const changeMonth = (delta: number) => {
    tapLight();
    const next = addMonths(month, delta);
    setMonth(next);
    const now = new Date();
    setSelected(
      next.getFullYear() === now.getFullYear() && next.getMonth() === now.getMonth() ? todayISO : toISODate(next),
    );
  };

  const toggleFilter = (key: EventCategory) => {
    tapLight();
    setFilters((current) => {
      if (current.length === CATEGORY_ORDER.length) return [key];
      if (current.includes(key)) {
        const next = current.filter((k) => k !== key);
        return next.length ? next : CATEGORY_ORDER;
      }
      return [...current, key];
    });
  };

  const authorName = (e: CalendarEvent) => (e.createdBy === userDoc?.uid ? 'Tú' : firstName(partner?.displayName));

  const confirmDelete = (event: CalendarEvent) => {
    if (!coupleId) return;
    warning();
    Alert.alert('Eliminar registro', `¿Eliminar “${event.title}” para los dos?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: () =>
          deleteCalendarEvent(coupleId, event.id)
            .then(() => {
              if (userDoc) {
                notifyPartner({
                  sender: userDoc,
                  partner,
                  kind: 'event_deleted',
                  emoji: '🗑️',
                  title: 'borró algo del calendario',
                  body: `${event.title} · ${formatDayMonth(fromISODate(event.date))}`,
                });
              }
            })
            .catch((e: Error) => Alert.alert('No se pudo eliminar', friendly(e))),
      },
    ]);
  };

  const leading = new Date(year, monthIndex, 1).getDay();
  const cells: (number | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const allSelected = filters.length === CATEGORY_ORDER.length;
  // Ancho exacto de cada día (7 columnas) a partir del ancho medido de la tarjeta
  const cellWidth = Math.floor((gridWidth || SCREEN_WIDTH - 40) / 7);

  return (
    <View className="flex-1">
      <Screen scroll>
        <Txt variant="overline" tone="teal">
          Calendario en pareja
        </Txt>
        <Txt variant="display" className="mt-1">
          {monthLabel(month)}
        </Txt>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-4" contentContainerStyle={{ paddingRight: 20 }}>
          <Chip label="Todos" selected={allSelected} onPress={() => setFilters(CATEGORY_ORDER)} />
          {CATEGORY_ORDER.map((key) => (
            <Chip
              key={key}
              label={CATEGORIES[key].label}
              icon={CATEGORIES[key].icon}
              color={CATEGORIES[key].color}
              selected={!allSelected && filters.includes(key)}
              onPress={() => toggleFilter(key)}
            />
          ))}
        </ScrollView>

        <Card className="mt-4 pb-2" style={{ paddingHorizontal: 6 }}>
          <View onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}>
          <View className="mb-2 flex-row items-center justify-between px-2">
            <Pressable onPress={() => changeMonth(-1)} hitSlop={10} accessibilityLabel="Mes anterior">
              <Ionicons name="chevron-back" size={22} color={colors.ink} />
            </Pressable>
            <Txt variant="heading">{monthLabel(month)}</Txt>
            <Pressable onPress={() => changeMonth(1)} hitSlop={10} accessibilityLabel="Mes siguiente">
              <Ionicons name="chevron-forward" size={22} color={colors.ink} />
            </Pressable>
          </View>
          <View className="flex-row self-center">
            {WEEKDAY_INITIALS.map((d, i) => (
              <View key={`${d}-${i}`} className="items-center py-1" style={{ width: cellWidth }}>
                <Txt variant="caption" tone="muted" className="font-semibold">
                  {d}
                </Txt>
              </View>
            ))}
          </View>
          <View className="flex-row flex-wrap self-center" style={{ width: cellWidth * 7 }}>
            {cells.map((day, i) => {
              if (!day) return <View key={`empty-${i}`} style={{ width: cellWidth, height: 48 }} />;
              const iso = toISODate(new Date(year, monthIndex, day));
              const isSelected = iso === selected;
              const isToday = iso === todayISO;
              const cats = byDay[iso] ?? [];
              return (
                <Pressable
                  key={iso}
                  onPress={() => {
                    tapLight();
                    setSelected(iso);
                  }}
                  accessibilityLabel={`${day}${cats.length ? `, ${cats.length} registros` : ''}`}
                  className="items-center justify-center"
                  style={{ width: cellWidth, height: 48 }}
                >
                  <View
                    className="h-8 w-8 items-center justify-center rounded-full"
                    style={{
                      backgroundColor: isSelected ? (isDark ? colors.fill : colors.teal) : 'transparent',
                      borderWidth: isToday && !isSelected ? 1.5 : 0,
                      borderColor: colors.teal,
                    }}
                  >
                    <Text
                      style={{ color: isSelected ? '#FFFFFF' : colors.ink }}
                      className={`text-[14px] ${isToday || isSelected ? 'font-bold' : ''}`}
                    >
                      {day}
                    </Text>
                  </View>
                  <View className="mt-0.5 h-1.5 flex-row">
                    {cats.slice(0, 3).map((c) => (
                      <View key={c} className="mx-[1px] h-1.5 w-1.5 rounded-full" style={{ backgroundColor: CATEGORIES[c].color }} />
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
          </View>
        </Card>

        <SectionTitle>{selected === todayISO ? 'Eventos de hoy' : `Eventos del ${formatDayMonth(fromISODate(selected))}`}</SectionTitle>
        {selectedEvents.length === 0 ? (
          <Txt tone="muted">Nada registrado este día. Toca + para añadir algo.</Txt>
        ) : (
          selectedEvents.map((e) => (
            <EventRow key={e.id} event={e} authorName={authorName(e)} onPress={() => openEdit(e)} onLongPress={() => showOptions(e)} />
          ))
        )}

        <SectionTitle>Próximos eventos</SectionTitle>
        {upcomingEvents.length === 0 ? (
          <Txt tone="muted">No hay planes próximos… ¿y si agendan una cita? 🍷</Txt>
        ) : (
          upcomingEvents.map((e) => (
            <EventRow key={`up-${e.id}`} event={e} authorName={authorName(e)} onPress={() => openEdit(e)} onLongPress={() => showOptions(e)} />
          ))
        )}

        {pastEvents.length ? (
          <>
            <SectionTitle>Pasados</SectionTitle>
            {pastEvents.map((e) => (
              <EventRow
                key={`past-${e.id}`}
                event={e}
                past
                authorName={authorName(e)}
                onPress={() => openEdit(e)}
                onLongPress={() => showOptions(e)}
              />
            ))}
          </>
        ) : null}
        <Txt variant="caption" tone="muted" className="mt-2">
          Toca un registro para editarlo · mantén presionado para más opciones.
        </Txt>
        <View className="h-16" />
      </Screen>

      <Pressable
        onPress={() => {
          tapLight();
          setEditing(null);
          setFormOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel="Agregar registro"
        className="absolute right-5 h-14 w-14 items-center justify-center rounded-full bg-teal dark:bg-teal-fill active:opacity-80"
        style={{
          bottom: 20,
          shadowColor: colors.teal,
          shadowOpacity: 0.4,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        }}
      >
        <Ionicons name="add" size={30} color="#FFFFFF" />
      </Pressable>

      <EventFormSheet visible={formOpen} onClose={() => setFormOpen(false)} initialDate={selected} event={editing} />
    </View>
  );
}
