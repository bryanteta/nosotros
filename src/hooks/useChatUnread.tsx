import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { subscribeUnread } from '../services/chat';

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
