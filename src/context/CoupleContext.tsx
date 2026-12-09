import type { Unsubscribe } from 'firebase/firestore';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  claimCouple,
  clearCoupleId,
  getOrCreatePendingCouple,
  subscribeCouple,
  subscribeNewDocs,
  subscribePokes,
  subscribeUser,
} from '../services/firebase';
import type { CalendarEvent, CoupleDoc, InstantPhoto, Poke, UserDoc } from '../types';
import { CATEGORIES } from '../constants/categories';
import { getMood } from '../constants/moods';
import { firstName } from '../utils/format';
import { ARRIVED_MESSAGE } from '../constants/pokes';
import { arrivedAlert, receivedPoke, strongBuzz } from '../utils/haptics';

/** Aviso en la app por algo que hizo la pareja (ánimo, foto, calendario, avatar). */
export interface Activity {
  id: string;
  emoji: string;
  title: string;
  body: string;
}
import { useAuth } from './AuthContext';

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
}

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
        if (!c) {
          // La pareja se desvinculó: liberamos nuestro perfil también
          setCouple(null);
          clearCoupleId(uid).catch(() => undefined);
          return;
        }
        setCouple(c);
      },
      () => {
        setCoupleLoading(false);
        setCouple(null);
        clearCoupleId(uid).catch(() => undefined);
      },
    );
  }, [uid, coupleId]);

  // 2. Código pendiente: esperamos en tiempo real a que la pareja lo use
  useEffect(() => {
    if (!uid || coupleId) {
      setPendingCode(null);
      return undefined;
    }
    let cancelled = false;
    let unsub: Unsubscribe | undefined;
    setPendingError(null);
    getOrCreatePendingCouple(uid)
      .then((pendingId) => {
        if (cancelled) return;
        unsub = subscribeCouple(pendingId, (c) => {
          if (!c) return;
          setPendingCode(c.inviteCode);
          if (c.user2Id && c.user1Id === uid) {
            claimCouple(uid, c.coupleId).catch((e: Error) => setPendingError(e.message));
          }
        });
      })
      .catch((e: Error) => {
        if (!cancelled) setPendingError(e.message);
      });
    return () => {
      cancelled = true;
      unsub?.();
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
      if (isInitial) return;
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
    }),
    [couple, partner, pendingCode, pendingError, retryPending, coupleLoading, coupleId, recentPokes, incomingPoke, dismissIncomingPoke, activity, dismissActivity],
  );

  return <CoupleContext.Provider value={value}>{children}</CoupleContext.Provider>;
}

export function useCouple(): CoupleContextValue {
  const ctx = useContext(CoupleContext);
  if (!ctx) throw new Error('useCouple debe usarse dentro de CoupleProvider');
  return ctx;
}
