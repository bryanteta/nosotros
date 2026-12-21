import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { searchMessages } from '../../services/chat';
import { dayLabel } from '../../services/chatLogic';
import type { ChatMessage } from '../../types/chat';
import { formatTime } from '../../utils/date';
import { BottomSheet } from '../BottomSheet';
import { Txt } from '../ui';

/** Buscar texto en la conversación, o ver solo mis favoritos. */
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
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [results, setResults] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) { setOnlyFavorites(initialFavorites);setMediaOnly(false); }
  }, [visible, initialFavorites]);

  useEffect(() => {
    if (!visible) return;
    const q = query.trim();
    if (!mediaOnly && !onlyFavorites && q.length < 2) {
      setResults([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      searchMessages(coupleId, q, onlyFavorites ? [...favorites] : undefined, mediaOnly)
        .then((r) => {
          if (!cancelled) {
            setResults(r.filter(hiddenFilter));
            setError(null);
          }
        })
        .catch(() => !cancelled && setError('No se pudo buscar. Revisa tu conexión.'))
        .finally(() => !cancelled && setLoading(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [mediaOnly, visible, query, onlyFavorites, coupleId, favorites, hiddenFilter]);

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
      <View className="mt-3 flex-row">
        <Pressable onPress={()=>setMediaOnly(v=>!v)} className="mr-2 rounded-full px-3 py-1.5" style={{backgroundColor:mediaOnly?colors.tealSoft:colors.paper}}>
          <Txt>{mediaOnly?'✓ ':''}Multimedia</Txt>
        </Pressable>
        <Pressable
          onPress={() => setOnlyFavorites((v) => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: onlyFavorites }}
          className="flex-row items-center rounded-full border px-3 py-1.5"
          style={{ borderColor: onlyFavorites ? colors.teal : colors.line, backgroundColor: onlyFavorites ? colors.tealSoft : 'transparent' }}
        >
          <Ionicons name={onlyFavorites ? 'star' : 'star-outline'} size={14} color={onlyFavorites ? colors.tealDeep : colors.muted} />
          <Text style={{ marginLeft: 6, color: onlyFavorites ? colors.tealDeep : colors.muted }}>Solo favoritos</Text>
        </Pressable>
      </View>

      <View className="mt-3" style={{ minHeight: 120 }}>
        {loading ? <ActivityIndicator color={colors.teal} style={{ marginTop: 20 }} /> : null}
        {error ? <Txt tone="coral">{error}</Txt> : null}
        {!loading && !error && results.length === 0 ? (
          <Txt tone="muted" className="mt-4 text-center">
            {onlyFavorites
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
