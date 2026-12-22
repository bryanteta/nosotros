import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { fetchGallery, fetchHiddenIds, subscribeChat, type GalleryKind } from '../services/chat';
import { mergeMessages } from '../services/chatLogic';
import { belongs, buildGallery } from '../services/galleryLogic';
import { forgetMedia } from '../services/mediaFiles';
import type { ChatMessage } from '../types/chat';
import { friendly } from '../utils/errors';

const PAGE = 45;
/** Si una página queda casi vacía (enlaces falsos, ocultos) se pide la siguiente sin esperar otro gesto */
const ENOUGH = 12;

export function useGallery(coupleId: string, uid: string, kind: GalleryKind, columns: number) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hidden, setHidden] = useState<ReadonlySet<string> | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const turn = useRef(0);
  const busy = useRef(false);
  const state = useRef({ last: null as number | null, more: true, hidden: null as ReadonlySet<string> | null });

  const load = useCallback(
    async (reset: boolean) => {
      if (!reset && (busy.current || !state.current.more)) return;
      if (reset) {
        turn.current += 1;
        state.current = { last: null, more: true, hidden: null };
        setMessages([]);
        setMore(true);
      }
      const mine = turn.current;
      busy.current = true;
      setLoading(true);
      setError(null);
      try {
        // Sin la lista de ocultos no se muestra nada: podría aparecer algo que se eliminó "para mí"
        if (!state.current.hidden) {
          const ids = await fetchHiddenIds(uid);
          if (mine !== turn.current) return;
          state.current.hidden = ids;
          setHidden(ids);
        }
        let shown = 0;
        while (state.current.more && shown < ENOUGH) {
          const page = await fetchGallery(coupleId, kind, state.current.last, PAGE);
          if (mine !== turn.current) return;
          state.current.more = page.length === PAGE;
          state.current.last = page[page.length - 1]?.createdAt ?? state.current.last;
          shown += page.filter((m) => belongs(m, kind, state.current.hidden!, Date.now())).length;
          setMessages((prev) => mergeMessages(prev, page));
          setMore(state.current.more);
        }
      } catch (e) {
        if (mine === turn.current) setError(friendly(e));
      } finally {
        if (mine === turn.current) {
          busy.current = false;
          setLoading(false);
        }
      }
    },
    [coupleId, uid, kind],
  );
  useEffect(() => {
    void load(true);
    return () => {
      turn.current += 1;
    };
  }, [load]);

  // Lo que se elimina, edita o llega mientras se mira
  useEffect(
    () =>
      subscribeChat(coupleId, {
        onMessage: (m) =>
          setMessages((prev) => {
            const known = prev.some((x) => x.id === m.id);
            if (!known && !belongs(m, kind, state.current.hidden ?? new Set(), Date.now())) return prev;
            return mergeMessages(prev, [m]);
          }),
      }),
    [coupleId, kind],
  );

  // Los temporales desaparecen a su hora, también del teléfono
  useEffect(() => {
    const next = messages.reduce((soon, m) => Math.min(soon, m.expiresAt ?? Infinity), Infinity);
    if (!Number.isFinite(next)) return;
    const prune = () => {
      const at = Date.now();
      setNow(at);
      messages.forEach((m) => m.expiresAt && m.expiresAt <= at && forgetMedia(m.clientId));
      setMessages((prev) => (prev.some((m) => m.expiresAt && m.expiresAt <= at) ? prev.filter((m) => !m.expiresAt || m.expiresAt > at) : prev));
    };
    const t = setTimeout(prune, Math.min(2147483647, Math.max(0, next - Date.now()) + 50));
    const sub = AppState.addEventListener('change', (s) => s === 'active' && prune());
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [messages]);

  const rows = useMemo(
    () => (hidden ? buildGallery(messages, kind, hidden, columns, now) : []),
    [messages, hidden, kind, columns, now],
  );
  return { rows, loading, more, error, loadMore: () => void load(false), reload: () => void load(true) };
}
