import {openRoom} from '../services/roomLifetime';
import { StickerContext, StickerPicker, useStickers } from '../components/chat/Stickers';
import { canMakeSticker } from '../services/stickerLogic';
import { Ionicons } from '@expo/vector-icons';
import { type RouteProp, useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  PixelRatio,
  Keyboard,
  KeyboardAvoidingView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AvatarFace } from '../components/Avatar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PartnerSheet, StatusBadge } from '../components/PartnerSheet';
import { StatusSheet } from '../components/StatusSheet';
import { useStatus } from '../context/StatusContext';
import {Chispa} from '../components/chat/Chispa';
import type {Spark} from '../services/chispa';
import {Backdrop} from '../components/chat/Wallpaper';
import {readWallpaper,type Wallpaper} from '../services/chatStyle';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { useKeyboardLift } from '../hooks/useKeyboardLift';
import { useEvent } from '../hooks/useEvent';
import { useLater } from '../hooks/useLater';
import { useMotion } from '../hooks/useMotion';
import { useChatUnread } from '../hooks/useChatUnread';
import { uploads } from '../services/uploads';
import { recallPlace, rememberPlace } from '../services/chatPosition';
import { friendly } from '../utils/errors';
import { ChatTools, themes, StyleContext } from '../components/chat/ChatTools';
import { VoiceComposer, type VoiceAttachment } from '../components/chat/VoiceComposer';
import { useAppLock } from '../context/AppLockContext';
import { currentVoice, followingVoice, setFollowing, stopVoice, suspendVoice } from '../services/voicePlayer';
import { BottomSheet } from '../components/BottomSheet';
import { MessageInfoSheet } from '../components/chat/MessageInfoSheet';
import { DateSeparator, UnreadSeparator } from '../components/chat/ChatParts';
import { ChatSearchSheet } from '../components/chat/ChatSearchSheet';
import { ChatSettingsSheet } from '../components/chat/ChatSettingsSheet';
import { type MessageAction, MessageActions } from '../components/chat/MessageActions';
import { MessageBubble, type QuotedMessage } from '../components/chat/MessageBubble';
import type { ComposerContext } from '../components/chat/MessageInput';
import { Composer, type ComposerHandle } from '../components/chat/Composer';
import { Button, Txt } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { usePresence } from '../context/PresenceContext';
import { headerState, visibleRead, type Activity } from '../services/chatPresence';
import { HEART_COOLDOWN_MS } from '../services/chatHeart';
import { createTyping } from '../services/typingSignal';
import { HeartBurst, HeartButton, HeartNotice, OnlineDot, PartnerActivity, StatusLine } from '../components/chat/PresenceParts';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { useChat } from '../hooks/useChat';
import type { RootStackParamList } from '../navigation/types';
import { joinChatRoom, type ChatRoom } from '../services/chat';
import { setChatOnScreen } from '../services/notifications';
import { setNear } from '../services/mediaFiles';
import { musicAvailable } from '../services/music';
import { MiniPlayer } from '../components/music/MiniPlayer';
import { clearTemp, openCache } from '../services/fileCache';
import { buildRows, mediaNear, canEdit, displayStatus, firstUnread, unseenCount, growWindow, windowStart, type ChatRow } from '../services/chatLogic';
import type { ChatMessage } from '../types/chat';
import { firstName } from '../utils/format';
import { softNotice, success, tapLight, tapMedium } from '../utils/haptics';
import { useCaptureGuard } from '../hooks/useCaptureGuard';

const KEEP_POSITION = { minIndexForVisible: 0 };
const LIST_PADDING = { paddingVertical: 10 };
const NO_ACTIONS: MessageAction[] = [];
/** Historial que se conserva al volver abajo: con miles de filas cargadas todo se vuelve más lento */
const KEEP_ROWS = 150;
const TRIM_FROM = 300;
const TRIM_AFTER_MS = 5_000;
const HEART_SHOW_MS = 6_000;
const TYPING_SHOW_MS = 6_000;
const brokenMessage = () => (
  <Txt variant="caption" tone="muted" className="my-2 text-center">
    No se pudo mostrar este mensaje
  </Txt>
);

async function clearChatNotifications() {
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      shown
        .filter((n) => (n.request.content.data as { kind?: string } | undefined)?.kind === 'chat')
        .map((n) => Notifications.dismissNotificationAsync(n.request.identifier)),
    );
  } catch {
    // no es grave
  }
}

export default function ChatScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  if (!userDoc || !couple) return null;
  return <ChatView key={userDoc.uid+couple.coupleId} navigation={navigation} uid={userDoc.uid} coupleId={couple.coupleId} partner={partner} />;
}

function ChatView({
  navigation,
  uid,
  coupleId,
  partner,
}: {
  navigation: NativeStackNavigationProp<RootStackParamList>;
  uid: string;
  coupleId: string;
  partner: ReturnType<typeof useCouple>['partner'];
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // Bloqueada, la app no cuenta como "en el chat": no marca leídos ni oculta avisos
  const presence=usePresence();
  const focused = useIsFocused() && presence.active;
  const shelf = useStickers(uid,coupleId,focused);
  const motion = useMotion();
  const later = useLater();
  const [selected, setSelected] = useState<ChatMessage | null>(null);
  // Por clientId: el id cambia cuando un mensaje pendiente se confirma
  const [infoFor, setInfoFor] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { partner: partnerStatus } = useStatus();
  const [profileOpen, setProfileOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panelOpen,setPanelOpen]=useState(false);
  const { locked } = useAppLock();
  const canRead=focused&&!menuOpen&&!selected&&!searchOpen&&!settingsOpen&&!profileOpen&&!statusOpen&&!shelf.visible&&!panelOpen;
  const [readThrough,read]=useState(0);
  const visible=useRef(0);
  const viewing=useRef(canRead);
  viewing.current=canRead;
  useState(() => void openCache(uid, coupleId));
  const rowsRef = useRef<ChatRow[]>([]);
  const shownRef = useRef<ChatRow[]>([]);
  // Mensajes a la vista y el de más abajo, para volver al mismo sitio al regresar al chat
  const onScreen = useRef(new Set<string>());
  const place = useRef<{ id: string; createdAt: number } | null>(null);
  useEffect(() => () => {
    // Al salir del chat se borran del teléfono los archivos de mensajes temporales
    setNear([]);
    void clearTemp();
  }, []);
  const visibility=useRef({minimumViewTime:450,viewAreaCoveragePercentThreshold:35}).current;
  const viewed=useCallback(({viewableItems}:{viewableItems:{item:ChatRow;index:number|null}[]})=>{
    const seen=viewableItems.map(v=>v.index??0);
    if(seen.length)setNear(mediaNear(shownRef.current,Math.min(...seen),Math.max(...seen)));
    const first = viewableItems.map((v) => v.item).filter((r) => r.kind === 'message');
    onScreen.current = new Set(first.map((r) => r.message.id));
    if (first[0]) place.current = { id: first[0].message.id, createdAt: first[0].message.createdAt };
    const at=visibleRead(viewableItems.map(v=>v.item),uid);
    visible.current=at;
    if(viewing.current && at)read(prev=>Math.max(prev,at));
  },[uid]);
  useEffect(()=>{
    if(!canRead)return;
    const t=setTimeout(()=>read(prev=>Math.max(prev,visible.current)),450);
    return ()=>clearTimeout(t);
  },[canRead]);
  useCaptureGuard('chat');
  // Pedido desde el estado "Modo Chispa"
  const route = useRoute<RouteProp<RootStackParamList, 'Chat'>>();
  const askedSpark = !!route.params?.chispa;
  const sparkDone = useCallback(() => navigation.setParams({ chispa: undefined }), [navigation]);
  useEffect(() => {
    if (!askedSpark || !focused || presence.chatVisible) return;
    sparkDone();
    Alert.alert('Chispa está desactivada', 'Actívala en ⋮ → Privacidad y avisos → Aquí contigo.');
  }, [askedSpark, focused, presence.chatVisible, sparkDone]);
  const prefKey = 'nosotros.chat.style.' + uid + '.' + coupleId;
  const [pin,setPin]=useState('');
  const [wallpaper,setWallpaper]=useState<Wallpaper>();
  const [aspect,setAspect]=useState(0.65);
  const mic=useRef<(()=>void)|null>(null);
  useEffect(()=>{
    AsyncStorage.multiGet([prefKey+'.pin',prefKey+'.wall']).then(([[,id],[,uri]])=>{
      if(id)setPin(id);
      if(uri)setWallpaper(readWallpaper(uri));
    }).catch(()=>{});
  },[prefKey]);
  const [style, setStyle] = useState({index:0,size:16,name:''});
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(prefKey).then(raw => {
      if (!alive || !raw) return;
      const s = JSON.parse(raw);
      if (themes[s.index] && [14,16,19].includes(s.size) && typeof s.name==='string') setStyle(s);
    }).catch(()=>{});
    return () => { alive = false; };
  }, [prefKey]);
  const partnerName = style.name || firstName(partner?.displayName) || 'Tu pareja';
  // Valor estable: si cambia en cada render, todas las burbujas se repintan con cada letra
  const styleValue = useMemo(() => ({ color: themes[style.index][1], size: style.size, motion }), [style.index, style.size, motion]);

  const chat = useChat({ coupleId, uid, partnerId: partner?.uid ?? null, focused, readThrough });
  // Los callbacks de la lista leen el chat actual sin cambiar de identidad en cada render
  const chatRef = useRef(chat);
  chatRef.current = chat;

  // ─── Barra de escritura ───────────────────────────────────────────────────
  const box = useRef<ComposerHandle>(null);
  const [composer, setComposer] = useState<{ kind: 'reply' | 'edit'; message: ChatMessage } | null>(null);
  useEffect(()=>{
    if(composer?.message.expiresAt && !chat.byId.has(composer.message.id)){
      if(composer.kind==='edit')box.current?.restore();
      setComposer(null);
    }
  },[chat.byId,composer]);
  // ─── Escribiendo / en el chat ─────────────────────────────────────────────
  const [activity,setActivity]=useState<Activity|null>(null);
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    if(!focused||!presence.seen||presence.online)return;
    tick(Date.now());
    const t=setInterval(()=>tick(Date.now()),30000);
    return ()=>clearInterval(t);
  },[focused,presence.seen,presence.online]);
  const [spark,setSpark]=useState<Spark|null>(null);
  const [partnerHere, setPartnerHere] = useState(false);
  const permissions = useRef({ visible: false, heart: false });
  permissions.current = { visible: presence.chatVisible, heart: presence.chatVisible && presence.heart };
  // ─── Corazón ──────────────────────────────────────────────────────────────
  const [heartReady, setHeartReady] = useState(false);
  const [received, setReceived] = useState(0);
  const [burst, setBurst] = useState({ id: 0, mine: false });
  const [playing, setPlaying] = useState(false);
  const canHeart = partnerHere && heartReady && presence.chatVisible && presence.heart;
  const vibrate = useRef(false);
  vibrate.current = presence.vibration;
  useEffect(() => {
    // Con Chispa abierta espera: se muestra al terminar la partida
    if (!received || playing) return;
    setBurst({ id: received, mine: false });
    if (vibrate.current) void softNotice();
    const t = setTimeout(() => setReceived(0), HEART_SHOW_MS);
    return () => clearTimeout(t);
  }, [received, playing]);
  useEffect(() => {
    if (!presence.heart || !presence.chatVisible) setReceived(0);
  }, [presence.heart, presence.chatVisible]);
  const [heartSent, setHeartSent] = useState(0);
  useEffect(() => {
    if (!heartSent) return;
    const t = setTimeout(() => setHeartSent(0), HEART_COOLDOWN_MS);
    return () => clearTimeout(t);
  }, [heartSent]);
  const sendHeart = useCallback(async () => {
    if (await room.current?.heart()) {
      setHeartSent(Date.now());
      setReceived(0);
      setBurst({ id: Date.now(), mine: true });
      if (vibrate.current) void softNotice();
    }
  }, []);
  const room = useRef<ChatRoom | null>(null);
  const typingHide = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!focused) return;
    return openRoom("chat:"+coupleId,()=>{
    const r = joinChatRoom(
      coupleId,
      uid,
      partner?.uid,
      {
        onActivity: (typing) => {
          setActivity(typing);
          if (typingHide.current) clearTimeout(typingHide.current);
          // Si se pierde el "dejó de escribir", se apaga solo
          if (typing) typingHide.current = setTimeout(() => setActivity(null), TYPING_SHOW_MS);
        },
        onHere: setPartnerHere,
        onSpark: setSpark,
        onHeartReady: setHeartReady,
        onHeart: () => setReceived(Date.now()),
      },
      permissions.current,
    );
    room.current = r;
    return () => {
      const ending=r.leave();
      room.current = null;
      setActivity(null);
      setPartnerHere(false);setSpark(null);setHeartReady(false);setReceived(0);
      if (typingHide.current) clearTimeout(typingHide.current);
      return ending;
    };
    });
  }, [focused, coupleId, uid,partner?.uid]);
  useEffect(() => {
    room.current?.allow(permissions.current);
  }, [presence.chatVisible, presence.heart, focused]);

  const [typing] = useState(() => createTyping((a) => room.current?.signal(a)));
  const stopTyping = typing.stop;
  const signal=useCallback((value:Activity|null)=>{
    if(!focused||!presence.chatVisible||!presence.activity)return;
    stopTyping();
    room.current?.signal(value);
  },[focused,presence.chatVisible,presence.activity,stopTyping]);
  useEffect(()=>{if(!focused||!presence.activity||!presence.chatVisible)stopTyping()},[focused,presence.activity,presence.chatVisible,stopTyping]);
  const onTyping = useEvent((hasText: boolean) => {
    if (focused && presence.chatVisible && presence.activity) typing.change(hasText, composer?.kind === 'reply');
  });
  useEffect(() => () => stopTyping(), [stopTyping]);

  useEffect(() => {
    setChatOnScreen(focused);
    return () => setChatOnScreen(false);
  }, [focused]);

  // Notificaciones del chat ya vistas. Las mías no avisan: enviar no necesita preguntarle al sistema
  const newestReceived = useMemo(() => chat.messages.find((m) => m.senderId !== uid)?.id, [chat.messages, uid]);
  useEffect(() => {
    if (focused) void clearChatNotifications();
  }, [focused, newestReceived]);

  // ─── Filas ────────────────────────────────────────────────────────────────
  // El separador "mensajes nuevos" se fija al abrir y no salta mientras lees
  const [unreadMark, setUnreadMark] = useState<{ id: string | null; count: number } | null>(null);
  useEffect(() => {
    if (unreadMark || chat.loadingInitial || chat.openedReadAt === null) return;
    setUnreadMark(firstUnread(chat.messages, uid, chat.openedReadAt));
  }, [unreadMark, chat.loadingInitial, chat.openedReadAt, chat.messages, uid]);

  const rows = useMemo(
    () => buildRows(chat.messages, { firstUnreadId: unreadMark?.id, unreadCount: unreadMark?.count, previous: rowsRef.current }),
    [chat.messages, unreadMark],
  );
  // Tras un salto lejano la lista empieza en ese mensaje y lo más nuevo se añade al bajar: Android no
  // puede desplazarse más allá de las filas que ya dibujó. at = null es lo normal, desde el último.
  const [win, setWin] = useState<{ at: number | null; key: number }>({ at: null, key: 0 });
  const winRef = useRef(win);
  winRef.current = win;
  const windowed = win.at !== null;
  const shown = useMemo(() => (win.at === null ? rows : rows.slice(windowStart(rows, win.at))), [rows, win.at]);
  shownRef.current = shown;
  // Al abrir o llegar algo nuevo abajo, antes del primer aviso de filas visibles
  const lowest = useRef(0);
  useEffect(() => {
    if (lowest.current < 60) setNear(mediaNear(shown, 0, 6));
  }, [shown]);

  // ─── Scroll ───────────────────────────────────────────────────────────────
  const list = useRef<FlatList<ChatRow>>(null);
  const [scrolledAway, setScrolledAway] = useState(false);
  const awayFromBottom = scrolledAway || windowed;
  const [reading, setReading] = useState(false);
  const awayRef = useRef(false);
  awayRef.current = awayFromBottom;
  // Exacto: los de mi pareja que están debajo de lo último que vi, lleguen de uno en uno o juntos
  const unseen = useMemo(
    () =>
      awayFromBottom && chat.openedReadAt !== null
        ? unseenCount(chat.messages, uid, Math.max(readThrough, chat.openedReadAt))
        : 0,
    [awayFromBottom, chat.messages, chat.openedReadAt, readThrough, uid],
  );
  // Después de ir a un mensaje citado, el botón regresa primero a la respuesta
  const [returnTo, setReturnTo] = useState<string | null>(null);

  const settledAt = useRef(0);
  const growing = useRef(false);
  const growRef = useRef<() => void>(() => undefined);
  const grow = useCallback(() => {
    if (winRef.current.at === null || growing.current) return;
    // Si ya llegó al borde no habrá otro aviso de desplazamiento: se vuelve a mirar al terminar la espera
    growing.current = true;
    const wait = settledAt.current - Date.now();
    later(Math.max(0, wait), () => {
      if (winRef.current.at !== null && lowest.current < 1200)
        setWin((w) => (w.at === null ? w : { ...w, at: growWindow(rowsRef.current, w.at) }));
      later(250, () => {
        growing.current = false;
        if (lowest.current < 1200) growRef.current();
      });
    });
  }, [later]);
  growRef.current = grow;
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    lowest.current = y;
    if (y < 1200) grow();
    // Leyendo más arriba: lo que llegue abajo no debe mover lo que se está leyendo
    setReading((prev) => (prev === y > 60 ? prev : y > 60));
    const away = y > 350;
    setScrolledAway((prev) => (prev === away ? prev : away));
    if (!away && winRef.current.at === null) setReturnTo(null);
  }, [grow]);

  // De vuelta abajo y sin nada a medias, el historial que se cargó al subir ya no hace falta
  const { trim } = chat;
  const heavy = chat.messages.length > TRIM_FROM;
  const idle = canRead && !awayFromBottom && !reading && !composer;
  useEffect(() => {
    if (!heavy || !idle) return;
    const t = setTimeout(() => {
      // Un audio viejo que suena se detendría al salir de la lista
      if (!currentVoice() && lowest.current < 60) trim(KEEP_ROWS);
    }, TRIM_AFTER_MS);
    return () => clearTimeout(t);
  }, [heavy, idle, trim]);

  const scrollToBottom = useEvent(() => {
    target.current = null;
    setReturnTo(null);
    if (winRef.current.at === null) return list.current?.scrollToOffset({ offset: 0, animated: motion });
    lowest.current = 0;
    setScrolledAway(false);
    setReading(false);
    setWin((w) => ({ at: null, key: w.key + 1 }));
  });
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(''), 2200);
    return () => clearTimeout(t);
  }, [note]);
  /** Al responder algo antiguo se conserva la posición; en lo demás se baja a ver lo enviado */
  const afterSend = (replying: boolean) => {
    void tapLight();
    if (replying && awayRef.current) setNote('Respuesta enviada');
    else scrollToBottom();
  };

  // La lista no conoce el alto de lo que no ha montado: se acerca y vuelve a apuntar hasta llegar
  const target = useRef<{ id: string; at: number; tries: number } | null>(null);
  const aim = useCallback((animated: boolean) => {
    const t = target.current;
    const index = t ? shownRef.current.findIndex((r) => r.kind === 'message' && r.message.id === t.id) : -1;
    if (t && index >= 0) list.current?.scrollToIndex({ index, animated, viewPosition: t.at });
  }, []);
  const onMissedIndex = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      const t = target.current;
      if (!t || (t.tries += 1) > 15) return;
      list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
      later(90, () => aim(false));
    },
    [aim, later],
  );

  /** Lleva a un mensaje ya cargado. at: 0 = abajo de la pantalla, 1 = arriba */
  const goTo = useCallback(
    (id: string, at: number, animated: boolean) => {
      const all = rowsRef.current;
      const find = (list: ChatRow[], wanted?: string) => list.findIndex((r) => r.kind === 'message' && r.message.id === wanted);
      const index = find(all, id);
      if (index < 0) return;
      target.current = { id, at, tries: 0 };
      const here = Math.max(0, find(all, place.current?.id));
      if (find(shownRef.current, id) >= 0 && Math.abs(index - here) <= 25) {
        aim(animated);
      } else {
        // Se dejan debajo las filas que llenan la pantalla
        let start = Math.max(0, index - 12);
        while (start > 0 && all[start].kind !== 'message') start -= 1;
        const first = all[start];
        lowest.current = 0;
        settledAt.current = Date.now() + 700;
        setWin((w) => ({ at: start > 0 && first.kind === 'message' ? first.message.createdAt : null, key: w.key + 1 }));
        // Dos veces: en la primera quizá aún no están dibujadas las filas de arriba y se queda corto
        for (const wait of [60, 280]) later(wait, () => target.current?.id === id && aim(false));
        later(720, grow);
      }
      // Si algo interrumpió el desplazamiento, se corrige (salvo que ya lo mueva la persona)
      later(1100, () => {
        if (target.current?.id === id && !onScreen.current.has(id)) aim(false);
      });
    },
    [aim, grow, later],
  );

  const [highlight, setHighlight] = useState<string | null>(null);
  rowsRef.current = rows;
  const [seeking, setSeeking] = useState(false);
  /** quiet: volver a donde estaba, sin resaltar ni avisar si ya no existe */
  const jumpTo = useCallback(
    async (id: string, quiet = false) => {
      const slow = setTimeout(() => setSeeking(true), 300);
      const result = await chatRef.current.ensureLoaded(id);
      clearTimeout(slow);
      setSeeking(false);
      if (result !== 'ready') {
        if (quiet || result === 'left') return;
        if (result === 'offline') Alert.alert('Sin conexión', 'Ese mensaje no está guardado en el teléfono. Revisa tu conexión.');
        else Alert.alert('No disponible', 'Ese mensaje ya no está en la conversación.');
        return;
      }
      setHighlight(null);
      // Espera a que la lista tenga las filas nuevas
      later(120, () => {
        goTo(id, quiet ? 0 : 0.5, motion);
        if (quiet) return;
        setHighlight(id);
        later(2200, () => setHighlight((h) => (h === id ? null : h)));
      });
    },
    [goTo, later, motion],
  );

  // Al regresar al chat se abre donde estaba, salvo que haya mensajes nuevos
  const chatKey = uid + coupleId;
  const unread = useChatUnread();
  const [back] = useState(() => (unread ? null : recallPlace(chatKey)));
  const restored = useRef(!back);
  useEffect(() => {
    if (restored.current || chat.loadingInitial) return;
    restored.current = true;
    if (back) void jumpTo(back.id, true);
  }, [back, chat.loadingInitial, jumpTo]);
  useEffect(() => () => rememberPlace(chatKey, awayRef.current ? place.current : null), [chatKey]);

  // Pedido desde la galería
  const find = route.params?.find;
  useEffect(() => {
    if (!find || !focused) return;
    navigation.setParams({ find: undefined });
    void jumpTo(find);
  }, [find, focused, jumpTo, navigation]);

  // Abrir en el primer mensaje sin leer (si no está a la vista)
  const openedAtUnread = useRef(false);
  useEffect(() => {
    if (openedAtUnread.current || !unreadMark) return;
    openedAtUnread.current = true;
    if (!unreadMark.id || unreadMark.count < 8) return;
    const index = rows.findIndex((r) => r.kind === 'unread');
    const id = unreadMark.id;
    if (index > 0)
      later(250, () => goTo(id, 0.85, false));
  }, [unreadMark, rows, goTo, later]);

  // ─── Acciones ─────────────────────────────────────────────────────────────
  const [searchFavorites, setSearchFavorites] = useState(false);
  const notHidden = useCallback((m: ChatMessage) => !chat.hidden.has(m.id), [chat.hidden]);

  const fail = (title: string) => (e: unknown) => Alert.alert(title, friendly(e));

  const startReply = useCallback((m: ChatMessage) => {
    setComposer({ kind: 'reply', message: m });
    later(50, () => box.current?.focus());
  }, [later]);
  const startEdit = (m: ChatMessage, body: string) => {
    setComposer({ kind: 'edit', message: m });
    box.current?.edit(body);
    later(50, () => box.current?.focus());
  };

  const onSend = useEvent((text: string) => {
    if (composer?.kind === 'edit') {
      const edited = composer.message;
      const body = text;
      setComposer(null);
      box.current?.restore();
      chat.edit(edited.id, body).then(() => success()).catch((e) =>
        // Lo escrito no se pierde: se puede seguir editando
        Alert.alert('No se pudo editar', friendly(e), [
          { text: 'Descartar', style: 'cancel' },
          { text: 'Volver a intentarlo', onPress: () => startEdit(edited, body) },
        ]),
      );
      return;
    }
    const err = chat.send(text, composer?.kind === 'reply' ? composer.message.id : null);
    if (err) {
      Alert.alert('Mensaje', err);
      return;
    }
    box.current?.clear();
    setComposer(null);
    stopTyping();
    afterSend(composer?.kind === 'reply');
  });
  const cancelContext = useEvent(() => {
    if (composer?.kind === 'edit') box.current?.restore();
    setComposer(null);
  });

  useEffect(()=>{if(selected?.expiresAt&&!chat.byId.has(selected.id))setSelected(null);},[selected,chat.byId]);
  const infoMessage = useMemo(
    () => (infoFor && chat.messages.find((m) => m.clientId === infoFor && m.senderId === uid && !m.deletedAt)) || null,
    [infoFor, chat.messages, uid],
  );
  useEffect(() => {
    // Se eliminó o caducó con la hoja abierta
    if (infoFor && !infoMessage) setInfoFor(null);
  }, [infoFor, infoMessage]);
  const actionsFor = (m: ChatMessage): MessageAction[] => {
    const close = () => setSelected(null);
    const mine = m.senderId === uid;
    const out: MessageAction[] = [];
    const info: MessageAction = {
      key: 'info',
      label: 'Información',
      icon: 'information-circle-outline',
      run: () => {
        close();
        later(300, () => setInfoFor(m.clientId));
      },
    };
    if (mine && m.status !== 'sent') out.push(info);
    if (m.upload && m.status !== 'sent' && m.status !== 'sending') {
      if (m.status === 'failed' || ['failed', 'retrying'].includes(uploads.state(m.clientId)?.stage ?? '')) out.push({ key: 'retry', label: 'Reintentar ahora', icon: 'refresh', run: () => { close(); chat.retry(m.clientId); } });
      out.push({ key: 'discard', label: m.status === 'failed' ? 'Descartar' : 'Cancelar envío', icon: 'trash-outline', danger: true, run: () => { close(); chat.discard(m.clientId); } });
      return out;
    }
    if (m.status === 'failed' || m.status === 'pending') {
      out.push({ key: 'retry', label: 'Reintentar ahora', icon: 'refresh', run: () => { close(); chat.retry(m.clientId); } });
      out.push({ key: 'discard', label: 'Descartar', icon: 'trash-outline', danger: true, run: () => { close(); chat.discard(m.clientId); } });
      return out;
    }
    if (m.status !== 'sent') return out;
    if (!m.deletedAt) {
      out.push({ key: 'reply', label: 'Responder', icon: 'arrow-undo-outline', run: () => { close(); startReply(m); } });
      if (mine) out.push(info);
      if(canMakeSticker(m)) out.push({key:'createSticker',label:'Crear sticker',icon:'cut-outline',run:()=>{
        close(); later(300,()=>shelf.open(m.media!.path));
      }});
      if(m.sticker) out.push({key:'starSticker',label:shelf.favorites.includes(m.sticker)?'Quitar de stickers favoritos':'Añadir a stickers favoritos',icon:'happy-outline',run:()=>{
        close(); shelf.toggle(m.sticker!);
      }});
      else out.push({
        key: 'copy',
        label: 'Copiar texto',
        icon: 'copy-outline',
        run: () => {
          close();
          void Clipboard.setStringAsync(m.body ?? '').then(() => tapLight());
        },
      });
      if(!m.expiresAt)out.push({key:'pin',label:pin===m.id?'Desfijar':'Fijar en este teléfono',icon:'pin-outline',run:()=>{
        close();const next=pin===m.id?'':m.id;setPin(next);
        AsyncStorage.setItem(prefKey+'.pin',next).catch(()=>Alert.alert('No se pudo guardar.'));
      }});
      const fav = chat.favorites.has(m.id);
      if (!m.media?.once) out.push({
        key: 'fav',
        label: fav ? 'Quitar de favoritos' : 'Favorito',
        icon: fav ? 'star' : 'star-outline',
        run: () => {
          close();
          void tapLight();
          chat.toggleFavorite(m.id).catch(fail('No se pudo guardar'));
        },
      });
      if (canEdit(m, uid)) {
        out.push({
          key: 'edit',
          label: 'Editar',
          icon: 'create-outline',
          run: () => {
            close();
            startEdit(m, m.body ?? '');
          },
        });
      }
    }
    out.push({
      key: 'hide',
      label: 'Eliminar para mí',
      icon: 'eye-off-outline',
      danger: true,
      run: () => {
        close();
        chat.removeForMe(m.id).catch(fail('No se pudo eliminar'));
      },
    });
    if (mine && !m.deletedAt) {
      out.push({
        key: 'delete',
        label: 'Eliminar para ambos',
        icon: 'trash-outline',
        danger: true,
        run: () => {
          close();
          Alert.alert('¿Eliminar para ambos?', `${partnerName} verá "Este mensaje fue eliminado".`, [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Eliminar', style: 'destructive', onPress: () => {
              void tapMedium();
              chat.removeForBoth(m.id).catch(fail('No se pudo eliminar'));
            } },
          ]);
        },
      });
    }
    return out;
  };

  const onLongPress = useCallback((m: ChatMessage) => {
    void tapLight();
    Keyboard.dismiss();
    setSelected(m);
  }, []);
  const onPressFailed = useCallback(
    (m: ChatMessage) =>
      Alert.alert('No se pudo enviar', m.error ?? 'Revisa tu conexión.', [
        { text: 'Descartar', style: 'destructive', onPress: () => chatRef.current.discard(m.clientId) },
        { text: 'Reintentar', onPress: () => chatRef.current.retry(m.clientId) },
      ]),
    [],
  );
  const onPressQuote = useCallback((m: ChatMessage) => {
    if (!m.replyToId) return;
    setReturnTo(m.id);
    void jumpTo(m.replyToId);
  }, [jumpTo]);
  const onRetry = useCallback((m: ChatMessage) => {
    void tapLight();
    chatRef.current.retry(m.clientId);
  }, []);
  const onCancelUpload = useCallback((m: ChatMessage) => {
    void tapLight();
    chatRef.current.discard(m.clientId);
  }, []);

  const { byId, partnerState, reactions, favorites } = chat;
  const quoteFor = useCallback(
    (m: ChatMessage): QuotedMessage | null => {
      if (!m.replyToId) return null;
      const q = byId.get(m.replyToId);
      if (!q) return { mine: false, senderName: '', body: null, deleted: false, missing: true };
      return { mine: q.senderId === uid, senderName: partnerName, body: q.body, deleted: !!q.deletedAt, missing: false };
    },
    [byId, uid, partnerName],
  );

  const composerContext = useMemo<ComposerContext | null>(() => {
    if (!composer) return null;
    const body = composer.message.body ?? '';
    if (composer.kind === 'edit') return { kind: 'edit', title: 'Editando mensaje', body };
    return { kind: 'reply', title: `Respondiendo a ${composer.message.senderId === uid ? 'ti' : partnerName}`, body };
  }, [composer, uid, partnerName]);

  const renderItem = useCallback(({ item }: { item: ChatRow }) => {
    if (item.kind === 'day') return <DateSeparator label={item.label} />;
    if (item.kind === 'unread') return <UnreadSeparator count={item.count} />;
    const m = item.message;
    const mine = m.senderId === uid;
    return (
      <ErrorBoundary area="un mensaje" fallback={brokenMessage}>
      <MessageBubble
        message={m}
        mine={mine}
        status={mine ? displayStatus(m, partnerState) : null}
        groupStart={item.groupStart}
        groupEnd={item.groupEnd}
        reactions={reactions[m.id]}
        quoted={quoteFor(m)}
        favorite={favorites.has(m.id)}
        highlighted={highlight === m.id}
        onLongPress={onLongPress}
        onReply={startReply}
        onPressQuote={onPressQuote}
        onPressFailed={onPressFailed}
        onPressReactions={onLongPress}
        onRetry={onRetry}
        onCancelUpload={onCancelUpload}
      />
      </ErrorBoundary>
    );
  }, [uid, partnerState, reactions, favorites, quoteFor, highlight, onLongPress, startReply, onPressQuote, onPressFailed, onRetry, onCancelUpload]);
  const keyExtractor = useCallback((r: ChatRow) => r.key, []);
  const loadOlder = useCallback(() => void chatRef.current.loadOlder(), []);

  // ─── Encabezado ───────────────────────────────────────────────────────────
  const offline=chat.connection==='offline';
  const status = useMemo(
    () =>
      headerState({
        connection: chat.connection,
        pending: chat.pendingCount,
        activity,
        here: partnerHere,
        online: presence.online,
        seen: presence.seen,
        now,
      }),
    [chat.connection, chat.pendingCount, activity, partnerHere, presence.online, presence.seen, now],
  );

  const { open: keyboardOpen, style: keyboardStyle } = useKeyboardLift(insets.bottom, motion);
  // Al responder algo antiguo, el teclado no debe dejar fuera de la vista el mensaje que se responde
  const replying = composer?.kind === 'reply' ? composer.message.id : null;
  useEffect(() => {
    if (!keyboardOpen || !replying || !awayRef.current) return;
    const t = setTimeout(() => {
      if (onScreen.current.has(replying)) return;
      target.current = { id: replying, at: 0, tries: 0 };
      aim(motion);
    }, 800);
    return () => clearTimeout(t);
  }, [keyboardOpen, replying, aim, motion]);

  useEffect(() => {
    const kind = chat.uploading;
    if (!kind) return;
    signal(kind);
    const t = setInterval(() => signal(kind), 3000);
    return () => {
      clearInterval(t);
      signal(null);
    };
  }, [chat.uploading, signal]);

  const sendAttachment = useEvent((body: string, attachment?: VoiceAttachment) => {
    const error = chat.send(body, composer?.kind === 'reply' ? composer.message.id : null, attachment);
    if (error) throw Error(error);
    const wasReply = composer?.kind === 'reply';
    if (wasReply) setComposer(null);
    afterSend(wasReply);
  });

  // ─── Notas de voz ─────────────────────────────────────────────────────────
  const messagesRef = useRef(chat.messages);
  messagesRef.current = chat.messages;
  useEffect(() => {
    // Solo con el chat a la vista: la galería tiene su propia reproducción
    if (!focused) return;
    setFollowing((id) => followingVoice(messagesRef.current, id, uid));
    return () => setFollowing(null);
  }, [uid, focused]);
  useEffect(() => () => stopVoice(), []);
  useEffect(() => {
    if (!focused || locked) suspendVoice();
  }, [focused, locked]);
  useEffect(() => {
    // Se eliminó, se ocultó o caducó mientras sonaba
    const now = currentVoice();
    if (focused && now && !now.local && !chat.messages.some((m) => m.clientId === now.id && !m.deletedAt)) stopVoice(now.id);
  }, [chat.messages, focused]);

  // ─── Piezas que no dependen de lo que cambia a cada momento ────────────────
  // Se guardan ya creadas: React no las repinta mientras no cambie algo de lo que muestran
  const dropTarget = useCallback(() => { target.current = null; }, []);
  const conversation = useMemo(
    () => (
      <FlatList<ChatRow>
        key={win.key}
        viewabilityConfig={visibility}
        onViewableItemsChanged={viewed}
        ref={list}
        data={shown}
        inverted
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        onScroll={onScroll}
        scrollEventThrottle={64}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onEndReached={loadOlder}
        onEndReachedThreshold={0.4}
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        maintainVisibleContentPosition={reading || windowed ? KEEP_POSITION : undefined}
        removeClippedSubviews={Platform.OS === 'android'}
        onScrollToIndexFailed={onMissedIndex}
        onScrollBeginDrag={dropTarget}
        contentContainerStyle={LIST_PADDING}
        ListHeaderComponent={
          <PartnerActivity
            activity={offline || windowed ? null : activity}
            name={partnerName}
            avatarId={partner?.avatarId}
            mood={partner?.currentMood}
          />
        }
        ListFooterComponent={
          chat.loadingOlder ? (
            <ActivityIndicator color={colors.teal} style={{ marginVertical: 12 }} />
          ) : !chat.hasMore ? (
            <Txt variant="caption" tone="muted" className="my-4 text-center">
              🔒 Inicio de su conversación
            </Txt>
          ) : null
        }
      />
    ),
    [
      win.key, windowed, reading, shown, visibility, viewed, renderItem, keyExtractor, onScroll, loadOlder, onMissedIndex, dropTarget,
      offline, activity, partnerName, partner?.avatarId, partner?.currentMood, chat.loadingOlder, chat.hasMore, colors,
    ],
  );
  const openStickers = useEvent(() => shelf.open());
  const talk = useEvent(() => mic.current?.());
  // Al responder no se programa: el texto es de la respuesta
  const plainText = useEvent(() => (composer ? '' : box.current?.text() ?? ''));
  const voice = useCallback(
    (hidden: boolean) => (
      <VoiceComposer hidden={hidden} active={focused && !locked} couple={coupleId} uid={uid} control={mic} signal={signal} onSend={sendAttachment} />
    ),
    [focused, locked, coupleId, uid, signal, sendAttachment],
  );
  const background = useCallback((uri?: Wallpaper) => {
    setWallpaper(uri);
    (uri ? AsyncStorage.setItem(prefKey + '.wall', JSON.stringify(uri)) : AsyncStorage.removeItem(prefKey + '.wall')).catch(() =>
      Alert.alert('No se pudo guardar el fondo.'),
    );
  }, [prefKey]);
  const customize = useCallback((index: number, size: number, name: string) => {
    const next = { index, size, name: name.trim() };
    setStyle(next);
    AsyncStorage.setItem(prefKey, JSON.stringify(next)).catch(() => Alert.alert('No se pudo guardar el estilo.'));
  }, [prefKey]);
  const scheduled = useCallback(() => {
    box.current?.clear();
    stopTyping();
  }, [stopTyping]);
  const sendFiles = useEvent((files: Parameters<typeof chat.sendFiles>[0]) => {
    const wasReply = composer?.kind === 'reply';
    chat.sendFiles(files, wasReply ? composer.message.id : null);
    if (wasReply) setComposer(null);
    afterSend(wasReply);
  });
  const tools = useMemo(
    () => (
      <ChatTools
        onPanel={setPanelOpen}
        uid={uid}
        couple={coupleId}
        getText={plainText}
        {...style}
        onVoice={talk}
        aspect={aspect}
        wallpaper={wallpaper}
        background={background}
        customize={customize}
        scheduled={scheduled}
        send={sendAttachment}
        sendFiles={sendFiles}
      />
    ),
    [uid, coupleId, plainText, style, talk, aspect, wallpaper, background, customize, scheduled, sendAttachment, sendFiles],
  );
  const react = useEvent((emoji: string) => {
    const m = selected;
    setSelected(null);
    void tapLight();
    if (m) chat.react(m.id, emoji).catch(fail('No se pudo reaccionar'));
  });
  const closeActions = useCallback(() => setSelected(null), []);
  const actions = selected ? actionsFor(selected) : NO_ACTIONS;
  const myReaction = selected ? chat.reactions[selected.id]?.[uid] ?? null : null;
  const actionSheet = useMemo(
    () => <MessageActions message={selected} myReaction={myReaction} actions={actions} onReact={react} onClose={closeActions} />,
    [selected, myReaction, actions, react, closeActions],
  );
  const sheets = useMemo(
    () => (
      <>
        <MessageInfoSheet message={infoMessage} partnerState={chat.partnerState} onClose={() => setInfoFor(null)} />

        <BottomSheet visible={menuOpen} onClose={() => setMenuOpen(false)}>
          {[
            { label: 'Buscar en el chat', icon: 'search' as const, run: () => { setSearchFavorites(false); setSearchOpen(true); } },
            { label: 'Fotos, videos, audios y enlaces', icon: 'images-outline' as const, run: () => navigation.navigate('Gallery') },
            { label: 'Mensajes favoritos', icon: 'star-outline' as const, run: () => { setSearchFavorites(true); setSearchOpen(true); } },
            ...(musicAvailable() ? [{ label: 'Nuestra música', icon: 'musical-notes-outline' as const, run: () => navigation.navigate('Music') }] : []),
            { label: 'Mi estado', icon: 'happy-outline' as const, run: () => setStatusOpen(true) },
            { label: 'Privacidad y avisos', icon: 'notifications-outline' as const, run: () => setSettingsOpen(true) },
          ].map((o) => (
            <Pressable
              key={o.label}
              onPress={() => {
                setMenuOpen(false);
                later(250, o.run);
              }}
              className="flex-row items-center rounded-lg px-2 py-3.5 active:bg-paper dark:active:bg-paper-dark"
            >
              <Ionicons name={o.icon} size={20} color={colors.ink} />
              <Text style={{ marginLeft: 14, fontSize: 16, color: colors.ink }}>{o.label}</Text>
            </Pressable>
          ))}
          <Txt variant="caption" tone="muted" className="mt-2 px-2">
            🔒 Los mensajes viajan cifrados (HTTPS) y solo ustedes dos pueden leerlos. No es cifrado de extremo a extremo.
          </Txt>
        </BottomSheet>

        <ChatSearchSheet
          visible={searchOpen}
          coupleId={coupleId}
          uid={uid}
          partnerName={partnerName}
          favorites={chat.favorites}
          hiddenFilter={notHidden}
          initialFavorites={searchFavorites}
          onClose={() => setSearchOpen(false)}
          onSelect={(m) => {
            setSearchOpen(false);
            later(300, () => void jumpTo(m.id));
          }}
        />
        <PartnerSheet visible={profileOpen} name={partnerName} onClose={() => setProfileOpen(false)} />
        <StatusSheet visible={statusOpen} onClose={() => setStatusOpen(false)} />
        <ChatSettingsSheet visible={settingsOpen} uid={uid} onClose={() => setSettingsOpen(false)} />
      </>
    ),
    [
      infoMessage, chat.partnerState, chat.favorites, menuOpen, searchOpen, searchFavorites, profileOpen, statusOpen, settingsOpen,
      colors, coupleId, uid, partnerName, notHidden, jumpTo, later, navigation,
    ],
  );

  const empty = !chat.loadingInitial && !chat.error && chat.messages.length === 0;

  return (
    <StickerContext.Provider value={shelf.catalog}>
    <StyleContext.Provider value={styleValue}>
    <View className="flex-1 bg-paper dark:bg-paper-dark" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center border-b border-line bg-card px-2 py-2 dark:border-line-dark dark:bg-card-dark">
        <Pressable onPress={() => navigation.goBack()} hitSlop={8} accessibilityLabel="Volver" className="h-10 w-10 items-center justify-center rounded-full active:opacity-60">
          <Ionicons name="chevron-back" size={26} color={colors.ink} />
        </Pressable>
        <Pressable
          onPress={() => { Keyboard.dismiss(); setProfileOpen(true); }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={partnerStatus ? `Estado de ${partnerName}: ${partnerStatus.text}. Ver completo` : `Perfil de ${partnerName}`}
          className="mr-3 h-10 w-10 active:opacity-70"
        >
          <View className="h-10 w-10 overflow-hidden rounded-full bg-teal-soft dark:bg-teal-soft-dark">
            <AvatarFace avatarId={partner?.avatarId} mood={partner?.currentMood} size={40} />
          </View>
          <OnlineDot on={status.dot} />
          {partnerStatus ? <StatusBadge emoji={partnerStatus.emoji} /> : null}
        </Pressable>
        <View className="flex-1">
          <View className="flex-row items-center" style={{ height: 24 * Math.max(1, PixelRatio.getFontScale()) }}>
            <Txt style={{ flexShrink: 1 }} className="text-[17px] font-semibold" numberOfLines={1}>
              {partnerName}
            </Txt>
            {canHeart && !offline ? <HeartButton name={partnerName} resting={!!heartSent} send={() => void sendHeart()} /> : null}
          </View>
          <StatusLine state={status} />
        </View>
        {focused&&presence.chatVisible&&<Chispa room={room} peer={spark} here={partnerHere} onOpen={setPlaying} asked={askedSpark} onAsked={sparkDone}/>}
        <Pressable onPress={() => { setSearchFavorites(false); setSearchOpen(true); }} hitSlop={6} accessibilityLabel="Buscar en el chat" className="h-10 w-10 items-center justify-center rounded-full active:opacity-60">
          <Ionicons name="search" size={21} color={colors.ink} />
        </Pressable>
        <Pressable onPress={() => setMenuOpen(true)} hitSlop={6} accessibilityLabel="Más opciones" className="h-10 w-10 items-center justify-center rounded-full active:opacity-60">
          <Ionicons name="ellipsis-vertical" size={20} color={colors.ink} />
        </Pressable>
      </View>
      <MiniPlayer edge="top" />

      <KeyboardAvoidingView
        style={{ flex: 1, overflow: 'hidden' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        <Animated.View style={[{ flex: 1 }, keyboardStyle]}>
        <View style={{ flex: 1, backgroundColor: themes[style.index][1] + '13' }} onLayout={({nativeEvent:{layout}})=>{if(!keyboardOpen&&layout.height>0&&layout.width>0)setAspect(layout.width/layout.height);}}>
          {wallpaper&&<Backdrop value={wallpaper}/>}
          {!!pin&&!chat.hidden.has(pin)&&!chat.byId.get(pin)?.deletedAt&&<Pressable className="px-4 py-2 bg-card dark:bg-card-dark" onPress={()=>void jumpTo(pin)} onLongPress={()=>{setPin('');void AsyncStorage.removeItem(prefKey+'.pin');}}>
            <Txt numberOfLines={1}>📌 {chat.byId.get(pin)?.body||'Ir al mensaje fijado'}</Txt>
          </Pressable>}
          {chat.loadingInitial ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color={colors.teal} />
            </View>
          ) : chat.error ? (
            <View className="flex-1 items-center justify-center px-8">
              <Txt className="mb-1 text-3xl">📡</Txt>
              <Txt className="mb-4 text-center" tone="muted">
                {chat.error}
              </Txt>
              <Button title="Reintentar" icon="refresh" variant="secondary" onPress={() => void chat.reload()} />
            </View>
          ) : empty ? (
            <Pressable className="flex-1 items-center justify-center px-10" onPress={() => box.current?.focus()}>
              <Txt className="mb-2 text-5xl">💌</Txt>
              <Txt variant="title" className="mb-1 text-center">
                Su rincón privado
              </Txt>
              <Txt tone="muted" className="text-center">
                Solo {partnerName} y tú pueden leer esta conversación. Escríbele algo bonito.
              </Txt>
            </Pressable>
          ) : (
            conversation
          )}

          {burst.id ? <HeartBurst key={burst.id} mine={burst.mine} /> : null}
          {received && !playing ? (
            <HeartNotice name={partnerName} canReturn={canHeart && !offline && !heartSent} giveBack={() => void sendHeart()} />
          ) : null}
          {seeking || note ? (
            <Animated.View
              key={seeking ? 'seeking' : 'note'}
              entering={motion ? FadeIn.duration(160) : undefined}
              exiting={motion ? FadeOut.duration(160) : undefined}
              pointerEvents="none"
              style={{ position: 'absolute', alignSelf: 'center', bottom: 16 }}
            >
              <View className="flex-row items-center rounded-full border border-line bg-card px-4 py-2 dark:border-line-dark dark:bg-card-dark" accessibilityLiveRegion="polite">
                {seeking ? <ActivityIndicator size="small" color={colors.teal} /> : <Ionicons name="checkmark-circle" size={16} color={colors.teal} />}
                <Txt variant="caption" className="ml-2">{seeking ? 'Buscando el mensaje…' : note}</Txt>
              </View>
            </Animated.View>
          ) : null}
          {awayFromBottom ? (
            <Animated.View entering={motion ? FadeIn.duration(180) : undefined} exiting={motion ? FadeOut.duration(160) : undefined} style={{ position: 'absolute', right: 14, bottom: 12 }}>
              <Pressable
                onPress={() => {
                  if (!returnTo) return scrollToBottom();
                  const id = returnTo;
                  setReturnTo(null);
                  void jumpTo(id);
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  returnTo
                    ? 'Volver a la respuesta'
                    : unseen
                      ? `Ir al último mensaje. ${unseen} ${unseen === 1 ? 'nuevo' : 'nuevos'}`
                      : 'Ir al último mensaje'
                }
                className="h-11 w-11 items-center justify-center rounded-full border border-line bg-card dark:border-line-dark dark:bg-card-dark"
                style={{ elevation: 3, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}
              >
                <Ionicons name={returnTo ? 'return-down-forward' : 'chevron-down'} size={22} color={colors.ink} />
                {unseen ? (
                  <View className="absolute -top-1.5 -right-1 min-w-[20px] items-center rounded-full bg-coral px-1.5">
                    <Text style={{ color: '#FFF', fontSize: 11, fontWeight: '700' }}>{unseen > 999 ? '999+' : unseen}</Text>
                  </View>
                ) : null}
              </Pressable>
            </Animated.View>
          ) : null}
        </View>

        <Composer
          ref={box}
          uid={uid}
          coupleId={coupleId}
          editing={composer?.kind === 'edit'}
          context={composerContext}
          extras={composer?.kind === 'edit' ? null : tools}
          voice={voice}
          onTyping={onTyping}
          onSticker={composer?.kind === 'edit' ? undefined : openStickers}
          onSend={onSend}
          onCancelContext={cancelContext}
          bottomInset={keyboardOpen && Platform.OS === 'ios' ? 0 : insets.bottom}
        />
        </Animated.View>
      </KeyboardAvoidingView>

      {actionSheet}
      {sheets}
    </View>
      {focused && shelf.visible && <StickerPicker shelf={shelf} send={id=>{
        stopTyping();
        const error=chat.send('💟 Sticker',composer?.kind==='reply'?composer.message.id:null,undefined,id);
        if(error){Alert.alert(error);return;}
        shelf.used(id);
        const wasReply = composer?.kind === 'reply';
        setComposer(null);
        afterSend(wasReply);
      }}/>}
    </StyleContext.Provider>
    </StickerContext.Provider>
  );
}
