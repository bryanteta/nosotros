/**
 * Cuánto trabajo hace la pantalla real del chat al escribir y al enviar muchos mensajes seguidos.
 * Datos inventados, sin red: npm run test:integracion. Los ms son de computadora; lo que se compara
 * entre versiones es cuántas piezas se vuelven a dibujar.
 */
import React, { Profiler } from 'react';
import { AppState } from 'react-native';
// @ts-expect-error el paquete no trae tipos y solo se usa aquí
import renderer, { act } from 'react-test-renderer';
import type { ChatMessage, ChatOutboxItem } from '../types/chat';

const ME = 'yo';
const PARTNER = 'pareja';
const mockCount = { bubbles: 0, sheets: 0, tools: 0, voice: 0, list: 0 };
const mockUi = { actions: null as any, tools: null as any };
const mockEdit = jest.fn(async (..._: unknown[]) => undefined);
const mockDb = { all: [] as ChatMessage[], handlers: null as any };
const mockUser = { userDoc: { uid: 'yo', coupleId: 'c' } };
const mockCouple = { couple: { coupleId: 'c' }, partner: { uid: 'pareja', displayName: 'Luna', avatarId: 'a', currentMood: null } };
const mockPresence = { active: true, online: true, seen: 0, chatVisible: true, activity: true, animations: true, vibration: false, heart: true };
const mockTheme = { isDark: true, colors: new Proxy({}, { get: () => '#123456' }) };
const mockNav = { navigate: jest.fn(), setParams: jest.fn(), goBack: jest.fn() };

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-reanimated', () => {
  const { View, Text } = require('react-native');
  const chain: any = new Proxy(() => chain, { get: () => chain });
  return {
    __esModule: true, default: { View, Text, createAnimatedComponent: (c: unknown) => c }, Easing: chain, FadeIn: chain, FadeInDown: chain, FadeInUp: chain, FadeOut: chain, FadeOutUp: chain, FadeOutDown: chain, SlideInUp: chain, SlideOutUp: chain, ZoomIn: chain, useReducedMotion: () => false,
    useSharedValue: (value: unknown) => require('react').useRef({ value }).current, useAnimatedStyle: () => ({}), useDerivedValue: () => ({ value: 0 }),
    withTiming: (v: unknown) => v, withRepeat: (v: unknown) => v, cancelAnimation: () => undefined, runOnUI: () => () => undefined, runOnJS: (f: unknown) => f,
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true, useNavigation: () => mockNav, useRoute: () => ({ params: undefined }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-notifications', () => ({ getPresentedNotificationsAsync: async () => [] }));
jest.mock('expo-clipboard', () => ({}));
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockUser }));
jest.mock('../context/CoupleContext', () => ({ useCouple: () => mockCouple }));
jest.mock('../context/PresenceContext', () => ({ usePresence: () => mockPresence }));
jest.mock('../context/StatusContext', () => ({ useStatus: () => ({ partner: null }) }));
jest.mock('../context/AppLockContext', () => ({ useAppLock: () => ({ locked: false }) }));
jest.mock('../context/ThemeContext', () => ({ useTheme: () => mockTheme }));
jest.mock('../hooks/useChatUnread', () => ({ useChatUnread: () => 0 }));
jest.mock('../hooks/useCaptureGuard', () => ({ useCaptureGuard: () => undefined }));
jest.mock('../hooks/useMotion', () => ({ useMotion: () => true }));
jest.mock('../services/notifications', () => ({ setChatOnScreen: () => undefined }));
jest.mock('../services/network', () => ({ onBackOnline: () => () => undefined, networkKind: () => 'wifi' }));
jest.mock('../services/mediaFiles', () => ({ forgetMedia: () => undefined, setNear: () => undefined }));
jest.mock('../services/fileCache', () => ({ clearTemp: async () => undefined, openCache: async () => undefined }));
jest.mock('../services/uploads', () => ({ sweepUploads: async () => undefined, uploads: { state: () => undefined, setOwner: () => undefined, subscribe: () => () => undefined, wake: () => undefined, start: () => undefined, drop: () => undefined } }));
jest.mock('../services/music', () => ({ musicAvailable: () => false }));
jest.mock('../components/music/MiniPlayer', () => ({ MiniPlayer: () => null }));
jest.mock('../services/voicePlayer', () => ({ VOICE_BODY: 'v', currentVoice: () => null, followingVoice: () => null, setFollowing: () => undefined, stopVoice: () => undefined, suspendVoice: () => undefined }));
jest.mock('../services/roomLifetime', () => ({ openRoom: (_: string, run: () => () => void) => run() }));
jest.mock('../utils/haptics', () => ({ softNotice: async () => undefined, success: () => undefined, tapLight: async () => undefined, tapMedium: async () => undefined }));
jest.mock('../components/chat/Stickers', () => {
  const shelf = { catalog: {}, visible: false, open: () => undefined, favorites: [], used: () => undefined, toggle: () => undefined };
  return { StickerContext: require('react').createContext({}), StickerPicker: () => null, StickerMessage: () => null, useStickers: () => shelf };
});
jest.mock('../services/stickerLogic', () => ({ canMakeSticker: () => false }));
jest.mock('../components/Avatar', () => ({ AvatarFace: () => null }));
jest.mock('../components/PartnerSheet', () => ({ PartnerSheet: () => ((mockCount.sheets += 1), null), StatusBadge: () => null }));
jest.mock('../components/StatusSheet', () => ({ StatusSheet: () => ((mockCount.sheets += 1), null) }));
jest.mock('../components/BottomSheet', () => ({ BottomSheet: () => ((mockCount.sheets += 1), null) }));
jest.mock('../components/chat/MessageInfoSheet', () => ({ MessageInfoSheet: () => ((mockCount.sheets += 1), null) }));
jest.mock('../components/chat/ChatSearchSheet', () => ({ ChatSearchSheet: () => ((mockCount.sheets += 1), null) }));
jest.mock('../components/chat/ChatSettingsSheet', () => ({ ChatSettingsSheet: () => ((mockCount.sheets += 1), null) }));
jest.mock('../components/chat/MessageActions', () => ({ MessageActions: (p: any) => ((mockCount.sheets += 1), (mockUi.actions = p), null) }));
jest.mock('../components/chat/Chispa', () => ({ Chispa: () => null }));
jest.mock('../components/chat/Wallpaper', () => ({ Backdrop: () => null }));
jest.mock('../components/chat/MediaView', () => ({ Attachment: () => null }));
jest.mock('../components/chat/Once', () => ({ Once: () => null }));
jest.mock('../components/chat/VoiceMessage', () => ({ VoiceMessage: () => null }));
jest.mock('../components/chat/PendingMedia', () => ({ PendingMedia: () => null }));
jest.mock('../components/chat/VoiceComposer', () => ({ VoiceComposer: () => ((mockCount.voice += 1), null) }));
jest.mock('../components/chat/ChatTools', () => ({
  ChatTools: require('react').memo((p: any) => ((mockCount.tools += 1), (mockUi.tools = p), null)), gestures: [], themes: [['x', '#112233']],
  StyleContext: require('react').createContext({ color: '#112233', size: 16, motion: true }),
}));
jest.mock('../utils/date', () => ({ formatTime: () => ((mockCount.bubbles += 1), '10:00') }));
jest.mock('../services/chat', () => ({
  serverTime: async () => Date.now(),
  fetchPage: async (_: string, before?: ChatMessage, size = 50) => {
    const from = before ? mockDb.all.findIndex((m) => m.id === before.id) : 0;
    return mockDb.all.slice(from, from + size);
  },
  fetchChangedSince: async () => [], fetchReadStates: async () => [], fetchHiddenIds: async () => new Set(), fetchFavoriteIds: async () => new Set(),
  fetchMyReadAt: async () => Date.now(), fetchReactions: async () => ({}), markChat: async () => undefined,
  insertMessage: async (o: ChatOutboxItem) => {
    const m = mockMessage('s-' + o.clientId, o.createdAt, 'yo', o.body, o.clientId);
    mockDb.all.unshift(m);
    return m;
  },
  editMessage: (...a: unknown[]) => mockEdit(...a),
  subscribeChat: (_: string, h: any) => ((mockDb.handlers = h), queueMicrotask(() => h.onConnected()), () => undefined),
  joinChatRoom: () => ({ signal: () => undefined, allow: () => undefined, leave: () => undefined, heart: async () => false, spark: async () => false }),
  ChatRejectedError: class extends Error {},
}));
const mockMessage = (id: string, createdAt: number, senderId: string, body: string, clientId = id): ChatMessage =>
  ({ id, clientId, coupleId: 'c', senderId, type: 'text', body, replyToId: null, createdAt, editedAt: null, deletedAt: null, status: 'sent' }) as ChatMessage;

import AsyncStorage from '@react-native-async-storage/async-storage';
import ChatScreen from '../screens/ChatScreen';

// NativeWind envuelve los componentes: se buscan por lo que hacen, no por su tipo
const listOf = (root: any) => root.findAll((n: any) => n.props.onEndReached && n.props.data)[0];
const inputOf = (root: any) => root.findAll((n: any) => n.props.accessibilityLabel === 'Mensaje' && n.props.onChangeText)[0];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const wait = (ms: number) => act(async () => void (await sleep(ms)));
const zero = () => Object.keys(mockCount).forEach((k) => (mockCount[k as keyof typeof mockCount] = 0));
const report = (name: string, value: unknown) => process.stdout.write(`  · ${name}: ${JSON.stringify(value)}\n`);

async function open(history: number) {
  const start = Date.now() - 3_600_000;
  mockDb.all = Array.from({ length: history }, (_, i) => mockMessage('h' + i, start - i * 400_000, i % 3 ? ME : PARTNER, 'mensaje ' + i));
  await AsyncStorage.clear();
  const box = { ms: 0, commits: 0 };
  let tree: any;
  await act(async () => {
    tree = renderer.create(
      <Profiler id="chat" onRender={(_i, _p, actual) => ((box.ms += actual), (box.commits += 1))}><ChatScreen /></Profiler>,
    );
  });
  await wait(120);
  const root = tree.root;
  if (!listOf(root)) throw new Error('No se abrió la conversación');
  // Sube por el historial hasta tenerlo todo cargado, como quien lee mensajes viejos y luego baja
  for (let i = 0; i < history / 50 + 2; i += 1) await act(async () => void listOf(root).props.onEndReached?.({ distanceFromEnd: 0 }));
  await wait(50);
  const reset = () => (zero(), (box.ms = 0), (box.commits = 0));
  const input = () => inputOf(root);
  return {
    root, box, reset, input,
    type: (t: string) => act(async () => void input().props.onChangeText(t)),
    send: () => act(async () => void root.findAll((n: any) => n.props.accessibilityLabel === 'Enviar' && n.props.onPress)[0].props.onPress()),
    loaded: () => listOf(root).props.data.length as number,
    close: () => act(() => tree.unmount()),
  };
}
const snapshot = (box: { ms: number; commits: number }, n: number) => ({
  'ms de dibujo': +(box.ms / n).toFixed(2), pasadas: +(box.commits / n).toFixed(1),
  ...Object.fromEntries(Object.entries(mockCount).filter(([k]) => k !== 'list').map(([k, v]) => [k, +(v / n).toFixed(1)])),
});

beforeAll(() => {
  const print = console.error;
  jest.spyOn(console, 'error').mockImplementation((...a) => /not wrapped in act/.test(String(a[0])) || print(...a));
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(AppState, 'currentState', { value: 'active', writable: true });
});

test.each([50, 2000])('escribir y enviar con %i mensajes de historial', async (history) => {
  const c = await open(history);
  report('filas cargadas', c.loaded());
  const text = 'hola mi amor, te cuento cómo me fue hoy en el trabajo y luego';
  await c.type('h');
  c.reset();
  for (let i = 2; i <= text.length; i += 1) await c.type(text.slice(0, i));
  expect(c.input().props.value).toBe(text);
  report('por letra', snapshot(c.box, text.length - 1));
  // Escribir no toca la conversación, las hojas ni las herramientas
  expect(mockCount).toMatchObject({ bubbles: 0, sheets: 0, tools: 0, voice: 0 });
  c.reset();
  for (let i = 0; i < 100; i += 1) {
    await c.type('mensaje rápido ' + i);
    await c.send();
    await wait(4);
    if (i === 19) report('por mensaje, primeros 20', snapshot(c.box, 20)), c.reset();
    if (i === 79) c.reset();
  }
  report('por mensaje, últimos 20', snapshot(c.box, 20));
  await wait(100);
  expect(c.input().props.value).toBe('');
  expect(mockDb.all.filter((m) => m.body?.startsWith('mensaje rápido'))).toHaveLength(100);
  report('filas al final', c.loaded());
  c.close();
}, 60_000);

test('editar y responder conservan el borrador', async () => {
  const c = await open(20);
  const hold = async (body: string) => {
    await act(async () => void c.root.findAll((n: any) => n.props.onLongPress && String(n.props.accessibilityLabel).startsWith(`Tú: ${body}.`))[0].props.onLongPress());
    return (key: string) => act(async () => mockUi.actions.actions.find((a: any) => a.key === key).run());
  };
  await c.type('uno');
  await c.send();
  await wait(30);
  await c.type('mi borrador');
  await (await hold('uno'))('edit');
  expect(c.input().props.value).toBe('uno');
  await c.type('uno corregido');
  // Cancelar vuelve al borrador
  await act(async () => void c.root.findAll((n: any) => n.props.accessibilityLabel === 'Cancelar' && n.props.onPress)[0].props.onPress());
  expect(c.input().props.value).toBe('mi borrador');
  await (await hold('uno'))('edit');
  await c.type('uno corregido');
  await act(async () => void c.root.findAll((n: any) => n.props.accessibilityLabel === 'Guardar cambios' && n.props.onPress)[0].props.onPress());
  expect(mockEdit).toHaveBeenCalledWith(expect.any(String), 'uno corregido');
  expect(c.input().props.value).toBe('mi borrador');
  expect(mockUi.tools.getText()).toBe('mi borrador');
  await (await hold('uno corregido'))('reply');
  expect(mockUi.tools.getText()).toBe('');
  expect(c.input().props.value).toBe('mi borrador');
  await c.send();
  await wait(30);
  expect(c.input().props.value).toBe('');
  expect(mockDb.all[0].body).toBe('mi borrador');
  // Salir enseguida no pierde lo escrito
  await c.type('sin enviar');
  c.close();
  await wait(20);
  expect(JSON.stringify(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()))).toContain('sin enviar');
}, 20_000);

test('de vuelta abajo se suelta el historial y al subir otra vez no hay huecos', async () => {
  const c = await open(1000);
  expect(c.loaded()).toBeGreaterThan(1000);
  await wait(5300);
  report('filas tras volver abajo', c.loaded());
  expect(c.loaded()).toBeLessThan(200);
  // Un cambio en un mensaje viejo que ya no está cargado no se cuela al final de la lista
  await act(async () => void mockDb.handlers.onMessage({ ...mockDb.all[700], body: 'cambiado', editedAt: Date.now() }));
  for (let i = 0; i < 22; i += 1) await act(async () => void listOf(c.root).props.onEndReached());
  await wait(30);
  const ids = listOf(c.root).props.data.filter((r: any) => r.kind === 'message').map((r: any) => r.message.id);
  expect(ids).toEqual(mockDb.all.map((m) => m.id));
  c.close();
}, 20_000);
