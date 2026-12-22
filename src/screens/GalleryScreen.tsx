import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MediaTile } from '../components/chat/MediaView';
import { themes } from '../components/chat/ChatTools';
import { VoiceMessage } from '../components/chat/VoiceMessage';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Button, Chip, Txt } from '../components/ui';
import { useAppLock } from '../context/AppLockContext';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { useCaptureGuard } from '../hooks/useCaptureGuard';
import { useGallery } from '../hooks/useGallery';
import type { RootStackParamList } from '../navigation/types';
import type { GalleryKind } from '../services/chat';
import { dayLabel } from '../services/chatLogic';
import { siteOf, type GalleryItem, type GalleryRow } from '../services/galleryLogic';
import { stopVoice } from '../services/voicePlayer';
import type { ChatMessage } from '../types/chat';
import { formatTime } from '../utils/date';
import { firstName } from '../utils/format';

const TABS: { kind: GalleryKind; label: string; icon: 'image-outline' | 'videocam-outline' | 'mic-outline' | 'link-outline'; empty: string }[] = [
  { kind: 'image', label: 'Fotos', icon: 'image-outline', empty: 'Las fotos que se envíen en el chat aparecerán aquí.' },
  { kind: 'video', label: 'Videos', icon: 'videocam-outline', empty: 'Los videos que se envíen en el chat aparecerán aquí.' },
  { kind: 'voice', label: 'Audios', icon: 'mic-outline', empty: 'Las notas de voz del chat aparecerán aquí.' },
  { kind: 'link', label: 'Enlaces', icon: 'link-outline', empty: 'Los enlaces que se compartan en el chat aparecerán aquí.' },
];
const GAP = 3;

export default function GalleryScreen() {
  useCaptureGuard('chat');
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const { colors } = useTheme();
  const { locked } = useAppLock();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [kind, setKind] = useState<GalleryKind>('image');
  useEffect(() => {
    if (!focused || locked) stopVoice();
  }, [focused, locked, kind]);
  useEffect(() => () => stopVoice(), []);
  return (
    <View className="flex-1 bg-paper dark:bg-paper-dark" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center border-b border-line bg-card px-2 py-2 dark:border-line-dark dark:bg-card-dark">
        <Pressable
          onPress={() => navigation.goBack()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          className="h-10 w-10 items-center justify-center rounded-full active:opacity-60"
        >
          <Ionicons name="chevron-back" size={26} color={colors.ink} />
        </Pressable>
        <Txt className="flex-1 text-[17px] font-semibold" accessibilityRole="header">
          Compartido en el chat
        </Txt>
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 12 }}>
          {TABS.map((t) => (
            <Chip key={t.kind} label={t.label} icon={t.icon} selected={kind === t.kind} onPress={() => setKind(t.kind)} />
          ))}
        </ScrollView>
      </View>
      {userDoc && couple && !locked ? (
        <Page
          key={kind}
          kind={kind}
          uid={userDoc.uid}
          coupleId={couple.coupleId}
          partnerName={firstName(partner?.displayName) || 'Tu pareja'}
          locate={(m) => navigation.popTo('Chat', { find: m.id })}
        />
      ) : null}
    </View>
  );
}

function Page({
  kind,
  uid,
  coupleId,
  partnerName,
  locate,
}: {
  kind: GalleryKind;
  uid: string;
  coupleId: string;
  partnerName: string;
  locate: (m: ChatMessage) => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const grid = kind === 'image' || kind === 'video';
  const columns = grid ? (width > 600 ? 5 : 3) : 1;
  const { rows, loading, more, error, loadMore, reload } = useGallery(coupleId, uid, kind, columns);
  const size = Math.floor((width - 28 - GAP * (columns - 1)) / columns);
  const tab = TABS.find((t) => t.kind === kind)!;

  const renderItem = useCallback(
    ({ item: row }: { item: GalleryRow }) => {
      if (row.kind === 'title')
        return (
          <Txt className="mb-2 mt-4 font-semibold" accessibilityRole="header">
            {row.label}
          </Txt>
        );
      if (row.kind === 'tiles')
        return (
          <View className="flex-row" style={{ gap: GAP, marginBottom: GAP }}>
            {row.items.map(({ key, message: m }) => (
              <ErrorBoundary key={key} area="una miniatura" fallback={null}>
                <MediaTile
                  media={m.media!}
                  size={size}
                  temporary={!!m.expiresAt}
                  receivedId={m.senderId === uid ? undefined : m.id}
                  label={`${m.type === 'video' ? 'Video' : 'Foto'} de ${m.senderId === uid ? 'ti' : partnerName}, ${dayLabel(m.createdAt)}`}
                  locate={() => locate(m)}
                />
              </ErrorBoundary>
            ))}
          </View>
        );
      return (
        <ErrorBoundary area="un elemento de la galería" fallback={null}>
          <ListItem item={row.item} mine={row.item.message.senderId === uid} partnerName={partnerName} locate={locate} />
        </ErrorBoundary>
      );
    },
    [size, uid, partnerName, locate],
  );

  if (!rows.length)
    return (
      <View className="flex-1 items-center justify-center px-10">
        {error ? (
          <>
            <Txt className="mb-2 text-4xl">📡</Txt>
            <Txt tone="muted" className="mb-4 text-center">
              {error}
            </Txt>
            <Button title="Reintentar" icon="refresh" variant="secondary" onPress={reload} />
          </>
        ) : loading ? (
          <ActivityIndicator color={colors.teal} />
        ) : (
          <>
            <Ionicons name={tab.icon} size={44} color={colors.muted} />
            <Txt tone="muted" className="mt-3 text-center">
              {tab.empty}
            </Txt>
          </>
        )}
      </View>
    );
  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.key}
      renderItem={renderItem}
      onEndReached={error ? undefined : loadMore}
      onEndReachedThreshold={0.8}
      initialNumToRender={9}
      maxToRenderPerBatch={6}
      windowSize={5}
      removeClippedSubviews
      contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: insets.bottom + 24 }}
      ListFooterComponent={
        error ? (
          <View className="items-center py-5">
            <Txt variant="caption" tone="muted" className="mb-2 text-center">
              {error}
            </Txt>
            <Button title="Reintentar" size="sm" variant="secondary" onPress={loadMore} />
          </View>
        ) : loading && more ? (
          <ActivityIndicator color={colors.teal} style={{ marginVertical: 18 }} />
        ) : (
          <Txt variant="caption" tone="muted" className="mt-6 text-center">
            No incluye lo eliminado, lo que ocultaste ni lo de una sola apertura.
          </Txt>
        )
      }
    />
  );
}

function ListItem({
  item,
  mine,
  partnerName,
  locate,
}: {
  item: GalleryItem;
  mine: boolean;
  partnerName: string;
  locate: (m: ChatMessage) => void;
}) {
  const { colors } = useTheme();
  const { message: m, url } = item;
  const open = () => {
    if (url) Linking.openURL(url).catch(() => Alert.alert('No se pudo abrir', 'No hay una app para abrir este enlace.'));
  };
  return (
    <View className="mb-2 rounded-2xl border border-line bg-card px-3.5 py-3 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-center">
        <Txt variant="caption" tone="muted" className="flex-1">
          {mine ? 'Tú' : partnerName} · {dayLabel(m.createdAt)}, {formatTime(new Date(m.createdAt))}
        </Txt>
        {m.expiresAt ? <Ionicons name="time-outline" size={15} color={colors.muted} accessibilityLabel="Temporal" /> : null}
        <Pressable
          onPress={() => locate(m)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Ver en el chat"
          className="ml-3 active:opacity-60"
        >
          <Ionicons name="chatbubble-ellipses-outline" size={19} color={colors.tealDeep} />
        </Pressable>
      </View>
      {url ? (
        <Pressable onPress={open} accessibilityRole="link" accessibilityLabel={`Abrir ${siteOf(url)}`} className="mt-1.5 flex-row items-center active:opacity-70">
          <View className="mr-3 h-10 w-10 items-center justify-center rounded-xl bg-teal-soft dark:bg-teal-soft-dark">
            <Ionicons name="link" size={19} color={colors.tealDeep} />
          </View>
          <View className="flex-1">
            <Txt className="font-semibold" numberOfLines={1}>
              {siteOf(url)}
            </Txt>
            <Txt variant="caption" tone="muted" numberOfLines={2}>
              {url}
            </Txt>
          </View>
        </Pressable>
      ) : (
        <VoiceMessage
          id={m.clientId}
          path={m.media!.path}
          duration={m.media!.duration}
          wave={m.media!.wave}
          temporary={!!m.expiresAt}
          receivedId={mine ? undefined : m.id}
          createdAt={m.createdAt}
          mine={false}
          author={mine ? 'me' : 'partner'}
          accent={themes[0][1]}
          onLongPress={() => locate(m)}
        />
      )}
    </View>
  );
}
