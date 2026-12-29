import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AvatarFace } from '../components/Avatar';
import { BottomSheet } from '../components/BottomSheet';
import { Cover, SeekBar } from '../components/music/MusicParts';
import { Button, Chip, Input, Txt } from '../components/ui';
import type { IoniconName } from '../constants/categories';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { sendPoke } from '../services/db';
import { joinMusic, leaveMusic, musicOrder, NUDGE_MAX, retryMusic, setNudge, useMusic, viewMusic } from '../services/music';
import { clockLabel, type Indexed, type QueueItem, searchSongs, shuffled } from '../services/musicLogic';
import { friendly } from '../utils/errors';
import { firstName } from '../utils/format';
import { success, tapLight } from '../utils/haptics';

const INVITE = '🎧 ¿Escuchamos música juntos? Te espero en Nuestra música';
const INVITE_WAIT = 60_000;
type Row = { kind: 'song'; song: Indexed } | { kind: 'queue'; item: QueueItem; song: Indexed | undefined; first: boolean };

const order = (o: Parameters<typeof musicOrder>[0]) => {
  void tapLight();
  void musicOrder(o).then((sent) => {
    if (!sent) Alert.alert('Sin conexión con la emisora', 'Espera un momento e inténtalo otra vez.');
  });
};

export default function MusicScreen() {
  const music = useMusic();
  const { room, songs, joined, link, people } = music;
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const uid = userDoc?.uid ?? '';
  const partnerName = firstName(partner?.displayName);
  const partnerHere = people.some((p) => p !== uid);

  useEffect(() => viewMusic(), []);

  const [tab, setTab] = useState<'songs' | 'queue'>('songs');
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState(false);
  const [note, setNote] = useState('');
  const noteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tell = useCallback((text: string) => {
    setNote(text);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(''), 1_800);
  }, []);
  useEffect(() => () => clearTimeout(noteTimer.current), []);

  const wantedText = useDeferredValue(query);
  const found = useMemo(() => searchSongs(songs ?? [], wantedText), [songs, wantedText]);
  const byId = useMemo(() => new Map((songs ?? []).map((s) => [s.id, s])), [songs]);
  const queue = room?.queue;
  const rows = useMemo<Row[]>(
    () =>
      tab === 'songs'
        ? found.map((song) => ({ kind: 'song', song }))
        : (queue ?? []).map((item, i) => ({ kind: 'queue', item, song: byId.get(item.id), first: i === 0 })),
    [tab, found, queue, byId],
  );

  // ─── Invitar ───────────────────────────────────────────────────────────────
  const [inviting, setInviting] = useState(false);
  const invitedAt = useRef(0);
  const invite = async () => {
    if (!userDoc || !partner || !couple || inviting) return;
    if (Date.now() - invitedAt.current < INVITE_WAIT) return tell('Ya le avisaste hace un momento');
    setInviting(true);
    try {
      await sendPoke({ coupleId: couple.coupleId, sender: userDoc, receiver: partner, type: 'preset', message: INVITE });
      invitedAt.current = Date.now();
      void success();
      tell(`Invitación enviada a ${partnerName}`);
    } catch (e) {
      Alert.alert('No se pudo invitar', friendly(e));
    } finally {
      setInviting(false);
    }
  };

  const current = room?.current ?? null;
  const playingId = current?.id;
  const renderItem = useCallback(
    ({ item: row }: { item: Row }) =>
      row.kind === 'song' ? (
        <SongRow song={row.song} playing={row.song.id === playingId} tell={tell} />
      ) : (
        <QueueRow item={row.item} song={row.song} first={row.first} who={row.item.by === uid ? 'Tú' : partnerName} />
      ),
    [playingId, tell, uid, partnerName],
  );

  const broken = link === 'denied' || (!songs && (link === 'lost' || music.songsFailed));
  const presence = joined
    ? partnerHere ? `${partnerName} y tú escuchan juntos` : `Escuchas tú · ${partnerName} no está aquí`
    : partnerHere ? `${partnerName} está escuchando` : 'Nadie está escuchando';

  const header = (
    <View className="px-4 pb-2 pt-4">
      <View className="rounded-2xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
        <View className="flex-row items-center">
          <Cover id={current?.id ?? null} size={76} radius={14} />
          <View className="ml-4 flex-1">
            <Txt className="text-[17px] font-semibold" numberOfLines={2}>{current?.title ?? 'Elijan una canción'}</Txt>
            <Txt tone="muted" numberOfLines={1}>
              {current ? current.artist || current.album || 'Artista desconocido' : 'Sonará en los dos teléfonos'}
            </Txt>
            {room?.loading ? <Txt variant="caption" tone="muted">Preparando…</Txt> : null}
            {music.held ? <Txt variant="caption" tone="muted">En pausa aquí hasta que termine el audio</Txt> : null}
          </View>
        </View>
        {current ? (
          <View className="mt-3">
            <SeekBar seconds={current.seconds} running={focused && !!room?.playing} onSeek={(pos) => order({ t: 'seek', pos })} />
            <View className="mt-1 flex-row items-center justify-center">
              <Control icon="play-skip-back" label="Anterior" onPress={() => order({ t: 'prev' })} />
              <Control
                big
                icon={room?.playing ? 'pause' : 'play'}
                label={room?.playing ? 'Pausar para los dos' : 'Reproducir para los dos'}
                onPress={() => order({ t: room?.playing ? 'pause' : 'play' })}
              />
              <Control icon="play-skip-forward" label="Siguiente" onPress={() => order({ t: 'next' })} />
            </View>
          </View>
        ) : null}
        <View className="mt-3 flex-row items-center border-t border-line pt-3 dark:border-line-dark">
          {partnerHere ? (
            <View className="mr-2 h-7 w-7 overflow-hidden rounded-full bg-teal-soft dark:bg-teal-soft-dark">
              <AvatarFace avatarId={partner?.avatarId} mood={partner?.currentMood} size={28} />
            </View>
          ) : null}
          <Txt variant="caption" tone="muted" className="mr-2 flex-1" accessibilityLiveRegion="polite">{presence}</Txt>
          {!joined && current ? (
            <Button size="sm" title={partnerHere ? 'Unirme' : 'Escuchar'} icon="headset" onPress={() => void joinMusic()} />
          ) : !partnerHere && partner ? (
            <Button size="sm" variant="secondary" title="Invitar" icon="paper-plane-outline" loading={inviting} onPress={() => void invite()} />
          ) : null}
        </View>
      </View>

      <View className="mb-1 mt-4 flex-row items-center">
        <Chip label="Canciones" selected={tab === 'songs'} onPress={() => setTab('songs')} icon="musical-notes-outline" />
        <Chip label={queue?.length ? `En cola · ${queue.length}` : 'En cola'} selected={tab === 'queue'} onPress={() => setTab('queue')} icon="list" />
        <View className="flex-1" />
        {tab === 'songs' && found.length > 1 ? (
          <Pressable
            onPress={() => {
              order({ t: 'add', ids: shuffled(found).slice(0, 200).map((s) => s.id) });
              tell('Agregadas a la cola, mezcladas');
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Agregar todas a la cola, mezcladas"
            className="h-10 w-10 items-center justify-center rounded-full active:opacity-60"
          >
            <Ionicons name="shuffle" size={22} color={colors.tealDeep} />
          </Pressable>
        ) : null}
        {tab === 'queue' && queue?.length ? (
          <Pressable
            onPress={() =>
              Alert.alert('¿Vaciar la cola?', 'La canción que suena sigue. Se vacía para los dos.', [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Vaciar', style: 'destructive', onPress: () => order({ t: 'clear' }) },
              ])
            }
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Vaciar la cola"
            className="h-10 w-10 items-center justify-center rounded-full active:opacity-60"
          >
            <Ionicons name="trash-outline" size={20} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {tab === 'songs' && songs?.length ? (
        <Input
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar canción, artista o álbum"
          accessibilityLabel="Buscar en nuestra música"
          autoCorrect={false}
          returnKeyType="search"
          className="mt-2"
        />
      ) : null}
    </View>
  );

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
        <View className="ml-1 flex-1">
          <Txt className="text-[17px] font-semibold" numberOfLines={1}>Nuestra música</Txt>
          {songs && link !== 'on' && link !== 'off' ? <Txt variant="caption" tone="muted">Reconectando…</Txt> : null}
        </View>
        <Pressable
          onPress={() => setOptions(true)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Opciones de música"
          className="h-10 w-10 items-center justify-center rounded-full active:opacity-60"
        >
          <Ionicons name="options-outline" size={21} color={colors.ink} />
        </Pressable>
      </View>

      {broken ? (
        <View className="flex-1 items-center justify-center px-10">
          <Txt className="mb-2 text-4xl">📻</Txt>
          <Txt variant="title" className="mb-1 text-center">
            {link === 'denied' ? 'La emisora no los reconoce' : 'La emisora no responde'}
          </Txt>
          <Txt tone="muted" className="mb-5 text-center">
            {link === 'denied'
              ? 'Falta indicarle cuál es su pareja en la computadora de la música.'
              : 'Revisa que la computadora de la música esté encendida y con internet.'}
          </Txt>
          <Button title="Reintentar" icon="refresh" variant="secondary" onPress={retryMusic} />
        </View>
      ) : !songs || !room ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.teal} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => (r.kind === 'song' ? r.song.id : 'q' + r.item.q)}
          renderItem={renderItem}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <Txt tone="muted" className="px-10 pt-8 text-center">
              {tab === 'queue'
                ? 'No hay nada en cola. Toca + en una canción para agregarla.'
                : query
                  ? 'Ninguna canción coincide.'
                  : 'Todavía no hay canciones. Copia tu música a la carpeta de la emisora y aparecerá aquí.'}
            </Txt>
          }
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={12}
          windowSize={9}
          contentContainerStyle={{ paddingBottom: insets.bottom + 60 }}
        />
      )}

      {note ? (
        <View pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', bottom: insets.bottom + 20 }}>
          <View accessibilityLiveRegion="polite" className="flex-row items-center rounded-full border border-line bg-card px-4 py-2 dark:border-line-dark dark:bg-card-dark">
            <Ionicons name="checkmark-circle" size={16} color={colors.teal} />
            <Txt variant="caption" className="ml-2">{note}</Txt>
          </View>
        </View>
      ) : null}

      <BottomSheet visible={options} onClose={() => setOptions(false)} title="Opciones de música">
        <Txt className="font-semibold">Ajuste de sonido</Txt>
        <Txt variant="caption" tone="muted" className="mb-3">
          Los audífonos Bluetooth suelen sonar un poco tarde. Si tu teléfono va atrasado respecto al de {partnerName}, súbelo hasta que coincidan.
        </Txt>
        <View className="mb-5 flex-row items-center justify-center">
          <Control icon="remove" label="Atrasar 25 milésimas" onPress={() => setNudge(music.nudge - 25)} disabled={music.nudge <= -NUDGE_MAX} />
          <Txt className="w-28 text-center text-[17px] font-semibold" accessibilityLiveRegion="polite">
            {music.nudge > 0 ? '+' : ''}{music.nudge} ms
          </Txt>
          <Control icon="add" label="Adelantar 25 milésimas" onPress={() => setNudge(music.nudge + 25)} disabled={music.nudge >= NUDGE_MAX} />
        </View>
        {joined ? (
          <Button
            title="Dejar de escuchar"
            icon="exit-outline"
            variant="outline"
            onPress={() => {
              leaveMusic();
              setOptions(false);
            }}
          />
        ) : null}
        <Txt variant="caption" tone="muted" className="mt-3 text-center">
          Pausar o cambiar de canción lo hace para los dos. “Dejar de escuchar” solo te saca a ti.
        </Txt>
      </BottomSheet>
    </View>
  );
}

function Control({ icon, label, onPress, big = false, disabled = false }: { icon: IoniconName; label: string; onPress: () => void; big?: boolean; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={`mx-3 items-center justify-center rounded-full active:opacity-60 ${big ? 'h-14 w-14' : 'h-12 w-12'} ${disabled ? 'opacity-40' : ''}`}
      style={{ backgroundColor: big ? colors.fill : 'transparent' }}
    >
      <Ionicons name={icon} size={big ? 28 : 24} color={big ? '#FFFFFF' : colors.ink} />
    </Pressable>
  );
}

const SongRow = React.memo(function SongRow({ song, playing, tell }: { song: Indexed; playing: boolean; tell: (t: string) => void }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-center px-4">
      <Pressable
        onPress={() => order({ t: 'now', id: song.id })}
        accessibilityRole="button"
        accessibilityLabel={`Reproducir ${song.title}${song.artist ? `, de ${song.artist}` : ''}`}
        accessibilityState={{ selected: playing }}
        className="flex-1 flex-row items-center py-2 active:opacity-60"
      >
        <Cover id={song.id} size={46} />
        <View className="ml-3 flex-1">
          <Txt className="font-medium" numberOfLines={1} style={playing ? { color: colors.teal } : undefined}>{song.title}</Txt>
          <Txt variant="caption" tone="muted" numberOfLines={1}>
            {[song.artist, clockLabel(song.seconds)].filter(Boolean).join(' · ')}
          </Txt>
        </View>
        {playing ? <Ionicons name="volume-medium" size={18} color={colors.teal} /> : null}
      </Pressable>
      <Pressable
        onPress={() => {
          order({ t: 'add', ids: [song.id] });
          tell('Agregada a la cola');
        }}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`Agregar ${song.title} a la cola`}
        className="ml-1 h-11 w-11 items-center justify-center rounded-full active:opacity-60"
      >
        <Ionicons name="add" size={24} color={colors.tealDeep} />
      </Pressable>
    </View>
  );
});

const QueueRow = React.memo(function QueueRow({ item, song, first, who }: { item: QueueItem; song: Indexed | undefined; first: boolean; who: string }) {
  const { colors } = useTheme();
  const title = song?.title ?? 'Canción no disponible';
  return (
    <View className="flex-row items-center px-4">
      <Pressable
        onPress={() => order({ t: 'jump', q: item.q })}
        accessibilityRole="button"
        accessibilityLabel={`Pasar a ${title}`}
        className="flex-1 flex-row items-center py-2 active:opacity-60"
      >
        <Cover id={item.id} size={46} />
        <View className="ml-3 flex-1">
          <Txt className="font-medium" numberOfLines={1}>{title}</Txt>
          <Txt variant="caption" tone="muted" numberOfLines={1}>
            {[who, song?.artist].filter(Boolean).join(' · ')}
          </Txt>
        </View>
      </Pressable>
      {first ? null : (
        <Pressable
          onPress={() => order({ t: 'top', q: item.q })}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={`Poner ${title} como siguiente`}
          className="h-11 w-10 items-center justify-center active:opacity-60"
        >
          <Ionicons name="arrow-up" size={20} color={colors.tealDeep} />
        </Pressable>
      )}
      <Pressable
        onPress={() => order({ t: 'remove', q: item.q })}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`Quitar ${title} de la cola`}
        className="h-11 w-10 items-center justify-center active:opacity-60"
      >
        <Ionicons name="close" size={20} color={colors.muted} />
      </Pressable>
    </View>
  );
});
