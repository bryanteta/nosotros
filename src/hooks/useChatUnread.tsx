import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { subscribeUnread } from '../services/chat';
import { openCache } from '../services/fileCache';
import { clearLocalChat } from '../services/localData';
import { keepCopy } from '../services/mediaCopy';

const ChatUnreadContext = createContext<number>(0);

/**
 * Mantiene el contador de mensajes sin leer (y confirma "entregado") mientras
 * la app está abierta, en cualquier pantalla.
 */
export function ChatUnreadProvider({ children }: { children: React.ReactNode }) {
  const { userDoc } = useAuth();
  const uid = userDoc?.uid ?? null;
  const coupleId = userDoc?.coupleId ?? null;
  const [count, setCount] = useState(0);
  const unlinked = !!uid && !coupleId;

  useEffect(() => {
    if (uid && coupleId) void openCache(uid, coupleId);
    // También cuando fue la otra persona quien se desvinculó
    else if (unlinked) void clearLocalChat();
  }, [uid, coupleId, unlinked]);

  useEffect(() => (uid && coupleId ? keepCopy() : undefined), [uid, coupleId]);

  useEffect(() => {
    setCount(0);
    if (!uid || !coupleId) return;
    return subscribeUnread(coupleId, uid, setCount);
  }, [uid, coupleId]);

  return <ChatUnreadContext.Provider value={count}>{children}</ChatUnreadContext.Provider>;
}

export function useChatUnread(): number {
  return useContext(ChatUnreadContext);
}
