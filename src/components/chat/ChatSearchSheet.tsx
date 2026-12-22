import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { messageNear, searchMessages, type Day } from '../../services/chat';
import { friendly } from '../../utils/errors';
import { dayLabel } from '../../services/chatLogic';
import type { ChatMessage } from '../../types/chat';
import { formatLongDate, formatTime } from '../../utils/date';
import { BottomSheet } from '../BottomSheet';
import { DatePickerField } from '../DatePickerField';
import { Button, Txt } from '../ui';

const wholeDay = (d: Date): Day => ({
  from: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(),
  to: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(),
});

/** Buscar por texto o por fecha en la conversación, o ver solo mis favoritos. */
export function ChatSearchSheet({
  visible,
  coupleId,
  uid,
  partnerName,
  favorites,
  hiddenFilter,
  initialFavorites = false,
  onClose,
  onSelect,
}: {
  visible: boolean;
  coupleId: string;
  uid: string;
  partnerName: string;
  favorites: Set<string>;
  hiddenFilter: (m: ChatMessage) => boolean;
  initialFavorites?: boolean;
  onClose: () => void;
  onSelect: (m: ChatMessage) => void;
}) {
  const { colors } = useTheme();
  const [mediaOnly,setMediaOnly]=useState(false);
  const [query, setQuery] = useState('');
  const [date, setDate] = useState<Date | null>(null);
  const [going, setGoing] = useState(false);
  const day = useMemo(() => (date ? wholeDay(date) : null), [date]);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [results, setResults] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) { setOnlyFavorites(initialFavorites);setMediaOnly(false);setDate(null); }
  }, [visible, initialFavorites]);

  useEffect(() => {
    if (!visible) return;
    const q = query.trim();
    if (!day && !mediaOnly && !onlyFavorites && q.length < 2) {
      setResults([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      searchMessages(coupleId, q, onlyFavorites ? [...favorites] : undefined, mediaOnly, day)
        .then((r) => {
          if (!cancelled) {
            setResults(r.filter(hiddenFilter));
            setError(null);
          }
        })
        .catch((e) => {
          if (cancelled) return;
          setResults([]);
          setError(friendly(e));
        })
        .finally(() => !cancelled && setLoading(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [mediaOnly, visible, query, onlyFavorites, coupleId, favorites, hiddenFilter, day]);

  const goToDay = async () => {
    if (!day || going) return;
    setGoing(true);
    setError(null);
    try {
      const found = await messageNear(coupleId, day, hiddenFilter);
      if (!found) setError('Todavía no hay mensajes en la conversación.');
      else if (found.exact) onSelect(found.message);
      else
        Alert.alert('Ese día no hablaron por aquí', `Lo más cercano es del ${formatLongDate(new Date(found.message.createdAt))}.`, [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Ir ahí', onPress: () => onSelect(found.message) },
        ]);
    } catch (e) {
      setError(friendly(e));
    } finally {
      setGoing(false);
    }
  };

  useEffect(()=>{
    const next=results.reduce((n,m)=>Math.min(n,m.expiresAt??Infinity),Infinity);
    if(!isFinite(next))return;
    const t=setTimeout(()=>setResults(prev=>prev.filter(m=>!m.expiresAt||m.expiresAt>Date.now())),Math.min(2147483647, Math.max(0,next-Date.now())));
    return ()=>clearTimeout(t);
  },[results]);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Buscar en el chat">
      <View className="flex-row items-center rounded-full border border-line bg-paper px-4 dark:border-line-dark dark:bg-paper-dark">
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Palabra o frase…"
          placeholderTextColor={colors.muted}
          autoFocus={!initialFavorites}
          style={{ flex: 1, color: colors.ink, fontSize: 15, paddingVertical: 10, marginLeft: 8 }}
          accessibilityLabel="Buscar"
        />
      </View>
      <View className="mt-3 flex-row flex-wrap" style={{ rowGap: 8 }}>
        <Filter icon="calendar-outline" label="Fecha" on={!!date} toggle={() => setDate((v) => (v ? null : new Date()))} />
        <Filter icon="images-outline" label="Multimedia" on={mediaOnly} toggle={() => setMediaOnly((v) => !v)} />
        <Filter icon="star-outline" label="Favoritos" on={onlyFavorites} toggle={() => setOnlyFavorites((v) => !v)} />
      </View>
      {date ? (
        <View className="mt-3">
          <DatePickerField value={date} onChange={setDate} maximumDate={new Date()} />
          <Button
            title="Ir a ese día en el chat"
            icon="arrow-forward"
            size="sm"
            variant="secondary"
            className="mt-2"
            loading={going}
            onPress={() => void goToDay()}
          />
        </View>
      ) : null}

      <View className="mt-3" style={{ minHeight: 120 }}>
        {loading ? <ActivityIndicator color={colors.teal} style={{ marginTop: 20 }} /> : null}
        {error ? <Txt tone="coral">{error}</Txt> : null}
        {!loading && !error && results.length === 0 ? (
          <Txt tone="muted" className="mt-4 text-center">
            {day && !onlyFavorites
              ? 'Nada de ese día coincide.'
              : onlyFavorites
              ? favorites.size
                ? 'Ningún favorito coincide.'
                : 'Aún no tienes mensajes favoritos. Mantén presionado un mensaje y toca "Favorito".'
              : !mediaOnly && query.trim().length < 2
                ? 'Escribe al menos 2 letras.'
                : 'Sin resultados.'}
          </Txt>
        ) : null}
        {results.map((m) => (
          <Pressable
            key={m.id}
            onPress={() => onSelect(m)}
            accessibilityRole="button"
            className="border-b border-line py-3 active:opacity-70 dark:border-line-dark"
          >
            <View className="flex-row justify-between">
              <Text style={{ color: colors.coral, fontWeight: '600', fontSize: 13 }}>{m.senderId === uid ? 'Tú' : partnerName}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {dayLabel(m.createdAt)} · {formatTime(new Date(m.createdAt))}
              </Text>
            </View>
            <Text numberOfLines={2} style={{ color: colors.ink, fontSize: 15, marginTop: 2 }}>
              {m.body}
            </Text>
          </Pressable>
        ))}
      </View>
    </BottomSheet>
  );
}

function Filter({
  icon,
  label,
  on,
  toggle,
}: {
  icon: 'calendar-outline' | 'images-outline' | 'star-outline';
  label: string;
  on: boolean;
  toggle: () => void;
}) {
  const { colors } = useTheme();
  const tint = on ? colors.tealDeep : colors.muted;
  return (
    <Pressable
      onPress={toggle}
      hitSlop={6}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      className="mr-2 flex-row items-center rounded-full border px-3 py-1.5"
      style={{ borderColor: on ? colors.teal : colors.line, backgroundColor: on ? colors.tealSoft : 'transparent' }}
    >
      <Ionicons name={on ? 'checkmark' : icon} size={14} color={tint} />
      <Text style={{ marginLeft: 6, color: tint }}>{label}</Text>
    </Pressable>
  );
}
