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
  Dimensions,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  Text,
  type TextInput,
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
import { type ComposerContext, MessageInput } from '../components/chat/MessageInput';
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
import { clearTemp, openCache } from '../services/fileCache';
import { buildRows, mediaNear, canEdit, displayStatus, firstUnread, type ChatRow } from '../services/chatLogic';
import { loadDraft, saveDraft } from '../services/chatStorage';
import type { ChatMessage } from '../types/chat';
import { firstName } from '../utils/format';
import { softNotice, success, tapLight } from '../utils/haptics';
import { useCaptureGuard } from '../hooks/useCaptureGuard';

const KEEP_POSITION = { minIndexForVisible: 0 };
const HEART_SHOW_MS = 6_000;
const TYPING_SHOW_MS = 6_000;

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
  useEffect(() => () => {
    // Al salir del chat se borran del teléfono los archivos de mensajes temporales
    setNear([]);
    void clearTemp();
  }, []);
  const visibility=useRef({minimumViewTime:450,viewAreaCoveragePercentThreshold:35}).current;
  const viewed=useCallback(({viewableItems}:{viewableItems:{item:ChatRow;index:number|null}[]})=>{
    const seen=viewableItems.map(v=>v.index??0);
    if(seen.length)setNear(mediaNear(rowsRef.current,Math.min(...seen),Math.max(...seen)));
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
  const styleValue = useMemo(() => ({ color: themes[style.index][1], size: style.size }), [style.index, style.size]);

  const chat = useChat({ coupleId, uid, partnerId: partner?.uid ?? null, focused, readThrough });
  // Los callbacks de la lista leen el chat actual sin cambiar de identidad en cada render
  const chatRef = useRef(chat);
  chatRef.current = chat;

  // ─── Borrador ─────────────────────────────────────────────────────────────
  const [text, setText] = useState('');
  const draftLoaded = useRef(false);
  useEffect(() => {
    void loadDraft(uid, coupleId).then((d) => {
      if (!draftLoaded.current && d) setText(d);
      draftLoaded.current = true;
    });
  }, [uid, coupleId]);

  const [composer, setComposer] = useState<{ kind: 'reply' | 'edit'; message: ChatMessage } | null>(null);
  useEffect(() => {
    if (composer?.kind === 'edit') return; // al editar no se pisa el borrador
    const t = setTimeout(() => void saveDraft(uid, coupleId, text), 500);
    return () => clearTimeout(t);
  }, [text, uid, coupleId, composer]);

  useEffect(()=>{
    if(composer?.message.expiresAt && !chat.byId.has(composer.message.id)){
      if(composer.kind==='edit')setText('');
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
  const onChangeText = (t: string) => {
    setText(t);
    if (composer?.kind === 'edit') return;
    if (focused && presence.chatVisible && presence.activity) typing.change(!!t.trim(), composer?.kind === 'reply');
  };
  useEffect(() => () => stopTyping(), [stopTyping]);

  useEffect(() => {
    setChatOnScreen(focused);
    return () => setChatOnScreen(false);
  }, [focused]);

  // Notificaciones del chat ya vistas
  useEffect(() => {
    if (focused) void clearChatNotifications();
  }, [focused, chat.messages.length]);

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
  // Al abrir o llegar algo nuevo abajo, antes del primer aviso de filas visibles
  const lowest = useRef(0);
  useEffect(() => {
    if (lowest.current < 60) setNear(mediaNear(rows, 0, 6));
  }, [rows]);

  // ─── Scroll ───────────────────────────────────────────────────────────────
  const list = useRef<FlatList<ChatRow>>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [reading, setReading] = useState(false);
  const [newWhileAway, setNewWhileAway] = useState(0);
  const newestId = useRef<string | null>(null);
  useEffect(() => {
    const newest = chat.messages[0];
    if (!newest) return;
    if (newestId.current && newest.id !== newestId.current && newest.senderId !== uid && awayFromBottom) {
      setNewWhileAway((n) => n + 1);
    }
    newestId.current = newest.id;
  }, [chat.messages, uid, awayFromBottom]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    lowest.current = y;
    // Leyendo más arriba: lo que llegue abajo no debe mover lo que se está leyendo
    setReading((prev) => (prev === y > 60 ? prev : y > 60));
    const away = e.nativeEvent.contentOffset.y > 350;
    setAwayFromBottom((prev) => (prev === away ? prev : away));
    if (!away) setNewWhileAway(0);
  }, []);

  const scrollToBottom = () => {
    list.current?.scrollToOffset({ offset: 0, animated: true });
    setNewWhileAway(0);
  };

  const [highlight, setHighlight] = useState<string | null>(null);
  rowsRef.current = rows;
  const jumpTo = useCallback(
    async (id: string) => {
      const ok = await chatRef.current.ensureLoaded(id);
      if (!ok) {
        Alert.alert('No disponible', 'Ese mensaje ya no está en la conversación.');
        return;
      }
      // Espera a que la lista tenga las filas nuevas
      setTimeout(() => {
        const index = rowsRef.current.findIndex((r) => r.kind === 'message' && r.message.id === id);
        if (index < 0) return;
        list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
        setHighlight(id);
        setTimeout(() => setHighlight((h) => (h === id ? null : h)), 2200);
      }, 120);
    },
    [],
  );

  // Abrir en el primer mensaje sin leer (si no está a la vista)
  const openedAtUnread = useRef(false);
  useEffect(() => {
    if (openedAtUnread.current || !unreadMark) return;
    openedAtUnread.current = true;
    if (!unreadMark.id || unreadMark.count < 8) return;
    const index = rows.findIndex((r) => r.kind === 'unread');
    if (index > 0) setTimeout(() => list.current?.scrollToIndex({ index, animated: false, viewPosition: 0.9 }), 250);
  }, [unreadMark, rows]);

  // ─── Acciones ─────────────────────────────────────────────────────────────
  const input = useRef<TextInput>(null);
  const [searchFavorites, setSearchFavorites] = useState(false);
  const notHidden = useCallback((m: ChatMessage) => !chat.hidden.has(m.id), [chat.hidden]);

  const fail = (title: string) => (e: Error) => Alert.alert(title, e.message);

  const startReply = useCallback((m: ChatMessage) => {
    setComposer({ kind: 'reply', message: m });
    setTimeout(() => input.current?.focus(), 50);
  }, []);

  const onSend = () => {
    if (composer?.kind === 'edit') {
      const target = composer.message;
      const body = text;
      setComposer(null);
      void loadDraft(uid, coupleId).then(setText);
      chat.edit(target.id, body).then(() => success()).catch(fail('No se pudo editar'));
      return;
    }
    const err = chat.send(text, composer?.kind === 'reply' ? composer.message.id : null);
    if (err) {
      Alert.alert('Mensaje', err);
      return;
    }
    void tapLight();
    setText('');
    void saveDraft(uid, coupleId, '');
    setComposer(null);
    stopTyping();
    scrollToBottom();
  };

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
        setTimeout(() => setInfoFor(m.clientId), 300);
      },
    };
    if (mine && m.status !== 'sent') out.push(info);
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
        close(); setTimeout(()=>shelf.open(m.media!.path),300);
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
            setComposer({ kind: 'edit', message: m });
            setText(m.body ?? '');
            setTimeout(() => input.current?.focus(), 50);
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
            { text: 'Eliminar', style: 'destructive', onPress: () => chat.removeForBoth(m.id).catch(fail('No se pudo eliminar')) },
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
  const onPressQuote = useCallback((m: ChatMessage) => m.replyToId && void jumpTo(m.replyToId), [jumpTo]);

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

  const composerContext: ComposerContext | null = composer
    ? composer.kind === 'edit'
      ? { kind: 'edit', title: 'Editando mensaje', body: composer.message.body ?? '' }
      : {
          kind: 'reply',
          title: `Respondiendo a ${composer.message.senderId === uid ? 'ti' : partnerName}`,
          body: composer.message.body ?? '',
        }
    : null;

  const renderItem = useCallback(({ item }: { item: ChatRow }) => {
    if (item.kind === 'day') return <DateSeparator label={item.label} />;
    if (item.kind === 'unread') return <UnreadSeparator count={item.count} />;
    const m = item.message;
    const mine = m.senderId === uid;
    return (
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
      />
    );
  }, [uid, partnerState, reactions, favorites, quoteFor, highlight, onLongPress, startReply, onPressQuote, onPressFailed]);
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

  const [keyboardOpen, setKeyboardOpen] = useState(false);
  // Android con edge-to-edge no redimensiona la ventana: se deja el hueco del teclado a mano
  const [androidKeyboard, setAndroidKeyboard] = useState(0);
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardOpen(true);
      if (Platform.OS === 'android') {
        setAndroidKeyboard(Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY));
      }
    });
    const b = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardOpen(false);
      setAndroidKeyboard(0);
    });
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  const sendAttachment = (body: string, attachment?: VoiceAttachment) => {
    const error = chat.send(body, composer?.kind === 'reply' ? composer.message.id : null, attachment);
    if (error) throw Error(error);
    if (composer?.kind === 'reply') setComposer(null);
    scrollToBottom();
  };

  // ─── Notas de voz ─────────────────────────────────────────────────────────
  const messagesRef = useRef(chat.messages);
  messagesRef.current = chat.messages;
  useEffect(() => {
    setFollowing((id) => followingVoice(messagesRef.current, id, uid));
    return () => {
      setFollowing(null);
      stopVoice();
    };
  }, [uid]);
  useEffect(() => {
    if (!focused || locked) suspendVoice();
  }, [focused, locked]);
  useEffect(() => {
    // Se eliminó, se ocultó o caducó mientras sonaba
    const now = currentVoice();
    if (now && !now.local && !chat.messages.some((m) => m.clientId === now.id && !m.deletedAt)) stopVoice(now.id);
  }, [chat.messages]);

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
          <View className="h-6 flex-row items-center">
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

      <KeyboardAvoidingView
        style={{ flex: 1, paddingBottom: androidKeyboard }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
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
            <Pressable className="flex-1 items-center justify-center px-10" onPress={() => input.current?.focus()}>
              <Txt className="mb-2 text-5xl">💌</Txt>
              <Txt variant="title" className="mb-1 text-center">
                Su rincón privado
              </Txt>
              <Txt tone="muted" className="text-center">
                Solo {partnerName} y tú pueden leer esta conversación. Escríbele algo bonito.
              </Txt>
            </Pressable>
          ) : (
            <FlatList<ChatRow>
              viewabilityConfig={visibility}
              onViewableItemsChanged={viewed}
              ref={list}
              data={rows}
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
              maintainVisibleContentPosition={reading ? KEEP_POSITION : undefined}
              removeClippedSubviews={Platform.OS === 'android'}
              onScrollToIndexFailed={(info) => {
                list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
                setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.5 }), 250);
              }}
              contentContainerStyle={{ paddingVertical: 10 }}
              ListHeaderComponent={
                <PartnerActivity
                  activity={offline ? null : activity}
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
          )}

          {burst.id ? <HeartBurst key={burst.id} mine={burst.mine} /> : null}
          {received && !playing ? (
            <HeartNotice name={partnerName} canReturn={canHeart && !offline && !heartSent} giveBack={() => void sendHeart()} />
          ) : null}
          {awayFromBottom ? (
            <Animated.View entering={FadeIn} exiting={FadeOut} style={{ position: 'absolute', right: 14, bottom: 12 }}>
              <Pressable
                onPress={scrollToBottom}
                accessibilityLabel="Ir al último mensaje"
                className="h-11 w-11 items-center justify-center rounded-full border border-line bg-card dark:border-line-dark dark:bg-card-dark"
                style={{ elevation: 3, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}
              >
                <Ionicons name="chevron-down" size={22} color={colors.ink} />
                {newWhileAway ? (
                  <View className="absolute -top-1.5 -right-1 min-w-[20px] items-center rounded-full bg-coral px-1.5">
                    <Text style={{ color: '#FFF', fontSize: 11, fontWeight: '700' }}>{newWhileAway}</Text>
                  </View>
                ) : null}
              </Pressable>
            </Animated.View>
          ) : null}
        </View>

        <MessageInput onSticker={composer?.kind==="edit"?undefined:()=>shelf.open()}
          micInstead={!text.trim() && composer?.kind !== 'edit'}
          voice={
            <VoiceComposer
              hidden={!!text.trim() || composer?.kind === 'edit'}
              active={focused && !locked}
              couple={coupleId}
              uid={uid}
              control={mic}
              signal={signal}
              onSend={sendAttachment}
            />
          }
          extras={composer?.kind !== 'edit' ? <ChatTools signal={signal} onPanel={setPanelOpen}
            uid={uid} couple={coupleId} text={composer ? '' : text} {...style}
            onVoice={() => mic.current?.()} aspect={aspect} wallpaper={wallpaper} background={uri=>{
              setWallpaper(uri);(uri?AsyncStorage.setItem(prefKey+'.wall',JSON.stringify(uri)):AsyncStorage.removeItem(prefKey+'.wall')).catch(()=>Alert.alert('No se pudo guardar el fondo.'));
            }}
            customize={(index,size,name) => {
              const next={index,size,name:name.trim()};
              setStyle(next);
              AsyncStorage.setItem(prefKey,JSON.stringify(next)).catch(()=>Alert.alert('No se pudo guardar el estilo.'));
            }}
            scheduled={() => {setText(''); void saveDraft(uid,coupleId,''); stopTyping();}}
            send={sendAttachment}
          /> : null}
          ref={input}
          value={text}
          onChangeText={onChangeText}
          onSend={onSend}
          context={composerContext}
          onCancelContext={() => {
            if (composer?.kind === 'edit') void loadDraft(uid, coupleId).then(setText);
            setComposer(null);
          }}
          bottomInset={keyboardOpen ? 0 : insets.bottom}
        />
      </KeyboardAvoidingView>

      <MessageActions
        message={selected}
        myReaction={selected ? chat.reactions[selected.id]?.[uid] ?? null : null}
        actions={selected ? actionsFor(selected) : []}
        onReact={(emoji) => {
          const m = selected;
          setSelected(null);
          if (m) chat.react(m.id, emoji).catch(fail('No se pudo reaccionar'));
        }}
        onClose={() => setSelected(null)}
      />

      <MessageInfoSheet message={infoMessage} partnerState={chat.partnerState} onClose={() => setInfoFor(null)} />

      <BottomSheet visible={menuOpen} onClose={() => setMenuOpen(false)}>
        {[
          { label: 'Buscar en el chat', icon: 'search' as const, run: () => { setSearchFavorites(false); setSearchOpen(true); } },
          { label: 'Mensajes favoritos', icon: 'star-outline' as const, run: () => { setSearchFavorites(true); setSearchOpen(true); } },
          { label: 'Mi estado', icon: 'happy-outline' as const, run: () => setStatusOpen(true) },
          { label: 'Privacidad y avisos', icon: 'notifications-outline' as const, run: () => setSettingsOpen(true) },
        ].map((o) => (
          <Pressable
            key={o.label}
            onPress={() => {
              setMenuOpen(false);
              setTimeout(o.run, 250);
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
          setTimeout(() => void jumpTo(m.id), 300);
        }}
      />
      <PartnerSheet visible={profileOpen} name={partnerName} onClose={() => setProfileOpen(false)} />
      <StatusSheet visible={statusOpen} onClose={() => setStatusOpen(false)} />
      <ChatSettingsSheet visible={settingsOpen} uid={uid} onClose={() => setSettingsOpen(false)} />
    </View>
      {focused && shelf.visible && <StickerPicker shelf={shelf} send={id=>{
        stopTyping();
        const error=chat.send('💟 Sticker',composer?.kind==='reply'?composer.message.id:null,undefined,id);
        if(error){Alert.alert(error);return;}
        shelf.used(id);
        setComposer(null);
        scrollToBottom();
      }}/>}
    </StyleContext.Provider>
    </StickerContext.Provider>
  );
}
