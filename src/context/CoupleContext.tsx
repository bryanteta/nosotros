import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getOrCreatePendingCouple,
  markSeen,
  repeatOutside,
  sendOutside,
  sendPoke,
  subscribeCouple,
  subscribePhotosSince,
  subscribeUpcomingEvents,
  subscribeNewDocs,
  subscribePokes,
  subscribeUser,
  updateCaptureProtection,
} from '../services/db';
import { backupIfDue, importLegacyIfNeeded } from '../services/legacy';
import type { Timestamp } from '../utils/ts';
import type { CalendarEvent, CoupleDoc, InstantPhoto, Poke, UserDoc } from '../types';
import { CATEGORIES } from '../constants/categories';
import { getMood } from '../constants/moods';
import { firstName } from '../utils/format';
import {
  ARRIVED_MESSAGE,
  OUTSIDE_ACK_MESSAGE,
  OUTSIDE_MAX_ATTEMPTS,
  OUTSIDE_MESSAGE,
  OUTSIDE_PENDING_MS,
  OUTSIDE_REPEAT_MS,
} from '../constants/pokes';
import { ACTION_OUTSIDE_ACK } from '../services/notifications';
import { stopAlarm } from '../../modules/nosotros-alarm';
import { arrivedAlert, receivedPoke, strongBuzz, success } from '../utils/haptics';
import { syncReminders } from '../services/reminders';
import { toISODate } from '../utils/date';

/** Aviso en la app por algo que hizo la pareja (ánimo, foto, calendario, avatar). */
export interface Activity {
  id: string;
  emoji: string;
  title: string;
  body: string;
}
import { useAuth } from './AuthContext';
import { useAppLock } from './AppLockContext';
import { friendly } from '../utils/errors';

/** Mi aviso de "estoy afuera" en curso. */
export interface OutsideState {
  startedAt: number;
  attempts: number;
  status: 'sending' | 'waiting' | 'answered' | 'timeout' | 'error';
  error?: string;
}

/** El último "estoy afuera" que me mandaron y aún no contesto (o null). */
function pendingOutsideFor(all: Poke[], uid: string): Poke | null {
  const latest = all.find((p) => p.receiverId === uid && p.message === OUTSIDE_MESSAGE);
  if (!latest) return null;
  const at = latest.createdAt?.toMillis() ?? 0;
  if (Date.now() - at > OUTSIDE_PENDING_MS) return null;
  const answered = all.some(
    (p) => p.senderId === uid && p.message === OUTSIDE_ACK_MESSAGE && (p.createdAt?.toMillis() ?? 0) >= at,
  );
  return answered ? null : latest;
}

interface CoupleContextValue {
  couple: CoupleDoc | null;
  partner: UserDoc | null;
  /** Código de invitación propio mientras no hay vinculación */
  pendingCode: string | null;
  pendingError: string | null;
  retryPending: () => void;
  loading: boolean;
  recentPokes: Poke[];
  incomingPoke: Poke | null;
  dismissIncomingPoke: () => void;
  activity: Activity | null;
  dismissActivity: () => void;
  /** Muestra un aviso dentro de la app */
  notice: (a: Omit<Activity, 'id'>) => void;
  /** Toques y fotos de la pareja que aún no he visto */
  unreadPokes: number;
  unreadPhotos: number;
  markPokesSeen: () => void;
  markPhotosSeen: () => void;
  /** Próximos eventos (desde hoy) */
  upcomingEvents: CalendarEvent[];
  /** "Estoy afuera" que yo mandé */
  outside: OutsideState | null;
  startOutside: () => void;
  cancelOutside: () => void;
  /** "Estoy afuera" que me mandó mi pareja y aún no contesto */
  incomingOutside: Poke | null;
  answerOutside: () => Promise<void>;
  dismissOutside: () => void;
}

const ms = (t: Timestamp | null | undefined) => t?.toMillis?.() ?? 0;

const CoupleContext = createContext<CoupleContextValue | null>(null);

export function CoupleProvider({ children }: { children: React.ReactNode }) {
  const { userDoc } = useAuth();
  const uid = userDoc?.uid ?? null;
  const coupleId = userDoc?.coupleId ?? null;

  const [couple, setCouple] = useState<CoupleDoc | null>(null);
  const [coupleLoading, setCoupleLoading] = useState(false);
  const [partner, setPartner] = useState<UserDoc | null>(null);
  const [partnerRetry, setPartnerRetry] = useState(0);
  const [pendingCode, setPendingCode] = useState<string | null>(null);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [pendingAttempt, setPendingAttempt] = useState(0);
  const [recentPokes, setRecentPokes] = useState<Poke[]>([]);
  const [incomingPoke, setIncomingPoke] = useState<Poke | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [recentPhotos, setRecentPhotos] = useState<InstantPhoto[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEvent[]>([]);
  const [outside, setOutside] = useState<OutsideState | null>(null);
  const [incomingOutside, setIncomingOutside] = useState<Poke | null>(null);
  const dismissedOutside = useRef(new Set<string>());

  // 1. Pareja vinculada
  useEffect(() => {
    if (!uid || !coupleId) {
      setCouple(null);
      setCoupleLoading(false);
      return undefined;
    }
    setCoupleLoading(true);
    return subscribeCouple(
      coupleId,
      (c) => {
        setCoupleLoading(false);
        // Si la pareja se desvinculó, la base ya liberó los dos perfiles
        setCouple(c);
      },
      () => setCoupleLoading(false),
    );
  }, [uid, coupleId]);

  // 2. Código pendiente: esperamos en tiempo real a que la pareja lo use
  useEffect(() => {
    if (!uid || coupleId) {
      setPendingCode(null);
      return undefined;
    }
    // Cuando la pareja use el código, la base vincula los dos perfiles y
    // nuestro perfil (en tiempo real) trae el coupleId: no hay que hacer nada más.
    let cancelled = false;
    setPendingError(null);
    getOrCreatePendingCouple()
      .then((code) => {
        if (!cancelled) setPendingCode(code);
      })
      .catch((e: Error) => {
        if (!cancelled) setPendingError(friendly(e));
      });
    return () => {
      cancelled = true;
    };
  }, [uid, coupleId, pendingAttempt]);

  // 3. Perfil de la pareja (estado de ánimo, avatar, token push)
  const partnerId = couple && uid ? (couple.user1Id === uid ? couple.user2Id : couple.user1Id) : null;
  useEffect(() => {
    if (!partnerId) {
      setPartner(null);
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = subscribeUser(partnerId, setPartner, () => {
      // Puede fallar unos segundos mientras ambos perfiles terminan de vincularse
      timer = setTimeout(() => setPartnerRetry((n) => n + 1), 2500);
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [partnerId, partnerRetry]);

  // 4. Toques entrantes → vibración + toast
  const linkedCoupleId = couple?.coupleId ?? null;
  useEffect(() => {
    if (!uid || !linkedCoupleId) {
      setRecentPokes([]);
      return undefined;
    }
    return subscribePokes(linkedCoupleId, (all, added, isInitial) => {
      setRecentPokes(all);
      // "Estoy afuera" pendiente (también al abrir la app desde la notificación)
      const pendingOut = pendingOutsideFor(all, uid);
      setIncomingOutside(pendingOut && !dismissedOutside.current.has(pendingOut.id) ? pendingOut : null);
      if (isInitial) return;
      if (added.some((p) => p.receiverId === uid && p.message === OUTSIDE_MESSAGE)) {
        strongBuzz();
        return;
      }
      const incoming = added.filter((p) => p.receiverId === uid);
      if (!incoming.length) return;
      const latest = incoming[0];
      setIncomingPoke(latest);
      if (latest.message === ARRIVED_MESSAGE) arrivedAlert();
      else if (latest.type === 'buzz') strongBuzz();
      else receivedPoke();
    });
  }, [uid, linkedCoupleId]);

  // 5. Actividad de la pareja → aviso en la app (no depende de las notificaciones push)
  const showActivity = useCallback((a: Omit<Activity, 'id'>) => {
    setActivity({ ...a, id: `${Date.now()}` });
    receivedPoke();
  }, []);

  const partnerName = firstName(partner?.displayName);
  const partnerMoodAt = partner?.moodUpdatedAt?.toMillis?.() ?? null;
  const lastMoodAt = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (!partner) {
      lastMoodAt.current = undefined;
      return;
    }
    const prev = lastMoodAt.current;
    lastMoodAt.current = partnerMoodAt;
    if (prev === undefined || partnerMoodAt === null || partnerMoodAt === prev) return;
    const def = getMood(partner.currentMood);
    showActivity({
      emoji: def.emoji,
      title: `${partnerName} actualizó su estado`,
      body: partner.moodText ? `${def.label} · “${partner.moodText}”` : def.label,
    });
    // Solo reaccionamos a cambios de la marca de tiempo del estado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerMoodAt]);

  const partnerAvatar = partner?.avatarId ?? null;
  const lastAvatar = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const prev = lastAvatar.current;
    lastAvatar.current = partnerAvatar;
    if (prev === undefined || prev === null || partnerAvatar === null || prev === partnerAvatar) return;
    showActivity({ emoji: '✨', title: `${partnerName} cambió su avatar`, body: 'Ve a ver cómo se ve ahora' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerAvatar]);

  const partnerNameRef = useRef(partnerName);
  partnerNameRef.current = partnerName;
  useEffect(() => {
    if (!uid || !linkedCoupleId) return undefined;
    const unsubPhotos = subscribeNewDocs<InstantPhoto>(linkedCoupleId, 'instant_photos', (added) => {
      const p = added.find((x) => x.senderId !== uid);
      if (p) showActivity({ emoji: '📸', title: `${partnerNameRef.current} te envió una foto`, body: p.caption || 'Mírala en Fotos' });
    });
    const unsubEvents = subscribeNewDocs<CalendarEvent>(linkedCoupleId, 'calendar_events', (added) => {
      const e = added.find((x) => x.createdBy !== uid);
      if (e) {
        showActivity({
          emoji: '📅',
          title: `${partnerNameRef.current} agregó al calendario`,
          body: `${CATEGORIES[e.category].shortLabel}: ${e.title}`,
        });
      }
    });
    return () => {
      unsubPhotos();
      unsubEvents();
    };
  }, [uid, linkedCoupleId, showActivity]);

  const dismissActivity = useCallback(() => setActivity(null), []);

  // Capturas compartidas: publico lo que elegí en este teléfono y aplico lo que eligió mi pareja
  const { privacy: lockPrivacy, setPartnerCapture } = useAppLock();
  const myCapture = lockPrivacy.capture;
  const savedCapture = userDoc?.captureProtection ?? null;
  const partnerCapture = partner?.captureProtection ?? null;
  useEffect(() => {
    setPartnerCapture(partnerCapture);
  }, [partnerCapture, setPartnerCapture]);
  useEffect(() => {
    if (!uid || !userDoc || savedCapture === myCapture) return;
    // Si el servidor aún no tiene la columna, se reintenta al cambiar de opción
    updateCaptureProtection(uid, myCapture).catch(() => undefined);
  }, [uid, userDoc, savedCapture, myCapture]);

  // 6. Fotos recientes (para los no leídos) y próximos eventos (recordatorios + cuenta atrás)
  // Los recordatorios locales respetan la privacidad de notificaciones elegida
  const notificationPrivacy = userDoc?.notificationPrivacy ?? null;
  const reminderPrivacy = useRef(notificationPrivacy);
  reminderPrivacy.current = notificationPrivacy;
  const upcomingRef = useRef<typeof upcomingEvents | null>(null);
  upcomingRef.current = upcomingEvents;
  useEffect(() => {
    if (upcomingRef.current?.length) {
      syncReminders(upcomingRef.current, notificationPrivacy).catch(() => undefined);
    }
  }, [notificationPrivacy]);

  useEffect(() => {
    if (!uid || !linkedCoupleId) {
      setRecentPhotos([]);
      setUpcomingEvents([]);
      return undefined;
    }
    const unsubEvents = subscribeUpcomingEvents(linkedCoupleId, toISODate(new Date()), (events) => {
      setUpcomingEvents(events);
      syncReminders(events, reminderPrivacy.current).catch((e: Error) => console.warn('[Nosotros] recordatorios:', e.message));
    });
    return unsubEvents;
  }, [uid, linkedCoupleId]);

  // Fotos nuevas desde la última vez que abrí Fotos (solo esas, no la galería)
  const seenPhotosMs = userDoc?.seenPhotosAt?.toMillis?.() ?? null;
  useEffect(() => {
    if (!uid || !linkedCoupleId || seenPhotosMs === null) {
      setRecentPhotos([]);
      return undefined;
    }
    return subscribePhotosSince(linkedCoupleId, seenPhotosMs, setRecentPhotos);
  }, [uid, linkedCoupleId, seenPhotosMs]);

  // Datos de antes (Firebase) → una sola vez; y copia de seguridad diaria a Firebase.
  // Ninguna de las dos bloquea la app: si fallan, se reintentan la próxima vez.
  const importedAt = couple?.importedAt?.toMillis?.() ?? null;
  const coupleRef = useRef(couple);
  coupleRef.current = couple;
  const linkedPartner = couple?.user2Id ?? null;
  useEffect(() => {
    if (!uid || !linkedCoupleId || !linkedPartner) return undefined;
    const t = setTimeout(async () => {
      const c = coupleRef.current;
      if (!c) return;
      try {
        if (!importedAt) {
          const n = await importLegacyIfNeeded(c);
          if (n > 0) showActivity({ emoji: '📦', title: 'Recuperamos sus datos', body: `Se trajeron ${n} registros de antes` });
        }
      } catch (e) {
        console.warn('[Nosotros] datos de antes:', (e as Error).message);
      }
      try {
        await backupIfDue(c);
      } catch (e) {
        console.warn('[Nosotros] copia de seguridad:', (e as Error).message);
      }
    }, 4000);
    return () => clearTimeout(t);
  }, [uid, linkedCoupleId, linkedPartner, importedAt, showActivity]);

  // 8. "Estoy afuera" — yo aviso: alarma en su teléfono, repetida hasta que conteste
  const outsideRef = useRef<OutsideState | null>(null);
  const outsideTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const peopleRef = useRef({ userDoc, partner, couple });
  peopleRef.current = { userDoc, partner, couple };

  const setOutsideState = useCallback((next: OutsideState | null) => {
    outsideRef.current = next;
    setOutside(next);
  }, []);
  const stopOutsideTimer = useCallback(() => {
    if (outsideTimer.current) clearInterval(outsideTimer.current);
    outsideTimer.current = null;
  }, []);

  const startOutside = useCallback(async () => {
    const { userDoc: me, partner: other, couple: c } = peopleRef.current;
    if (!me || !other || !c) return;
    stopOutsideTimer();
    const startedAt = Date.now();
    setOutsideState({ startedAt, attempts: 1, status: 'sending' });
    try {
      const res = await sendOutside({ coupleId: c.coupleId, sender: me, receiver: other });
      if (!res.ok) throw new Error(res.error ?? 'No se pudo enviar la alarma.');
    } catch (e) {
      if (outsideRef.current?.startedAt === startedAt) {
        setOutsideState({ startedAt, attempts: 1, status: 'error', error: friendly(e) });
      }
      return;
    }
    if (outsideRef.current?.startedAt !== startedAt) return; // la cancelaron mientras tanto
    setOutsideState({ startedAt, attempts: 1, status: 'waiting' });
    outsideTimer.current = setInterval(() => {
      const cur = outsideRef.current;
      if (!cur || cur.startedAt !== startedAt || cur.status !== 'waiting') {
        stopOutsideTimer();
        return;
      }
      if (cur.attempts >= OUTSIDE_MAX_ATTEMPTS) {
        stopOutsideTimer();
        setOutsideState({ ...cur, status: 'timeout' });
        return;
      }
      const attempts = cur.attempts + 1;
      setOutsideState({ ...cur, attempts });
      const { userDoc: me2, partner: other2 } = peopleRef.current;
      if (me2 && other2) void repeatOutside(me2, other2, attempts);
    }, OUTSIDE_REPEAT_MS);
  }, [setOutsideState, stopOutsideTimer]);

  const cancelOutside = useCallback(() => {
    stopOutsideTimer();
    setOutsideState(null);
  }, [setOutsideState, stopOutsideTimer]);

  useEffect(() => stopOutsideTimer, [stopOutsideTimer]);

  // Contestó "¡Ya voy!"
  useEffect(() => {
    const cur = outsideRef.current;
    if (!cur || (cur.status !== 'waiting' && cur.status !== 'timeout') || !partnerId) return;
    const answered = recentPokes.some(
      (p) => p.senderId === partnerId && p.message === OUTSIDE_ACK_MESSAGE && ms(p.createdAt) >= cur.startedAt - 5000,
    );
    if (!answered) return;
    stopOutsideTimer();
    setOutsideState({ ...cur, status: 'answered' });
    success();
  }, [recentPokes, partnerId, setOutsideState, stopOutsideTimer]);

  // Ella contesta: desde la ventana de la app o desde el botón de la notificación
  const answering = useRef(false);
  const answerOutside = useCallback(async () => {
    const { userDoc: me, partner: other, couple: c } = peopleRef.current;
    const pending = incomingOutsideRef.current;
    if (!me || !other || !c || answering.current) return;
    answering.current = true;
    try {
      await sendPoke({ coupleId: c.coupleId, sender: me, receiver: other, type: 'preset', message: OUTSIDE_ACK_MESSAGE });
      if (pending) dismissedOutside.current.add(pending.id);
      setIncomingOutside(null);
      stopAlarm();
      success();
    } finally {
      answering.current = false;
    }
  }, []);
  const incomingOutsideRef = useRef<Poke | null>(null);
  incomingOutsideRef.current = incomingOutside;

  const dismissOutside = useCallback(() => {
    const pending = incomingOutsideRef.current;
    if (pending) dismissedOutside.current.add(pending.id);
    setIncomingOutside(null);
  }, []);

  // Botón "¡Ya voy!" de la notificación (también si abrió la app con él)
  const handledResponses = useRef(new Set<string>());
  useEffect(() => {
    if (!uid || !linkedCoupleId) return undefined;
    const handle = (r: Notifications.NotificationResponse | null) => {
      if (!r || r.actionIdentifier !== ACTION_OUTSIDE_ACK) return;
      const id = r.notification.request.identifier;
      if (handledResponses.current.has(id)) return;
      handledResponses.current.add(id);
      // Solo si sigue siendo reciente (no contestar avisos de hace horas al abrir la app)
      if (Date.now() - r.notification.date > OUTSIDE_PENDING_MS) return;
      answerOutside().catch((e: Error) => console.warn('[Nosotros] ya voy:', e.message));
    };
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    Notifications.getLastNotificationResponseAsync().then(handle).catch(() => undefined);
    return () => sub.remove();
  }, [uid, linkedCoupleId, answerOutside]);

  // 7. No leídos
  const seenPokesAt = userDoc?.seenPokesAt;
  const seenPhotosAt = userDoc?.seenPhotosAt;
  useEffect(() => {
    // Primera vez con esta versión: todo lo anterior cuenta como visto
    if (!uid || !userDoc) return;
    if (userDoc.seenPokesAt === undefined) markSeen(uid, 'pokes').catch(() => undefined);
    if (userDoc.seenPhotosAt === undefined) markSeen(uid, 'photos').catch(() => undefined);
  }, [uid, userDoc]);

  const unreadPokes = useMemo(() => {
    if (!uid || seenPokesAt === undefined) return 0;
    return recentPokes.filter((p) => p.senderId !== uid && ms(p.createdAt) > ms(seenPokesAt)).length;
  }, [recentPokes, seenPokesAt, uid]);
  const unreadPhotos = useMemo(() => {
    if (!uid || seenPhotosAt === undefined) return 0;
    return recentPhotos.filter((p) => p.senderId !== uid && ms(p.createdAt) > ms(seenPhotosAt)).length;
  }, [recentPhotos, seenPhotosAt, uid]);

  // Número en el ícono de la app
  useEffect(() => {
    Notifications.setBadgeCountAsync(unreadPokes + unreadPhotos).catch(() => undefined);
  }, [unreadPokes, unreadPhotos]);

  const lastMark = useRef<Record<string, number>>({});
  const mark = useCallback(
    (what: 'pokes' | 'photos') => {
      if (!uid) return;
      const now = Date.now();
      if (now - (lastMark.current[what] ?? 0) < 10_000) return; // como mucho una escritura cada 10 s
      lastMark.current[what] = now;
      markSeen(uid, what).catch(() => undefined);
    },
    [uid],
  );
  const markPokesSeen = useCallback(() => mark('pokes'), [mark]);
  const markPhotosSeen = useCallback(() => mark('photos'), [mark]);

  const dismissIncomingPoke = useCallback(() => setIncomingPoke(null), []);
  const retryPending = useCallback(() => setPendingAttempt((n) => n + 1), []);

  const value = useMemo<CoupleContextValue>(
    () => ({
      couple,
      partner,
      pendingCode,
      pendingError,
      retryPending,
      loading: coupleLoading || (!!coupleId && !couple),
      recentPokes,
      incomingPoke,
      dismissIncomingPoke,
      activity,
      dismissActivity,
      notice: showActivity,
      unreadPokes,
      unreadPhotos,
      markPokesSeen,
      markPhotosSeen,
      upcomingEvents,
      outside,
      startOutside: () => void startOutside(),
      cancelOutside,
      incomingOutside,
      answerOutside,
      dismissOutside,
    }),
    [
      showActivity,
      outside,
      startOutside,
      cancelOutside,
      incomingOutside,
      answerOutside,
      dismissOutside,
      couple,
      partner,
      pendingCode,
      pendingError,
      retryPending,
      coupleLoading,
      coupleId,
      recentPokes,
      incomingPoke,
      dismissIncomingPoke,
      activity,
      dismissActivity,
      unreadPokes,
      unreadPhotos,
      markPokesSeen,
      markPhotosSeen,
      upcomingEvents,
    ],
  );

  return <CoupleContext.Provider value={value}>{children}</CoupleContext.Provider>;
}

export function useCouple(): CoupleContextValue {
  const ctx = useContext(CoupleContext);
  if (!ctx) throw new Error('useCouple debe usarse dentro de CoupleProvider');
  return ctx;
}
