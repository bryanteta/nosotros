import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { StatusReply } from '../constants/status';
import { sendPoke } from '../services/db';
import { clearStatus, saveStatus, type StatusDraft, watchStatuses } from '../services/status';
import { type CoupleStatus, nextExpiry } from '../services/statusLogic';
import { firstName } from '../utils/format';
import { useAuth } from './AuthContext';
import { useCouple } from './CoupleContext';
import { usePresence } from './PresenceContext';

interface StatusValue {
  mine: CoupleStatus | null;
  partner: CoupleStatus | null;
  save: (draft: StatusDraft) => Promise<void>;
  clear: () => Promise<void>;
  /** Responde con un toque. Solo se llama al pulsar el botón. */
  reply: (status: CoupleStatus, r: Extract<StatusReply, { kind: 'poke' }>) => Promise<void>;
  /** rev del estado que ya respondí en esta sesión */
  answered: number | null;
}

const Context = createContext<StatusValue | null>(null);
const NONE: CoupleStatus[] = [];

/** Estados temporales de los dos. Solo conectado con la app abierta y desbloqueada. */
export function StatusProvider({ children }: { children: React.ReactNode }) {
  const { userDoc } = useAuth();
  const { couple, partner: person, notice } = useCouple();
  const { active } = usePresence();
  const uid = userDoc?.uid ?? '';
  const pair = couple?.coupleId ?? '';
  const [list, setList] = useState<CoupleStatus[]>(NONE);
  const [answered, setAnswered] = useState<number | null>(null);
  const refresh = useRef<() => Promise<void>>(async () => undefined);
  const lastRev = useRef<number | null>(null);

  useEffect(() => {
    lastRev.current = null;
    setAnswered(null);
    setList(NONE);
  }, [uid, pair]);

  const name = useRef('');
  name.current = firstName(person?.displayName);
  useEffect(() => {
    if (!active || !pair) return undefined;
    // Lo que cambió con la app cerrada ya se ve en pantalla (o llegó como notificación)
    let first = true;
    const watch = watchStatuses(pair, (next) => {
      setList(next);
      const other = next.find((s) => s.userId !== uid);
      if (!first && other?.announce && other.rev !== lastRev.current)
        notice({ emoji: other.emoji, title: `${name.current} compartió cómo está`, body: other.text });
      if (other) lastRev.current = other.rev;
      first = false;
    });
    refresh.current = watch.refresh;
    return () => {
      refresh.current = async () => undefined;
      watch.stop();
    };
  }, [active, pair, uid, notice]);

  // Un solo temporizador para el vencimiento más cercano
  useEffect(() => {
    const wait = nextExpiry(list, Date.now());
    if (wait === null) return undefined;
    const t = setTimeout(() => {
      const now = Date.now() + 50;
      setList((l) => l.filter((s) => s.until === null || s.until > now));
      void refresh.current();
    }, wait);
    return () => clearTimeout(t);
  }, [list]);

  const save = useCallback(async (draft: StatusDraft) => {
    await saveStatus(draft);
    await refresh.current();
  }, []);
  const clear = useCallback(async () => {
    await clearStatus();
    setList((l) => l.filter((s) => s.userId !== uid));
    await refresh.current();
  }, [uid]);

  const people = useRef({ userDoc, person, pair });
  people.current = { userDoc, person, pair };
  const sending = useRef(false);
  const reply = useCallback<StatusValue['reply']>(async (status, r) => {
    const { userDoc: me, person: other, pair: coupleId } = people.current;
    if (!me || !other || !coupleId || sending.current) return;
    sending.current = true;
    try {
      await sendPoke({ coupleId, sender: me, receiver: other, type: 'preset', message: r.message });
      setAnswered(status.rev);
    } finally {
      sending.current = false;
    }
  }, []);

  const value = useMemo<StatusValue>(
    () => ({
      mine: list.find((s) => s.userId === uid) ?? null,
      partner: list.find((s) => s.userId !== uid) ?? null,
      save,
      clear,
      reply,
      answered,
    }),
    [list, uid, save, clear, reply, answered],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useStatus = () => useContext(Context)!;
