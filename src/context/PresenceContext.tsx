import { openRoom } from '../services/roomLifetime';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from './AuthContext';
import { useCouple } from './CoupleContext';
import { useAppLock } from './AppLockContext';
import { supabase } from '../services/supabase';

/** Se guardan en este teléfono, separadas por usuario y pareja */
interface LocalPreferences {
  chatVisible: boolean;
  activity: boolean;
  animations: boolean;
  vibration: boolean;
  heart: boolean;
}

function useSession(uid: string, pair: string, peer: string) {
  const { locked } = useAppLock();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, []);
  const active = foreground && !locked && !!pair && !!uid && !!peer;
  const [connected, setConnected] = useState<ReturnType<typeof supabase.channel> | null>(null);
  const [online, setOnline] = useState(false);
  const [seen, setSeen] = useState(0);
  const [share, setShare] = useState(false);
  const [ready, setReady] = useState(false);
  const [saving, save] = useState(false);
  const [chatVisible, setChat] = useState(false);
  const [activity, setActivity] = useState(false);
  const [animations, setAnimations] = useState(true);
  const [vibration, setVibration] = useState(false);
  const [heart, setHeart] = useState(false);
  const key = 'nosotros.presence.' + uid + '.' + pair;
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(key)
      .then((raw) => {
        if (!live) return;
        const p = JSON.parse(raw || '{}');
        setChat(p.chatVisible !== false);
        setActivity(p.activity !== false);
        setAnimations(p.animations !== false);
        setVibration(p.vibration !== false);
        setHeart(p.heart !== false);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key]);
  async function local(next: Partial<LocalPreferences>) {
    const p = { chatVisible, activity, animations, vibration, heart, ...next };
    try {
      await AsyncStorage.setItem(key, JSON.stringify(p));
      setChat(p.chatVisible);
      setActivity(p.activity);
      setAnimations(p.animations);
      setVibration(p.vibration);
      setHeart(p.heart);
    } catch {
      Alert.alert('No se guardó la preferencia');
    }
  }
  async function toggle(enabled: boolean) {
    save(true);
    try {
      const { error } = await supabase.rpc('chat_presence_update', { pair, enabled });
      if (error) throw error;
      setShare(enabled);
    } catch {
      Alert.alert('No se guardó el cambio', 'Comprueba la conexión y vuelve a intentarlo.');
    } finally {
      save(false);
    }
  }
  useEffect(() => {
    if (!active) return;
    return openRoom('app:' + pair, () => {
      let live = true,
        version = 0,
        was = false;
      async function refresh() {
        const n = ++version;
        const { data, error } = await supabase
          .from('chat_presence')
          .select('user_id,seen_at')
          .eq('couple_id', pair);
        if (!live || version !== n || error) return;
        setReady(true);
        setShare(data.some((r) => r.user_id === uid && r.seen_at));
        setSeen(Date.parse(data.find((r) => r.user_id === peer)?.seen_at) || 0);
      }
      const channel = supabase
        .channel('app:' + pair, { config: { private: true, presence: { key: uid } } })
        .on('presence', { event: 'sync' }, () => {
          if (!live) return;
          const here = !!channel.presenceState()[peer]?.length;
          // Al irse, la última conexión que teníamos ya es vieja
          if (was && !here) void refresh();
          was = here;
          setOnline(here);
        })
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'chat_presence', filter: 'couple_id=eq.' + pair },
          () => void refresh(),
        )
        .subscribe((status) => {
          if (!live) return;
          if (status === 'SUBSCRIBED') {
            void refresh();
            setConnected(channel);
          } else {
            was = false;
            setOnline(false);
            setConnected(null);
            setReady(false);
          }
        });
      return () => {
        live = false;
        setOnline(false);
        setReady(false);
        setConnected(null);
        setSeen(0);
        return supabase.removeChannel(channel);
      };
    });
  }, [active, uid, pair, peer]);
  useEffect(() => {
    if (!active || !connected || !share || !ready) return;
    const beat = () =>
      void supabase.rpc('chat_presence_update', { pair }).then(
        () => {},
        () => {},
      );
    void connected.track({ online: true });
    beat();
    const timer = setInterval(beat, 180000);
    return () => {
      clearInterval(timer);
      beat();
      void connected.untrack();
    };
  }, [active, share, connected, ready, pair]);
  return { active, online, seen, share, ready, saving, toggle, chatVisible, activity, animations, vibration, heart, local };
}
const Context = createContext<ReturnType<typeof useSession> | null>(null);
function Session({
  uid,
  pair,
  peer,
  children,
}: {
  uid: string;
  pair: string;
  peer: string;
  children: React.ReactNode;
}) {
  const session = useSession(uid, pair, peer);
  return <Context.Provider value={session}>{children}</Context.Provider>;
}
export function PresenceProvider({ children }: { children: React.ReactNode }) {
  const { userDoc } = useAuth();
  const uid = userDoc?.uid || '';
  const { couple } = useCouple();
  const pair = couple?.coupleId || '';
  const peer = (couple?.user1Id === uid ? couple?.user2Id : couple?.user1Id) || '';
  return (
    <Session key={uid + pair + peer} uid={uid} pair={pair} peer={peer}>
      {children}
    </Session>
  );
}
export const usePresence = () => useContext(Context)!;
