import React, { createContext, useContext, useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, { ZoomIn, useReducedMotion } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Picker from 'expo-image-picker';
import { AvatarFace } from '../Avatar';
import { BottomSheet } from '../BottomSheet';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../services/supabase';
import { builtins, recent, palette, type Sticker } from '../../services/stickerLogic';
import {
  photoSource,
  chatSource,
  library,
  transparent,
  createSticker,
  stickerFile,
  cachedSticker,
  forgetSticker,
} from '../../services/stickers';

type Catalog = { items: Map<string, Sticker>; resolve: (path: string) => Promise<string> };
export const StickerContext = createContext<Catalog | null>(null);
const warn = (e: unknown) =>
  Alert.alert('Stickers', e instanceof Error ? e.message : 'No se pudo completar. Inténtalo de nuevo.');
let channelId=0;
const shared = 'Nuestros';
const tabs = ['Recientes', 'Favoritos', 'Amor', 'Risas', 'Chispa', 'Avatares', shared];

function useList(key: string) {
  const [ids, set] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(key)
      .then((raw) => {
        const list = JSON.parse(raw || '[]');
        if (live && Array.isArray(list)) set(list.filter((i) => typeof i === 'string'));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key]);
  return [
    ids,
    (next: string[]) => {
      set(next);
      void AsyncStorage.setItem(key, JSON.stringify(next)).catch(warn);
    },
  ] as const;
}
export function useStickers(uid: string, couple: string, focused: boolean) {
  const key = 'nosotros.chat.stickers.' + uid + '.' + couple;
  const [favorites, saveFav] = useList(key + '.stars');
  const [history, saveHistory] = useList(key + '.recent');
  const [visible, show] = useState(false);
  const [source, setSource] = useState<string>();
  const [custom, set] = useState<Sticker[]>([]);
  const [offline, fail] = useState(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++generation.current;
    try {
      const data = await library(couple);
      if (generation.current === n) {
        set(data);
        fail(false);
      }
    } catch {
      if (generation.current === n) fail(true);
    }
  }, [couple]);
  useEffect(() => {
    if (!focused) return;
    const channel = supabase
      .channel('stickers-' + couple+'-'+(++channelId))
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_stickers', filter: 'couple_id=eq.' + couple },
        () => void refresh(),
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_stickers' }, ({ old }) =>
        set((prev) => prev.filter((s) => s.id !== old.id)),
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR') void refresh();
      });
    return () => {
      generation.current++;
      void supabase.removeChannel(channel);
    };
  }, [focused, couple, refresh]);
  const resolve = useMemo(() => (focused ? stickerFile : async () => ''), [couple, uid, focused]);
  const catalog = useMemo(
    () => ({ items: new Map([...builtins, ...custom].map((s) => [s.id, s])), resolve }),
    [custom, resolve],
  );
  function close() {
    show(false);
    setSource(undefined);
  }
  return {
    uid,
    couple,
    custom,
    visible,
    source,
    clearSource: () => setSource(undefined),
    offline,
    refresh,
    catalog,
    history,
    favorites,
    close,
    open: (path?: string) => {
      Keyboard.dismiss();
      setSource(path);
      show(true);
      void refresh();
    },
    toggle: (id: string) =>
      saveFav(favorites.includes(id) ? favorites.filter((i) => i !== id) : [id, ...favorites]),
    used: (id: string) => {
      saveHistory(recent(history, id));
      close();
    },
    gallery: async () => {
      try {
        const result = await Picker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 1,
        });
        if (!result.canceled) setSource(result.assets[0].uri);
      } catch (e) {
        warn(e);
      }
    },
  };
}

const Art = React.memo(ArtBase);
function ArtBase({ s, size, preview, play = false }: { s: Sticker; size: number; preview?: string; play?: boolean }) {
  const { resolve } = useContext(StickerContext)!;
  // Si ya está en el teléfono se pinta al instante, sin indicador de carga
  const [uri, set] = useState<string | undefined>(() => (s.path ? cachedSticker(s.path) : undefined));
  const reduced = useReducedMotion();
  const source = useMemo(() => ({ uri: preview || uri }), [preview, uri]);
  useEffect(() => {
    let live = true;
    const hit = s.path ? cachedSticker(s.path) : undefined;
    set(hit);
    if (s.path && !hit)
      resolve(s.path)
        .then((v) => {
          if (live) set(v);
        })
        .catch(() => {
          if (live) set('');
        });
    return () => {
      live = false;
    };
  }, [s.path, resolve]);
  const side = size * 0.76;
  const label = {
    fontSize: size * 0.155,
    fontWeight: '900' as const,
    textAlign: 'center' as const,
    width: size,
    lineHeight: size * 0.19,
  };
  return (
    <Animated.View
      entering={play && s.animated && !reduced ? ZoomIn.springify().damping(9) : undefined}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      {preview || s.path ? (
        preview || uri ? (
          <Image
            source={source}
            fadeDuration={0}
            resizeMode="contain"
            style={{ width: size, height: size, borderRadius: 15 }}
          />
        ) : uri === '' ? (
          <Text>⚠️</Text>
        ) : (
          <ActivityIndicator />
        )
      ) : s.avatar ? (
        <>
          <AvatarFace light avatarId={s.avatar} mood={s.mood} size={side} />
          <Text style={{ position: 'absolute', right: 0, top: 0, fontSize: size * 0.29 }}>{s.emoji}</Text>
        </>
      ) : (
        <View style={{ transform: [{ rotate: '-9deg' }] }}>
          <Text style={{ fontSize: size * 0.59 }}>{s.emoji}</Text>
          <Text style={{ position: 'absolute', top: 0, right: 3, fontSize: size * 0.2 }}>✨</Text>
        </View>
      )}
      {!!s.label && (
        <View style={{ position: 'absolute', bottom: 1, transform: [{ rotate: '-4deg' }] }}>
          {['#39233F', s.color].map((color, i) => (
            <Text
              key={i}
              adjustsFontSizeToFit
              numberOfLines={2}
              style={[
                label,
                {
                  color,
                  textShadowColor: '#39233F',
                  textShadowRadius: 3,
                  textShadowOffset: { width: 0, height: 1 },
                },
                !i && { position: 'absolute', top: 1 },
              ]}
            >
              {s.label}
            </Text>
          ))}
        </View>
      )}
    </Animated.View>
  );
}
// La lista desmonta y vuelve a montar las burbujas al desplazar. Sin esto la
// animación de entrada se repetía cada vez que un sticker volvía a la pantalla.
const played = new Set<string>();
function shouldPlay(messageKey: string | undefined, createdAt: number | undefined) {
  if (!messageKey || played.has(messageKey)) return false;
  played.add(messageKey);
  if (played.size > 500) played.delete(played.values().next().value as string);
  return createdAt !== undefined && Date.now() - createdAt < 15000;
}

export function StickerMessage({ id, messageKey, createdAt }: { id: string; messageKey?: string; createdAt?: number }) {
  const s = useContext(StickerContext)?.items.get(id);
  const { colors } = useTheme();
  const [play] = useState(() => shouldPlay(messageKey, createdAt));
  return s ? (
    <Art s={s} size={150} play={play} />
  ) : (
    <Text style={{ backgroundColor: colors.card, color: colors.muted, padding: 8 }}>Sticker no disponible</Text>
  );
}
function Chip({ name, on, action }: { name: string; on?: boolean; action: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!on }}
      onPress={action}
      style={{
        paddingHorizontal: 13,
        paddingVertical: 10,
        borderRadius: 20,
        marginRight: 6,
        backgroundColor: on ? colors.fill : colors.paper,
      }}
    >
      <Text style={{ fontWeight: '700', color: on ? 'white' : colors.ink }}>{name}</Text>
    </Pressable>
  );
}
type Shelf = ReturnType<typeof useStickers>;
function Editor({ shelf, done }: { shelf: Shelf; done: () => void }) {
  const { colors } = useTheme();
  const [original, load] = useState('');
  const [base, set] = useState('');
  const [label, caption] = useState('');
  const [pack, name] = useState('');
  const [color, paint] = useState(palette[0]);
  const [animated, motion] = useState(true);
  const [busy, wait] = useState(false);
  const [level, select] = useState(0);
  useEffect(() => {
    let live = true;
    const src = shelf.source!;
    (src.startsWith(shelf.couple + '/') ? chatSource(src) : photoSource(src))
      .then((v) => {
        if (live) {
          load(v);
          set(v);
        }
      })
      .catch((e) => {
        if (live) {
          warn(e);
          shelf.close();
        }
      });
    return () => {
      live = false;
    };
  }, [shelf.source]);
  if (!base) return <ActivityIndicator />;
  const options = { pack: pack.trim() || shared, label: label.trim(), color, animated };
  async function save() {
    if (busy) return;
    if (shelf.offline)
      return Alert.alert(
        'Colección no disponible',
        'Revisa la conexión y que la migración 004 esté aplicada en Supabase.',
      );
    if (tabs.slice(0, -1).includes(options.pack)) return Alert.alert('Elige otro nombre de colección');
    wait(true);
    try {
      await createSticker(shelf.couple, shelf.uid, base, options);
      await shelf.refresh();
      done();
    } catch (e) {
      warn(e);
    } finally {
      wait(false);
    }
  }
  const field = { color: colors.ink, backgroundColor: colors.paper, padding: 12, borderRadius: 14 };
  return (
    <View style={{ gap: 12 }} pointerEvents={busy ? 'none' : 'auto'}>
      <View style={{ alignItems: 'center', backgroundColor: colors.paper, borderRadius: 20 }}>
        <Art
          key={String(animated)}
          s={{ ...options, id: 'draft' }}
          size={180}
          preview={'data:image/png;base64,' + base}
          play
        />
      </View>
      <Text style={{ color: colors.muted }}>Quitar fondo funciona mejor con fondos lisos.</Text>
      <View style={{ flexDirection: 'row' }}>
        {[0, 20, 48].map((n, i) => (
          <Chip
            key={n}
            name={['Original', 'Suave', 'Intenso'][i]}
            on={level === n}
            action={() => {
              if (busy || level === n) return;
              select(n);
              wait(true);
              // Se procesa después de pintar el chip; si no, el toque parecía congelado
              setTimeout(() => {
                try {
                  set(n ? transparent(original, n) : original);
                } catch (e) {
                  select(level);
                  warn(e);
                } finally {
                  wait(false);
                }
              }, 30);
            }}
          />
        ))}
      </View>
      <TextInput
        style={field}
        placeholderTextColor={colors.muted}
        placeholder="Texto opcional"
        maxLength={32}
        value={label}
        onChangeText={caption}
      />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {palette.map((c) => (
          <Pressable
            key={c}
            accessibilityLabel={'Color ' + c}
            onPress={() => paint(c)}
            style={{
              height: 34,
              width: 34,
              borderRadius: 18,
              backgroundColor: c,
              borderWidth: color === c ? 3 : 1,
              borderColor: color === c ? colors.tealDeep : colors.muted,
            }}
          />
        ))}
      </View>
      <TextInput
        style={field}
        placeholderTextColor={colors.muted}
        placeholder="Colección · Nuestros"
        maxLength={24}
        value={pack}
        onChangeText={name}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.ink }}>Animar al aparecer</Text>
        <Switch value={animated} onValueChange={motion} />
      </View>
      <Text style={{ color: colors.muted }}>Se guardará para los dos aunque los mensajes caduquen.</Text>
      {busy ? <ActivityIndicator /> : <Chip name="Guardar y compartir con mi pareja" on action={save} />}
    </View>
  );
}
export function StickerPicker({ shelf, send }: { shelf: Shelf; send: (id: string) => void }) {
  const { colors } = useTheme();
  const [tab, choose] = useState(shelf.history.length ? 'Recientes' : 'Amor');
  const size = Math.min(110, Math.floor((useWindowDimensions().width - 54) / 3));
  const { custom, favorites, history, catalog } = shelf;
  const editing = shelf.source;
  const [limit, expand] = useState(18);
  useEffect(() => expand(18), [tab]);
  const list =
    tab === 'Recientes' || tab === 'Favoritos'
      ? (tab === 'Recientes' ? history : favorites)
          .map((id) => catalog.items.get(id))
          .filter((s): s is Sticker => !!s)
      : tab === shared
        ? custom
        : [...catalog.items.values()].filter((s) => s.pack === tab);
  function hold(s: Sticker) {
    Alert.alert(s.label || s.pack, 'Opciones del sticker', [
      {
        text: favorites.includes(s.id) ? 'Quitar de favoritos' : 'Añadir a favoritos',
        onPress: () => shelf.toggle(s.id),
      },
      ...(s.creator === shelf.uid
        ? [
            {
              text: 'Eliminar para ambos',
              onPress: () =>
                Alert.alert('¿Eliminar sticker?', 'También dejará de verse en mensajes anteriores.', [
                  { text: 'Cancelar' },
                  {
                    text: 'Eliminar',
                    style: 'destructive',
                    onPress: async () => {
                      const { error } = await supabase.from('chat_stickers').delete().eq('id', s.id);
                      if (error) warn(error);
                      else {
                        if (s.path) void forgetSticker(s.path);
                        await shelf.refresh();
                      }
                    },
                  },
                ]),
            },
          ]
        : []),
      { text: 'Cancelar', style: 'cancel' },
    ]);
  }
  return (
    <BottomSheet visible onClose={shelf.close} title={editing ? 'Crear sticker' : 'Stickers'}>
      {editing ? (
        <Editor
          shelf={shelf}
          done={() => {
            shelf.clearSource();
            choose(shared);
          }}
        />
      ) : (
        <View style={{ gap: 12 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {[...new Set([...tabs, ...custom.map((s) => s.pack)])].map((t) => (
              <Chip key={t} name={t} on={tab === t} action={() => choose(t)} />
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Chip
              name="＋ Crear"
              on
              action={() => {
                void shelf.gallery();
              }}
            />
            <Text style={{ color: colors.muted, flex: 1 }}>
              Toca para enviar. Mantén pulsado para ver opciones.
            </Text>
          </View>
          {shelf.offline && (
            <Text style={{ color: colors.muted }} onPress={shelf.refresh}>
              Colección compartida sin conexión. Toca para reintentar.
            </Text>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {list.slice(0, limit).map((s) => (
              <Pressable
                key={s.id}
                accessibilityLabel={s.label || s.pack}
                accessibilityRole="button"
                onLongPress={() => hold(s)}
                onPress={() => send(s.id)}
                style={{ width: '33.33%', alignItems: 'center', marginBottom: 12 }}
              >
                <Art s={s} size={size} />
                {favorites.includes(s.id) && (
                  <Text style={{ position: 'absolute', left: 1, color: colors.coral, fontSize: 18 }}>★</Text>
                )}
              </Pressable>
            ))}
            {list.length > limit && <Chip name="Ver más" action={() => expand(limit + 18)} />}
            {!list.length && (
              <Text style={{ color: colors.muted, paddingVertical: 24 }}>
                Aún no hay stickers en esta colección.
              </Text>
            )}
          </View>
        </View>
      )}
    </BottomSheet>
  );
}
