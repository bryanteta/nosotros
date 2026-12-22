import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';

export const CHANNEL_DEFAULT = 'default';
export const CHANNEL_BUZZ = 'buzz';
/** "Llegué a casa": vibración larga y repetida, máxima prioridad. */
export const CHANNEL_ARRIVED = 'arrived';
/** "Estoy afuera": suena por el canal de ALARMA, así que se oye aunque el teléfono esté en silencio. */
export const CHANNEL_OUTSIDE = 'outside_alarm';
/** Categoría con el botón "¡Ya voy!" dentro de la notificación. */
export const CATEGORY_OUTSIDE = 'outside';
export const ACTION_OUTSIDE_ACK = 'outside_ack';

/** Mensajes del chat (los envía el servidor; ver supabase/migrations). */
export const CHANNEL_CHAT = 'chat';
export const CHANNEL_CHAT_VIBRATE = 'chat_vibrate';
export const CHANNEL_CHAT_SILENT = 'chat_silent';

export type PushChannel = 'default' | 'buzz' | 'arrived' | 'outside';
const CHANNEL_IDS: Record<PushChannel, string> = {
  default: CHANNEL_DEFAULT,
  buzz: CHANNEL_BUZZ,
  arrived: CHANNEL_ARRIVED,
  outside: CHANNEL_OUTSIDE,
};

/**
 * Los toques que llegan con la app abierta se muestran con un toast propio
 * (ver PokeToast), así que el banner del sistema se omite para no duplicar.
 */
let chatOnScreen = false;
/** Con el chat abierto no se muestra el banner de un mensaje nuevo (ya se ve en pantalla). */
export function setChatOnScreen(on: boolean): void {
  chatOnScreen = on;
}

export function configureNotifications(): void {
  // Los canales (sobre todo el de alarma) deben existir antes de que llegue la primera push
  ensureAndroidChannels().catch(() => undefined);
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as { kind?: string } | undefined;
      // Estos ya se muestran con un aviso propio dentro de la app
      const handledInApp =
        ['poke', 'mood', 'status', 'photo', 'event_added', 'avatar'].includes(data?.kind ?? '') || (data?.kind === 'chat' && chatOnScreen);
      return {
        shouldShowBanner: !handledInApp,
        shouldShowList: !handledInApp,
        shouldPlaySound: !handledInApp,
        shouldSetBadge: false,
      };
    },
  });
}

export async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_OUTSIDE, {
    name: 'Estoy afuera (alarma)',
    description: 'Suena como alarma, aunque el teléfono esté en silencio, cuando tu pareja está afuera esperando',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    audioAttributes: {
      usage: Notifications.AndroidAudioUsage.ALARM,
      contentType: Notifications.AndroidAudioContentType.SONIFICATION,
      flags: { enforceAudibility: true, requestHardwareAudioVideoSynchronization: false },
    },
    bypassDnd: true,
    enableVibrate: true,
    vibrationPattern: [0, 1000, 400, 1000, 400, 1000, 400, 1000, 400, 1000],
    lightColor: '#E26D74',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationCategoryAsync(CATEGORY_OUTSIDE, [
    { identifier: ACTION_OUTSIDE_ACK, buttonTitle: '¡Ya voy! 🏃', options: { opensAppToForeground: true } },
  ]).catch(() => undefined);
  await Notifications.setNotificationChannelAsync(CHANNEL_DEFAULT, {
    name: 'Nosotros',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#E26D74',
    sound: 'default',
  });
  await Notifications.setNotificationChannelAsync(CHANNEL_BUZZ, {
    name: 'Zumbidos',
    description: 'Vibración intensa cuando tu pareja te manda un zumbido',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 800, 200, 800, 200, 800, 200, 800],
    enableVibrate: true,
    lightColor: '#E26D74',
    sound: 'default',
  });
  await Notifications.setNotificationChannelAsync(CHANNEL_CHAT, {
    name: 'Mensajes',
    description: 'Mensajes nuevos del chat',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 180, 120, 180],
    enableVibrate: true,
    lightColor: '#E26D74',
    sound: 'default',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
  await Notifications.setNotificationChannelAsync(CHANNEL_CHAT_VIBRATE, {
    name: 'Mensajes (solo vibración)',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 180, 120, 180],
    enableVibrate: true,
    sound: null,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
  await Notifications.setNotificationChannelAsync(CHANNEL_CHAT_SILENT, {
    name: 'Mensajes (silencio)',
    importance: Notifications.AndroidImportance.DEFAULT,
    enableVibrate: false,
    vibrationPattern: [0],
    sound: null,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
  await Notifications.setNotificationChannelAsync(CHANNEL_ARRIVED, {
    name: 'Llegué a casa',
    description: 'Vibración fuerte cuando tu pareja avisa que llegó',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 1200, 300, 1200, 300, 1200, 300, 1200, 300, 1200],
    enableVibrate: true,
    lightColor: '#4F9A98',
    sound: 'default',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

export interface NotificationStatus {
  granted: boolean;
  /** false cuando el usuario lo negó para siempre: hay que ir a Ajustes del sistema */
  canAskAgain: boolean;
}

export async function getNotificationStatus(): Promise<NotificationStatus> {
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  return { granted: status === 'granted', canAskAgain };
}

/** Pide permisos y devuelve el Expo push token del dispositivo (o null). */
export async function registerForPushNotifications(): Promise<string | null> {
  // Si algún canal falla en este teléfono, igual se registra para recibir push
  await ensureAndroidChannels().catch((e: Error) => console.warn('[Nosotros] canales:', e.message));
  if (!Device.isDevice) return null;

  const existing = await Notifications.getPermissionsAsync();
  let status = existing.status;
  if (status !== 'granted') {
    status = (await Notifications.requestPermissionsAsync()).status;
  }
  if (status !== 'granted') return null;

  const projectId: string | undefined =
    Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('[Nosotros] Falta extra.eas.projectId en app.json: ejecuta `eas init` para habilitar push.');
    return null;
  }
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  return token.data;
}

/** Registra el teléfono solo si el permiso ya estaba concedido (no muestra ninguna ventana). */
export async function registerIfAlreadyAllowed(): Promise<string | null> {
  if (!Device.isDevice) return null;
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return null;
  return registerForPushNotifications();
}

export interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  channel?: PushChannel;
  /** Botones dentro de la notificación (ver CATEGORY_OUTSIDE) */
  categoryId?: string;
}

export interface PushResult {
  ok: boolean;
  /** Motivo legible cuando falla */
  error?: string;
  ticketId?: string;
}

function describePushError(code: string | undefined, message: string | undefined): string {
  switch (code) {
    case 'DeviceNotRegistered':
      return 'Ese teléfono ya no está registrado (reinstaló la app o quitó el permiso). Que abra la app y active las notificaciones.';
    case 'InvalidCredentials':
      return 'Falta la clave de Firebase (FCM) en Expo. Hay que subirla en expo.dev → Credentials.';
    case 'MessageTooBig':
      return 'El mensaje es demasiado largo.';
    case 'MessageRateExceeded':
      return 'Demasiadas notificaciones seguidas. Espera un momento.';
    default:
      return message || code || 'Error desconocido del servicio de notificaciones.';
  }
}

/** Envía una push a través del servicio de Expo (que entrega vía FCM / APNs). Nunca lanza. */
export async function sendPushNotification(to: string | null | undefined, payload: PushPayload): Promise<PushResult> {
  if (!to) return { ok: false, error: 'Tu pareja todavía no activó las notificaciones en su teléfono.' };
  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to,
        title: payload.title,
        body: payload.body,
        data: payload.data ?? {},
        sound: 'default',
        priority: 'high',
        channelId: CHANNEL_IDS[payload.channel ?? 'default'],
        ...(payload.categoryId ? { categoryId: payload.categoryId } : {}),
        interruptionLevel: (payload.channel ?? 'default') === 'default' ? 'active' : 'time-sensitive',
      }),
    });
    const json = (await res.json()) as {
      data?: { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } };
      errors?: { code?: string; message?: string }[];
    };
    if (json.errors?.length) {
      const e = json.errors[0];
      return { ok: false, error: describePushError(e.code, e.message) };
    }
    const ticket = json.data;
    if (!ticket || ticket.status !== 'ok') {
      const error = describePushError(ticket?.details?.error, ticket?.message);
      console.warn('[Nosotros] push rechazada:', error);
      return { ok: false, error };
    }
    return { ok: true, ticketId: ticket.id };
  } catch (error) {
    console.warn('[Nosotros] No se pudo enviar la notificación push', error);
    return { ok: false, error: 'Sin conexión con el servicio de notificaciones.' };
  }
}

/**
 * Push "de solo datos" (sin título): no muestra nada por sí sola, pero despierta
 * la app aunque esté cerrada para que ella misma suene como despertador.
 */
export async function sendDataPush(to: string | null | undefined, data: Record<string, unknown>): Promise<PushResult> {
  if (!to) return { ok: false, error: 'Tu pareja todavía no activó las notificaciones en su teléfono.' };
  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, data, priority: 'high', _contentAvailable: true }),
    });
    const json = (await res.json()) as { data?: { status: string; message?: string; details?: { error?: string } } };
    if (json.data?.status !== 'ok') {
      return { ok: false, error: describePushError(json.data?.details?.error, json.data?.message) };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Sin conexión con el servicio de notificaciones.' };
  }
}

/** Consulta si Expo logró entregar la push a Google/Apple (el recibo tarda unos segundos). */
export async function checkPushReceipt(ticketId: string): Promise<PushResult> {
  try {
    const res = await fetch(EXPO_RECEIPTS_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [ticketId] }),
    });
    const json = (await res.json()) as {
      data?: Record<string, { status: 'ok' | 'error'; message?: string; details?: { error?: string } }>;
    };
    const receipt = json.data?.[ticketId];
    if (!receipt) return { ok: true, ticketId }; // todavía en cola: se considera enviada
    if (receipt.status === 'ok') return { ok: true, ticketId };
    return { ok: false, ticketId, error: describePushError(receipt.details?.error, receipt.message) };
  } catch {
    return { ok: true, ticketId };
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Envía una notificación de prueba y espera el recibo para dar un diagnóstico claro. */
export async function sendTestPush(to: string | null | undefined, payload: PushPayload): Promise<PushResult> {
  const sent = await sendPushNotification(to, payload);
  if (!sent.ok || !sent.ticketId) return sent;
  await wait(5000);
  return checkPushReceipt(sent.ticketId);
}
