/**
 * Estado completo de la conversación: mensajes (caché + servidor + cola local),
 * tiempo real, paginación, reconexión, reacciones, favoritos, entregado/leído.
 */
import { coalesce } from '../services/coalesce';
import { retryDelay } from '../services/backoff';
import { forgetMedia } from '../services/mediaFiles';
import { onBackOnline } from '../services/network';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  ChatRejectedError,
  deleteForBoth,
  editMessage,
  fetchChangedSince,serverTime,
  fetchFavoriteIds,
  fetchHiddenIds,
  fetchMyReadAt,
  fetchPage,
  fetchReactions,
  fetchReadStates,
  hideForMe,
  insertMessage,
  markChat,
  setFavorite,
  setReaction,
  subscribeChat,
} from '../services/chat';
import { markFresh } from '../services/freshMessages';
import { sweepUploads, uploads } from '../services/uploads';
import { friendly } from '../utils/errors';
import { joinFirstPage, mergeMessages, mergeReactions, newClientId, nextToSend, outboxToMessage, validateBody, withinLoaded } from '../services/chatLogic';
import { loadCachedMessages, loadOutbox, saveCachedMessages, saveOutbox } from '../services/chatStorage';
import type { ChatMessage, ChatOutboxItem, ChatReactionsMap, ChatReadState, UploadSpec } from '../types/chat';
import { CHAT_PAGE_SIZE } from '../types/chat';

const MAX_AUTO_ATTEMPTS = 8;
/** Al saltar a un mensaje viejo se piden bloques grandes: 5.000 mensajes son 13 consultas */
const JUMP_PAGE = 400;
const JUMP_MAX = 40;

const stalled = (clientId: string) => uploads.state(clientId)?.stage === 'failed';

export type ChatConnection = 'connecting' | 'online' | 'offline';

export function useChat(params: { coupleId: string; uid: string; partnerId: string | null; focused: boolean; readThrough:number }) {
  const { coupleId, uid, partnerId, focused,readThrough } = params;

  const [serverMessages, setServerMessages] = useState<ChatMessage[]>([]);
  const [outbox, setOutbox] = useState<ChatOutboxItem[]>([]);
  const [sendingIds, setSendingIds] = useState<Set<string>>(new Set());
  const [reactions, setReactions] = useState<ChatReactionsMap>({});
  const [readStates, setReadStates] = useState<Record<string, ChatReadState>>({});
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ChatConnection>('connecting');
  /** Marca de leído que tenía al abrir (para el separador "mensajes nuevos") */
  const [openedReadAt, setOpenedReadAt] = useState<number | null>(null);

  const alive = useRef(true);
  const serverRef = useRef<ChatMessage[]>([]);
  serverRef.current = serverMessages;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  /** Páginas viejas pidiéndose: mientras tanto no se suelta historial */
  const paging = useRef(0);
  const outboxRef = useRef<ChatOutboxItem[]>([]);
  const outboxLoaded = useRef(false);
  const lastSyncAt = useRef(0);
  const flushing = useRef(false);
  const failures = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const retryLater = useRef<() => void>(() => undefined);

  // ─── Carga inicial: primero la copia local, luego el servidor ─────────────
  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    (async () => {
      const [cached, queued] = await Promise.all([loadCachedMessages(uid, coupleId), loadOutbox(uid, coupleId)]);
      if (cancelled) return;
      if (cached.length && !lastSyncAt.current) {
        setServerMessages(prev=>mergeMessages(cached,prev));
        setLoadingInitial(false);
      }
      outboxRef.current = queued;
      outboxLoaded.current = true;
      setOutbox(queued);
      void sweepUploads(queued.map((o) => o.clientId));
      for (const o of queued) if (o.upload && !o.media && !o.failed) uploads.start(o);
      if (queued.length) flushRef.current();
    })();
    return () => {
      cancelled = true;
      alive.current = false;
    };
  }, [uid, coupleId]);

  const flushRef = useRef<() => void>(() => undefined);
  const updateOutbox = useCallback(
    (fn: (prev: ChatOutboxItem[]) => ChatOutboxItem[]) => {
      const next = fn(outboxRef.current);
      outboxRef.current = next;
      setOutbox(next);
      void saveOutbox(uid, coupleId, next);
    },
    [uid, coupleId],
  );

  const addServer = useCallback((incoming: ChatMessage[], page = false) => {
    if (!incoming.length) return;
    setServerMessages((prev) => mergeMessages(prev, page ? incoming : withinLoaded(prev, incoming, hasMoreRef.current)));
    for (const m of incoming) if (m.deletedAt) forgetMedia(m.clientId);
    // Lo confirmado sale de la cola
    const confirmed = new Set(incoming.filter((m) => m.senderId === uid).map((m) => m.clientId));
    const done = outboxRef.current.filter((o) => confirmed.has(o.clientId));
    if (done.length) {
      done.forEach((o) => o.upload && uploads.drop(o));
      updateOutbox((prev) => prev.filter((o) => !confirmed.has(o.clientId)));
    }
  }, [uid, updateOutbox]);

  const loadReactionsFor = useCallback(
    async (msgs: ChatMessage[]) => {
      try {
        const map = await fetchReactions(coupleId, msgs.map((m) => m.id));
        if (!alive.current) return;
        setReactions((prev) => mergeReactions(prev, msgs.map((m) => m.id), map));
      } catch (e) {
        console.warn('[Nosotros] reacciones:', (e as Error).message);
      }
    },
    [coupleId],
  );

  /** Sincroniza: primera página o lo cambiado desde la última vez. */
  const synchronize = useCallback(async () => {
    try {
      const startedAt = await serverTime();
      let msgs: ChatMessage[];
      if (!lastSyncAt.current || !startedAt) {
        msgs = await fetchPage(coupleId);
        if (!alive.current) return;
        // La primera página reemplaza la caché (podría tener mensajes borrados)
        setServerMessages((prev) => joinFirstPage(prev, msgs, CHAT_PAGE_SIZE));
        setHasMore(msgs.length >= CHAT_PAGE_SIZE);
        const [states, hid, fav, myRead] = await Promise.all([
          fetchReadStates(coupleId),
          fetchHiddenIds(uid),
          fetchFavoriteIds(uid),
          fetchMyReadAt(),
        ]);
        if (!alive.current) return;
        const map: Record<string, ChatReadState> = {};
        for (const s of states) map[s.userId] = s;
        setReadStates(map);
        setOpenedReadAt((v) => v ?? Math.max(myRead ?? 0, map[uid]?.lastReadAt ?? 0));
        setHidden(hid);
        setFavorites(fav);
      } else {
        msgs = await fetchChangedSince(coupleId, lastSyncAt.current,startedAt);
        if (!alive.current) return;
        const states = await fetchReadStates(coupleId);
        if (!alive.current) return;
        setReadStates((prev) => {
          const next = { ...prev };
          for (const s of states) next[s.userId] = s;
          return next;
        });
      }
      addServer(msgs);
      lastSyncAt.current = startedAt;
      // Si aún queda algo por enviar, la espera sigue creciendo hasta que salga
      if (!outboxRef.current.some((o) => !o.failed)) failures.current = 0;
      setConnection("online");
      setError(null);
      setLoadingInitial(false);
      void loadReactionsFor(msgs.length ? msgs : serverRef.current.slice(0, CHAT_PAGE_SIZE));
    } catch (e) {
      if (!alive.current) return;
      setLoadingInitial(false);
      setError(serverRef.current.length ? null : friendly(e, 'No se pudo cargar la conversación. Inténtalo otra vez.'));
      setConnection('offline');
      retryLater.current();
    }
  }, [coupleId, uid, addServer, loadReactionsFor]);

  // ─── Cola de salida ───────────────────────────────────────────────────────
  const sync=useMemo(()=>coalesce(synchronize),[synchronize]);

  const flush = useCallback(async () => {
    if (flushing.current || !outboxLoaded.current) return;
    flushing.current = true;
    try {
      // En orden: así la pareja los recibe en el mismo orden en que se escribieron. Se vuelve a mirar la
      // cola en cada vuelta: lo escrito mientras se enviaba el anterior antes se quedaba esperando.
      const tried = new Set<string>();
      const next = () => nextToSend(outboxRef.current, tried, stalled);
      for (let item = next(); item && alive.current; item = next()) {
        const { clientId } = item;
        tried.add(clientId);
        setSendingIds((s) => (s.has(clientId) ? s : new Set(s).add(clientId)));
        try {
          const saved = await insertMessage(item);
          addServer([saved]);
          failures.current = 0;
          setConnection('online');
        } catch (e) {
          const rejected = e instanceof ChatRejectedError;
          const attempts = item.attempts + 1;
          updateOutbox((prev) =>
            prev.map((o) =>
              o.clientId === clientId
                ? { ...o, attempts, error: friendly(e), failed: rejected || attempts >= MAX_AUTO_ATTEMPTS }
                : o,
            ),
          );
          if (!rejected) {
            setConnection('offline');
            retryLater.current();
            break; // sin red: los siguientes también fallarían
          }
        } finally {
          setSendingIds((s) => {
            const n = new Set(s);
            n.delete(clientId);
            return n;
          });
        }
      }
    } finally {
      flushing.current = false;
    }
  }, [addServer, updateOutbox]);

  flushRef.current = () => void flush();

  // Las subidas siguen aunque se cierre esta pantalla; aquí solo se recogen sus resultados
  useEffect(() => {
    uploads.setOwner({
      done: (clientId, media) => {
        // Antes de leer la cola guardada no se toca: start() lo volverá a entregar
        if (!outboxLoaded.current) return;
        updateOutbox((prev) => prev.map((o) => (o.clientId === clientId ? { ...o, media, error: undefined } : o)));
        void flush();
      },
      rejected: (clientId, message) => {
        if (outboxLoaded.current)
          updateOutbox((prev) => prev.map((o) => (o.clientId === clientId ? { ...o, failed: true, error: message } : o)));
      },
    });
    // Si una foto del grupo se rinde, las que ya subieron dejan de esperarla
    const unwatch = uploads.subscribe(() => {
      const batch = nextToSend(outboxRef.current, new Set(), stalled)?.upload?.batch;
      if (batch && outboxRef.current.some((o) => o.upload?.batch === batch && stalled(o.clientId))) void flush();
    });
    return () => {
      unwatch();
      uploads.setOwner(null);
    };
  }, [updateOutbox, flush]);

  // ─── Tiempo real (una sola suscripción por pantalla abierta) ──────────────
  useEffect(() => {
    const unsub = subscribeChat(coupleId, {
      onMessage: (m) => {
        if (m.senderId !== uid && !m.deletedAt && Date.now() - m.createdAt < 60_000 && !serverRef.current.some((x) => x.id === m.id))
          markFresh(m.clientId);
        addServer([m]);
      },
      onReaction: (messageId, userId, emoji) =>
        setReactions((prev) => {
          const forMsg = { ...(prev[messageId] ?? {}) };
          if (emoji) forMsg[userId] = emoji;
          else delete forMsg[userId];
          return { ...prev, [messageId]: forMsg };
        }),
      // La mía cambia con cada lectura y no se muestra; la de mi pareja solo si dice algo nuevo
      onReadState: (s) =>
        s.userId !== uid &&
        setReadStates((prev) => {
          const old = prev[s.userId];
          return old && old.lastReadAt === s.lastReadAt && old.lastDeliveredAt === s.lastDeliveredAt ? prev : { ...prev, [s.userId]: s };
        }),
      onConnected: () => {
        setConnection('online');
        void sync().then(flush);
      },
      onDisconnected: () => setConnection('offline'),
    });
    return unsub;
  }, [coupleId, uid, addServer, sync, flush]);

  // Reintentos: solo si algo falló, cada vez más espaciados y nunca en segundo plano.
  // Al volver a la app o recuperar la red se intenta enseguida y la espera empieza de nuevo.
  useEffect(() => {
    const now = () => {
      clearTimeout(retryTimer.current);
      failures.current = 0;
      uploads.wake();
      void sync().then(flush);
    };
    retryLater.current = () => {
      if (AppState.currentState !== 'active') return;
      failures.current += 1;
      clearTimeout(retryTimer.current);
      retryTimer.current = setTimeout(() => void sync().then(flush), retryDelay(failures.current));
    };
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') now();
      else clearTimeout(retryTimer.current);
    });
    const offOnline = onBackOnline(() => AppState.currentState === 'active' && now());
    return () => {
      sub.remove();
      offOnline();
      clearTimeout(retryTimer.current);
      retryLater.current = () => undefined;
    };
  }, [sync, flush]);

  // Guarda la copia local (con pausa para no escribir en cada mensaje)
  useEffect(() => {
    if (loadingInitial) return;
    const t = setTimeout(() => void saveCachedMessages(uid, coupleId, serverMessages), 800);
    return () => clearTimeout(t);
  }, [serverMessages, loadingInitial, uid, coupleId]);

  // ─── Leído / "tengo el chat abierto" ──────────────────────────────────────
  const visibleRead=useRef(0);
  visibleRead.current=readThrough;
  useEffect(()=>{
    if(!focused)return;
    const beat=()=>{
      if(AppState.currentState==='active')void markChat(null,visibleRead.current||null,60).catch(()=>{});
    };
    beat();
    const t=setInterval(beat,45000);
    return ()=>clearInterval(t);
  },[focused,connection]);
  useEffect(()=>{
    if(!focused||!readThrough)return;
    const t=setTimeout(()=>{
      if(AppState.currentState==='active')void markChat(null,readThrough).catch(()=>{});
    },150);
    return ()=>clearTimeout(t);
  },[focused,readThrough]);
  useEffect(() => {
    if (!focused) return;
    return () => {
      // Al salir del chat vuelven las notificaciones
      void markChat(null, null, 0).catch(() => undefined);
    };
  }, [focused]);

  useEffect(()=>{
    const deadline=serverMessages.reduce((soon,m)=>Math.min(soon,m.expiresAt??Infinity),Infinity);
    if(!Number.isFinite(deadline))return;
    const prune=()=>{
      const now=Date.now();
      const gone=serverRef.current.filter(m=>m.expiresAt&&m.expiresAt<=now);
      if(!gone.length)return;
      gone.forEach(m=>forgetMedia(m.clientId));
      setServerMessages(prev=>prev.filter(m=>!m.expiresAt||m.expiresAt>now));
    };
    const timer=setTimeout(prune,Math.min(2147483647,Math.max(0,deadline-Date.now())));
    const sub=AppState.addEventListener('change',state=>{if(state==='active')prune();});
    return ()=>{clearTimeout(timer);sub.remove();};
  },[serverMessages]);

  // ─── Lista visible ────────────────────────────────────────────────────────
  const messages = useMemo(() => {
    const local = outbox.map((o) => outboxToMessage(o, sendingIds.has(o.clientId)));
    const all = mergeMessages(serverMessages, local);
    return hidden.size ? all.filter((m) => !hidden.has(m.id)) : all;
  }, [serverMessages, outbox, sendingIds, hidden]);

  const byId = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    for (const m of serverMessages) map.set(m.id, m);
    return map;
  }, [serverMessages]);

  // ─── Acciones ─────────────────────────────────────────────────────────────
  const send = useCallback(
    (raw: string, replyToId: string | null, attachment?: {clientId: string; media: import('../services/chatMedia').Media}, sticker?: string): string | null => {
      const { body, error: invalid } = validateBody(raw);
      if (invalid) return invalid;
      const item: ChatOutboxItem = {
        clientId: attachment?.clientId ?? newClientId(),
        sticker,
        media: attachment?.media,
        coupleId,
        senderId: uid,
        body,
        replyToId: replyToId && !replyToId.startsWith('local:') ? replyToId : null,
        createdAt: Date.now(),
        attempts: 0,
      };
      markFresh(item.clientId);
      updateOutbox((prev) => [...prev, item]);
      setTimeout(() => void flush(), 0);
      return null;
    },
    [coupleId, uid, updateOutbox, flush],
  );

  /** Fotos y videos: aparecen enseguida en el chat y suben por su cuenta */
  const sendFiles = useCallback(
    (files: { body: string; upload: UploadSpec }[], replyToId: string | null) => {
      const now = Date.now();
      const items = files.map(({ body, upload }, i): ChatOutboxItem => ({
        clientId: newClientId(),
        coupleId,
        senderId: uid,
        body,
        upload,
        replyToId: i === 0 && replyToId && !replyToId.startsWith('local:') ? replyToId : null,
        createdAt: now + i,
        attempts: 0,
      }));
      items.forEach((o) => markFresh(o.clientId));
      updateOutbox((prev) => [...prev, ...items]);
      items.forEach((o) => uploads.start(o));
    },
    [coupleId, uid, updateOutbox],
  );

  const retry = useCallback(
    (clientId: string) => {
      const item = outboxRef.current.find((o) => o.clientId === clientId);
      if (!item) return;
      // Si el servidor rechazó un archivo ya subido (pasaron horas), se sube otra vez
      const again = !!item.upload && (!item.media || !!item.failed);
      const next = { ...item, failed: false, attempts: 0, error: undefined, media: again ? undefined : item.media };
      updateOutbox((prev) => prev.map((o) => (o.clientId === clientId ? next : o)));
      if (again) return uploads.retry(next);
      setTimeout(() => void flush(), 0);
    },
    [updateOutbox, flush],
  );

  const discard = useCallback(
    (clientId: string) => {
      const item = outboxRef.current.find((o) => o.clientId === clientId);
      if (item?.upload) uploads.drop(item);
      updateOutbox((prev) => prev.filter((o) => o.clientId !== clientId));
    },
    [updateOutbox],
  );

  const loadOlder = useCallback(async (): Promise<ChatMessage[]> => {
    if (loadingOlder || !hasMore) return [];
    const oldest = [...serverRef.current].reverse().find((m) => !m.id.startsWith('local:'));
    if (!oldest) return [];
    setLoadingOlder(true);
    paging.current += 1;
    try {
      const page = await fetchPage(coupleId, oldest);
      if (!alive.current) return [];
      addServer(page, true);
      setHasMore(page.length >= CHAT_PAGE_SIZE);
      void loadReactionsFor(page);
      return page;
    } catch {
      return [];
    } finally {
      paging.current -= 1;
      if (alive.current) setLoadingOlder(false);
    }
  }, [coupleId, loadingOlder, hasMore, addServer, loadReactionsFor]);

  /** Carga lo que falte hasta encontrar un mensaje. Se pinta una sola vez, al final. */
  const ensureLoaded = useCallback(
    async (id: string): Promise<'ready' | 'missing' | 'offline' | 'left'> => {
      if (serverRef.current.some((m) => m.id === id)) return 'ready';
      const found: ChatMessage[] = [];
      paging.current += 1;
      let oldest = serverRef.current[serverRef.current.length - 1];
      let result: 'ready' | 'missing' | 'offline' = 'missing';
      for (let i = 0; i < JUMP_MAX && oldest; i += 1) {
        let page: ChatMessage[];
        try {
          page = await fetchPage(coupleId, oldest, JUMP_PAGE);
        } catch {
          result = 'offline';
          break;
        }
        if (!alive.current) {
          paging.current -= 1;
          return 'left';
        }
        found.push(...page);
        if (page.some((m) => m.id === id)) result = 'ready';
        if (page.length < JUMP_PAGE) setHasMore(false);
        if (result === 'ready' || page.length < JUMP_PAGE) break;
        oldest = page[page.length - 1];
      }
      paging.current -= 1;
      if (found.length) {
        addServer(found, true);
        void loadReactionsFor(found);
      }
      return result;
    },
    [coupleId, addServer, loadReactionsFor],
  );

  /** Suelta el historial viejo del teléfono (sigue en el servidor y vuelve al subir) */
  const trim = useCallback((keep: number) => {
    if (paging.current || serverRef.current.length <= keep) return;
    serverRef.current = serverRef.current.slice(0, keep);
    setServerMessages((prev) => (prev.length > keep ? prev.slice(0, keep) : prev));
    setHasMore(true);
  }, []);

  const react = useCallback(
    async (messageId: string, emoji: string) => {
      const mine = reactions[messageId]?.[uid];
      const next = mine === emoji ? null : emoji;
      setReactions((prev) => {
        const forMsg = { ...(prev[messageId] ?? {}) };
        if (next) forMsg[uid] = next;
        else delete forMsg[uid];
        return { ...prev, [messageId]: forMsg };
      });
      try {
        await setReaction(coupleId, uid, messageId, next);
      } catch (e) {
        // Vuelve atrás si el servidor no la aceptó
        setReactions((prev) => {
          const forMsg = { ...(prev[messageId] ?? {}) };
          if (mine) forMsg[uid] = mine;
          else delete forMsg[uid];
          return { ...prev, [messageId]: forMsg };
        });
        throw e;
      }
    },
    [coupleId, uid, reactions],
  );

  const edit = useCallback(async (id: string, raw: string) => {
    const { body, error: invalid } = validateBody(raw);
    if (invalid) throw new Error(invalid);
    await editMessage(id, body);
    // El cambio llega también por tiempo real; esto lo muestra al instante
    setServerMessages((prev) => prev.map((m) => (m.id === id ? { ...m, body, editedAt: Date.now() } : m)));
  }, []);

  const removeForBoth = useCallback(async (id: string) => {
    await deleteForBoth(id);
    const gone = serverRef.current.find((m) => m.id === id);
    if (gone) forgetMedia(gone.clientId);
    setServerMessages((prev) => prev.map((m) => (m.id === id ? { ...m, body: null, media: undefined, deletedAt: Date.now() } : m)));
    setReactions((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const removeForMe = useCallback(
    async (id: string) => {
      setHidden((prev) => new Set(prev).add(id));
      try {
        await hideForMe(uid, id);
        const gone = serverRef.current.find((m) => m.id === id);
        if (gone) forgetMedia(gone.clientId);
      } catch (e) {
        setHidden((prev) => {
          const n = new Set(prev);
          n.delete(id);
          return n;
        });
        throw e;
      }
    },
    [uid],
  );

  const toggleFavorite = useCallback(
    async (id: string) => {
      const on = !favorites.has(id);
      const apply = (value: boolean) =>
        setFavorites((prev) => {
          const n = new Set(prev);
          if (value) n.add(id);
          else n.delete(id);
          return n;
        });
      apply(on);
      try {
        await setFavorite(uid, id, on);
      } catch (e) {
        apply(!on);
        throw e;
      }
    },
    [uid, favorites],
  );

  const pendingCount = outbox.filter((o) => !o.failed).length;
  /** Para avisar "enviando una foto…". Lo de una sola vez no se anuncia */
  const uploading = outbox.find((o) => o.upload && !o.media && !o.failed && !o.upload.once)?.upload?.type ?? null;

  return {
    messages,
    byId,
    reactions,
    partnerState: partnerId ? readStates[partnerId] ?? null : null,
    openedReadAt,
    favorites,
    hidden,
    loadingInitial,
    loadingOlder,
    hasMore,
    error,
    connection,
    pendingCount,
    uploading,
    send,
    sendFiles,
    retry,
    discard,
    loadOlder,
    ensureLoaded,
    trim,
    react,
    edit,
    removeForBoth,
    removeForMe,
    toggleFavorite,
    reload: sync,
  };
}
