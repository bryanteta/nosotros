import React, { useEffect, useState, useRef } from 'react';
import { AppState, Keyboard, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { levels, sharedCard, type Spark } from '../../services/chispa';
import type { ChatRoom } from '../../services/chat';
import { BottomSheet } from '../BottomSheet';
import { Button, Txt } from '../ui';
import { useTheme } from '../../context/ThemeContext';

export function Chispa({
  room,
  peer,
  here,
  onOpen,
  asked,
  onAsked,
}: {
  room: React.RefObject<ChatRoom | null>;
  peer: Spark | null;
  here: boolean;
  /** Avisa al chat para no mostrar otras cosas encima de la partida */
  onOpen: (open: boolean) => void;
  /** Se pidió desde otro sitio (al tocar "Abrir Chispa" en un estado) */
  asked: boolean;
  onAsked: () => void;
}) {
  const { colors } = useTheme();
  const [visible, show] = useState(false);
  useEffect(() => {
    onOpen(visible);
    return () => onOpen(false);
  }, [visible, onOpen]);
  useEffect(() => {
    if (!asked) return;
    onAsked();
    ignore(null);
    show(true);
  }, [asked, onAsked]);
  const [level, pick] = useState(0);
  const [me, setMe] = useState<Spark | null>(null);
  const [mode, setMode] = useState<'online' | 'pass' | 'together'>('online');
  const [first, setFirst] = useState<Spark | null>(null);
  const [notice, inform] = useState('');
  const [busy, setBusy] = useState(false);
  const token = useRef(0);
  const paired = useRef(false);
  const [ignored, ignore] = useState<number | null>(null);
  const card =
    mode === 'together' && first && me
      ? sharedCard(me, first)
      : mode === 'online' && me && peer && here
        ? sharedCard(me, peer)
        : null;
  const invite = mode === 'online' && peer && peer.seed !== ignored;
  const choice = () => ({ level, step: 0, seed: Math.floor(Math.random() * 1000000) });
  function stop() {
    ++token.current;
    paired.current = false;
    setBusy(false);
    setMe(null);
    show(false);
    inform('');
    pick(0);
    setMode('online');
    setFirst(null);
    if (!me && peer) ignore(peer.seed);
    if (mode === 'online' && (me || busy)) void room.current?.spark(null);
  }
  useEffect(() => {
    if (card) paired.current = true;
    if (paired.current && !card) stop();
  }, [!!card]);
  useEffect(() => {
    if (!visible) return;
    const listener = AppState.addEventListener('change', (s) => {
      if (s !== 'active') stop();
    });
    const timer = setTimeout(stop, me && !peer && mode === 'online' ? 90000 : 15 * 60000);
    return () => {
      listener.remove();
      clearTimeout(timer);
    };
  }, [visible, me, peer, mode, busy]);
  async function update(next: Spark) {
    if (busy) return;
    if (mode === 'together') {
      setMe(next);
      return;
    }
    const id = ++token.current;
    setBusy(true);
    inform('');
    const ok = await room.current?.spark(next);
    if (id !== token.current) return;
    setBusy(false);
    if (ok) setMe(next);
    else inform('No se pudo conectar. Vuelvan a abrir el chat.');
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={invite ? 'Tu pareja te invita a Chispa' : 'Abrir Chispa'}
        onPress={() => {
          Keyboard.dismiss();
          ignore(null);
          show(true);
        }}
        className="h-10 w-10 items-center justify-center"
      >
        <Ionicons name={invite ? 'flame' : 'flame-outline'} color={colors.coral} size={23} />
        {invite && (
          <View
            style={{
              position: 'absolute',
              right: 4,
              top: 3,
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: colors.coral,
            }}
          />
        )}
      </Pressable>
      <BottomSheet visible={visible} onClose={stop} title="Chispa">
        {visible && (
          <>
            <Animated.View
              entering={FadeInDown.duration(220)}
              key={card ? card.turn : me ? 'waiting' : 'start'}
              style={{
                backgroundColor: '#391C32',
                borderRadius: 24,
                padding: 24,
                marginBottom: 16,
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  position: 'absolute',
                  top: -96,
                  right: -72,
                  width: 215,
                  height: 215,
                  borderRadius: 108,
                  backgroundColor: '#542139',
                }}
              />
              <View className="flex-row items-center justify-between">
                <Text style={{ color: '#FFC6B8', fontWeight: '700', letterSpacing: 1.6, fontSize: 12 }}>
                  {card ? levels[card.level].toUpperCase() + '  ·  ' + card.kind.toUpperCase() : 'SOLO PARA DOS'}
                </Text>
                <Ionicons name="flame" size={26} color="#FF927F" />
              </View>
              <Text
                style={{ color: '#FFF6ED', fontSize: 24, lineHeight: 32, fontWeight: '600', marginVertical: 24 }}
              >
                {card
                  ? card.text
                  : me
                    ? 'Esperando a tu pareja…'
                    : mode === 'pass'
                      ? 'Pásale el teléfono a tu pareja.'
                      : invite
                        ? 'Tu pareja quiere jugar contigo.'
                        : '¿Qué tanto nos atrevemos hoy?'}
              </Text>
              <Text style={{ color: '#F5C9D9', lineHeight: 21 }}>
                {card
                  ? 'Pueden pasar sin dar explicaciones.'
                  : me
                    ? 'Pídele que toque la llama en el chat. La invitación dura 90 segundos.'
                    : 'Elijan su intensidad. Jugaremos al nivel más suave de los dos.'}
              </Text>
            </Animated.View>
            {!me && (
              <>
                <View className="flex-row mb-3">
                  {levels.map((label, i) => (
                    <Pressable
                      key={label}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: i === level }}
                      onPress={() => pick(i)}
                      disabled={busy}
                      style={{
                        flex: 1,
                        marginHorizontal: 3,
                        paddingVertical: 13,
                        borderRadius: 18,
                        backgroundColor: i === level ? '#9C3152' : colors.paper,
                      }}
                    >
                      <Text
                        style={{
                          textAlign: 'center',
                          fontWeight: '600',
                          color: i === level ? 'white' : colors.ink,
                        }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Txt tone="muted" className="mb-4">
                  {mode === 'pass'
                    ? 'Elige tu propio nivel. Solo empieza si tú también quieres jugar.'
                    : here
                      ? 'Para parejas adultas. Las tarjetas no se guardan en el chat. Cualquiera puede parar.'
                      : 'Para parejas adultas. Abran el chat en ambos teléfonos o jueguen juntos en este.'}
                </Txt>
                {mode === 'pass' ? (
                  <Button
                    title="También quiero jugar"
                    icon="flame"
                    onPress={() => {
                      setMe(choice());
                      setMode('together');
                    }}
                  />
                ) : (
                  <>
                    <Button
                      disabled={!here}
                      loading={busy}
                      title={invite ? 'Aceptar y jugar' : 'Invitar a jugar'}
                      icon="flame"
                      onPress={() => update(choice())}
                    />
                    {!invite && (
                      <Button
                        variant="secondary"
                        className="mt-2"
                        title="Jugar en este teléfono"
                        icon="people"
                        disabled={busy}
                        onPress={() => {
                          setFirst(choice());
                          pick(0);
                          setMode('pass');
                        }}
                      />
                    )}
                  </>
                )}
              </>
            )}
            {me && card && (
              <Button
                title="Pasar a otra tarjeta"
                loading={busy}
                icon="shuffle"
                onPress={() => update({ ...me, step: me.step + 1 })}
              />
            )}
            {!!notice && (
              <Txt tone="coral" className="my-2">
                {notice}
              </Txt>
            )}
            <Button
              variant="ghost"
              className="mt-2"
              title={card ? 'Terminar para los dos' : me ? 'Cancelar invitación' : 'Ahora no'}
              onPress={stop}
            />
          </>
        )}
      </BottomSheet>
    </>
  );
}
