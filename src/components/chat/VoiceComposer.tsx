import { Ionicons } from '@expo/vector-icons';
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
} from 'expo-audio';
import { cacheDirectory, deleteAsync, readDirectoryAsync } from 'expo-file-system/legacy';
import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Keyboard, PanResponder, Pressable, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../../context/ThemeContext';
import { useMotion } from '../../hooks/useMotion';
import { audioBusy, setRecordingMode } from '../../services/audioMode';
import { type Media, upload } from '../../services/chatMedia';
import type { Activity } from '../../services/chatPresence';
import { clock } from '../../services/clock';
import { seekVoice, stopVoice, toggleVoice, useVoice, VOICE_BODY, type VoiceTrack } from '../../services/voicePlayer';
import { useVoiceSettings } from '../../services/voiceSettings';
import { CANCEL_PX, dragAction, encodeWave, level, LOCK_PX, MAX_SECONDS, MIN_SECONDS, waveLevels } from '../../services/voiceWave';
import { friendly } from '../../utils/errors';
import { allow } from '../../utils/permissions';
import { tapLight } from '../../utils/haptics';
import { Txt } from '../ui';
import { PlayButton } from './VoiceMessage';
import { Bars, Waveform } from './Waveform';

type Phase = 'idle' | 'starting' | 'holding' | 'locked' | 'paused' | 'stopping' | 'review' | 'sending';
type Draft = { uri: string; duration: number; wave?: string };
export type VoiceAttachment = { clientId: string; media: Media };

const DRAFT = 'borrador';
const PRESS_MS = 180;
const TICK_MS = 100;
const SIGNAL_MS = 3_000;
const LIVE_BARS = 32;
// Voz: un canal y menos peso que el ajuste de música
const FORMAT = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64_000, isMeteringEnabled: true };

const erase = (uri: string) => deleteAsync(uri, { idempotent: true }).catch(() => undefined);
/** Grabaciones que quedaron si la app se cerró a la mitad */
async function eraseLeftovers() {
  if (!cacheDirectory) return;
  const dir = cacheDirectory + 'Audio/';
  const files = await readDirectoryAsync(dir).catch(() => [] as string[]);
  await Promise.all(files.filter((f) => f.startsWith('recording-')).map((f) => erase(dir + f)));
}

/** Micrófono de la barra de escritura: mantener, cancelar, bloquear, revisar y enviar. */
export function VoiceComposer({
  hidden,
  active,
  couple,
  uid,
  control,
  signal: report,
  onSend,
}: {
  /** Hay texto o se está editando: el botón no se muestra (una grabación en curso sí) */
  hidden: boolean;
  /** false al salir del chat, de la app o al bloquearla: el micrófono se suelta */
  active: boolean;
  couple: string;
  uid: string;
  control: React.RefObject<(() => void) | null>;
  signal: (a: Activity | null) => void;
  onSend: (body: string, attachment: VoiceAttachment) => void;
}) {
  const { colors } = useTheme();
  const motion = useMotion();
  const recorder = useAudioRecorder(FORMAT, (s) => {
    if (s.hasError) void finish('review');
  });
  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  const go = (p: Phase) => {
    phaseRef.current = p;
    audioBusy('grabar', p === 'starting' || p === 'holding' || p === 'locked');
    if (alive.current) setPhase(p);
  };
  const [live, setLive] = useState<{ seconds: number; bars: number[] }>({ seconds: 0, bars: [] });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [once, setOnce] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hint, setHint] = useState('');

  const alive = useRef(true);
  const activeRef = useRef(active);
  activeRef.current = active;
  // Lo que dura más que un render (temporizador, subida) usa siempre lo último
  const outer = useRef({ report, onSend });
  outer.current = { report, onSend };
  const signal = (a: Activity | null) => outer.current.report(a);
  const turn = useRef(0);
  const prepared = useRef(false);
  const file = useRef('');
  const levels = useRef<number[]>([]);
  const ticker = useRef<ReturnType<typeof setInterval>>(undefined);
  const hintTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const abort = useRef<AbortController | null>(null);
  /** El micrófono se abre y se cierra de uno en uno */
  const tail = useRef<Promise<unknown>>(Promise.resolve());

  const tell = (text: string) => {
    setHint(text);
    clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHint(''), 2_400);
  };

  /** Único temporizador: duración, ondas y aviso de actividad */
  const run = (step: () => void, what: Activity | null, every = TICK_MS) => {
    clearInterval(ticker.current);
    let last = 0;
    const tick = () => {
      if (what && Date.now() - last >= SIGNAL_MS) {
        last = Date.now();
        signal(what);
      }
      step();
    };
    tick();
    ticker.current = setInterval(tick, every);
  };
  const quiet = () => {
    clearInterval(ticker.current);
    signal(null);
  };

  const measure = () => {
    const s = recorder.getStatus();
    // El sistema la detuvo, o llegó al máximo
    if (!s.isRecording || s.durationMillis >= MAX_SECONDS * 1000) return void finish('review');
    levels.current.push(level(s.metering));
    setLive({ seconds: s.durationMillis / 1000, bars: levels.current.slice(-LIVE_BARS) });
  };

  /** Detiene y suelta el micrófono */
  const close = async () => {
    quiet();
    if (!prepared.current) return;
    prepared.current = false;
    await recorder.stop().catch(() => undefined);
    await setRecordingMode(false).catch(() => undefined);
  };
  const drop = async () => {
    await close();
    if (file.current) await erase(file.current);
    file.current = '';
  };

  async function start(mode: 'holding' | 'locked') {
    if (phaseRef.current !== 'idle' || !activeRef.current) return;
    turn.current += 1;
    const mine = turn.current;
    const current = () => mine === turn.current && alive.current;
    go('starting');
    levels.current = [];
    setLive({ seconds: 0, bars: [] });
    stopVoice();
    const job = tail.current.then(async () => {
      if (!current()) return;
      try {
        if (!(await getRecordingPermissionsAsync()).granted) {
          const granted = await allow('mic', requestRecordingPermissionsAsync);
          if (!alive.current) return;
          if (current()) go('idle');
          // El permiso interrumpe el gesto: no se graba sin que el dedo siga ahí
          if (granted) tell('Listo. Mantén pulsado para grabar');
          return;
        }
        await setRecordingMode(true);
        await recorder.prepareToRecordAsync();
        prepared.current = true;
        file.current = recorder.uri ?? '';
        if (!current() || !activeRef.current || AppState.currentState !== 'active') {
          await drop();
          if (current()) go('idle');
          return;
        }
        recorder.record();
        void tapLight();
        go(mode);
        run(measure, 'recording');
      } catch {
        await drop();
        if (!current()) return;
        go('idle');
        Alert.alert('No se pudo grabar', 'Comprueba que otra app no esté usando el micrófono.');
      }
    });
    tail.current = job;
    await job;
  }

  const isRecording = () => ['holding', 'locked', 'paused'].includes(phaseRef.current);

  async function finish(then: 'review' | 'send') {
    if (!isRecording()) return;
    let seconds = 0;
    try {
      seconds = recorder.getStatus().durationMillis / 1000;
    } catch {
      seconds = levels.current.length * (TICK_MS / 1000);
    }
    go('stopping');
    await close();
    const uri = file.current;
    if (!uri || !alive.current || seconds < MIN_SECONDS) {
      await drop();
      if (alive.current) tell('Mantén pulsado para grabar');
      return go('idle');
    }
    const ready = { uri, duration: seconds, wave: encodeWave(levels.current) };
    setDraft(ready);
    if (then === 'send') await submit(ready, false);
    else go('review');
  }

  async function discard() {
    if (phaseRef.current === 'starting') {
      turn.current += 1;
      return go('idle');
    }
    if (!isRecording() && phaseRef.current !== 'review') return;
    stopVoice(DRAFT);
    go('stopping');
    void tapLight();
    await drop();
    if (alive.current) {
      setDraft(null);
      setOnce(false);
    }
    go('idle');
  }

  const pause = () => {
    if (phaseRef.current !== 'locked') return;
    recorder.pause();
    quiet();
    go('paused');
  };
  const resume = () => {
    if (phaseRef.current !== 'paused' || !activeRef.current) return;
    recorder.record();
    go('locked');
    run(measure, 'recording');
  };

  async function submit(d: Draft, single: boolean) {
    stopVoice(DRAFT);
    setProgress(0);
    go('sending');
    const controller = new AbortController();
    abort.current = controller;
    run(() => undefined, single ? null : 'voice', SIGNAL_MS);
    try {
      const sent = await upload(d.uri, 'voice', couple, uid, controller.signal, setProgress, d.duration, single);
      if (controller.signal.aborted) throw new Error('Cancelado');
      outer.current.onSend(single ? '① Audio' : VOICE_BODY, single ? sent : { ...sent, media: { ...sent.media, wave: d.wave } });
      quiet();
      await drop();
      if (alive.current) {
        setDraft(null);
        setOnce(false);
      }
      go('idle');
    } catch (e) {
      quiet();
      // La grabación se conserva para volver a intentarlo
      go('review');
      if (alive.current && !controller.signal.aborted) Alert.alert('No se envió', friendly(e) + ' La grabación sigue aquí.');
    } finally {
      abort.current = null;
    }
  }

  // Al salir, bloquear o cambiar de pantalla: se cierra el micrófono y queda para revisar.
  // Nunca se deja "en pausa": Android la reanudaría sola al volver.
  useEffect(() => {
    if (active) return;
    if (phaseRef.current === 'starting') void discard();
    else void finish('review');
  }, [active]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') return;
      if (phaseRef.current === 'starting') void discard();
      else void finish('review');
    });
    return () => sub.remove();
  }, []);

  const busy = phase !== 'idle';
  useEffect(() => {
    if (!busy) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isRecording()) void finish('review');
      else if (phaseRef.current === 'review')
        Alert.alert('¿Eliminar la nota de voz?', 'Todavía no se ha enviado.', [
          { text: 'Conservar', style: 'cancel' },
          { text: 'Eliminar', style: 'destructive', onPress: () => void discard() },
        ]);
      return true;
    });
    return () => sub.remove();
  }, [busy]);

  useEffect(() => {
    alive.current = true;
    tail.current = eraseLeftovers();
    return () => {
      // El propio hook libera la grabadora al desmontarse; aquí, lo demás
      alive.current = false;
      turn.current += 1;
      abort.current?.abort();
      clearInterval(ticker.current);
      clearTimeout(hintTimer.current);
      signal(null);
      stopVoice(DRAFT);
      audioBusy('grabar', false);
      void setRecordingMode(false).catch(() => undefined);
      if (file.current) void erase(file.current);
    };
  }, []);

  useImperativeHandle(
    control,
    () => () => {
      Keyboard.dismiss();
      void start('locked');
    },
    [],
  );

  // ─── Gesto ────────────────────────────────────────────────────────────────
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const grow = useSharedValue(1);
  const act = useRef({ start, finish, discard, tell });
  act.current = { start, finish, discard, tell };
  const responder = useMemo(() => {
    let press: ReturnType<typeof setTimeout> | undefined;
    let began = false;
    let over = false;
    const rest = () => {
      clearTimeout(press);
      dx.value = withTiming(0, { duration: 160 });
      dy.value = withTiming(0, { duration: 160 });
      grow.value = withTiming(1, { duration: 160 });
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => phaseRef.current === 'idle',
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        began = false;
        over = false;
        grow.value = withTiming(1.35, { duration: PRESS_MS });
        press = setTimeout(() => {
          began = true;
          void act.current.start('holding');
        }, PRESS_MS);
      },
      onPanResponderMove: (_e, g) => {
        if (over || !began) return;
        const vertical = Math.abs(g.dy) > Math.abs(g.dx);
        dx.value = vertical ? 0 : Math.max(-CANCEL_PX, Math.min(0, g.dx));
        dy.value = vertical ? Math.max(-LOCK_PX, Math.min(0, g.dy)) : 0;
        const action = dragAction(g.dx, g.dy);
        if (!action || (phaseRef.current !== 'holding' && action === 'lock')) return;
        over = true;
        rest();
        if (action === 'cancel') void act.current.discard();
        else {
          void tapLight();
          go('locked');
        }
      },
      onPanResponderRelease: () => {
        rest();
        if (over) return;
        if (!began) act.current.tell('Mantén pulsado para grabar');
        else if (phaseRef.current === 'starting') {
          void act.current.discard();
          act.current.tell('Mantén pulsado para grabar');
        } else if (phaseRef.current === 'holding') void act.current.finish('send');
      },
      // El sistema se quedó con el gesto: no se envía nada sin que lo decidas
      onPanResponderTerminate: () => {
        rest();
        if (phaseRef.current === 'starting') void act.current.discard();
        else if (phaseRef.current === 'holding') void act.current.finish('review');
      },
    });
  }, [dx, dy, grow]);
  const micStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dx.value * 0.5 }, { translateY: dy.value * 0.5 }, { scale: grow.value }],
  }));
  const slideStyle = useAnimatedStyle(() => ({
    opacity: 1 + dx.value / CANCEL_PX,
    transform: [{ translateX: dx.value * 0.4 }],
  }));
  const lockStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dy.value * 0.3 }] }));

  // ─── Vista ────────────────────────────────────────────────────────────────
  if (hidden && !busy) return null;
  const holding = phase === 'holding' || phase === 'starting';
  const recording = phase === 'locked' || phase === 'paused';
  const entering = motion ? FadeIn.duration(160) : undefined;
  const exiting = motion ? FadeOut.duration(120) : undefined;
  const time = (
    <Txt className="ml-2 text-[15px] font-semibold" style={{ fontVariant: ['tabular-nums'] }}>
      {clock(live.seconds)}
    </Txt>
  );
  return (
    <>
      <Animated.View
        {...responder.panHandlers}
        accessible
        accessibilityRole="button"
        accessibilityLabel="Grabar nota de voz"
        accessibilityHint="Mantén pulsado para grabar. Con lector de pantalla, toca dos veces"
        onAccessibilityTap={() => void start('locked')}
        className="ml-2 h-11 w-11 items-center justify-center rounded-full"
        style={[{ backgroundColor: holding ? colors.coral : colors.fill, zIndex: 2 }, micStyle]}
      >
        <Ionicons name="mic" size={21} color="#FFFFFF" />
      </Animated.View>

      {hint && !busy ? <Pill text={hint} entering={entering} exiting={exiting} /> : null}

      {holding ? (
        <>
          <Animated.View
            entering={entering}
            exiting={exiting}
            pointerEvents="none"
            className="absolute bottom-0 left-3 top-2 flex-row items-center bg-card dark:bg-card-dark"
            style={{ right: 68 }}
          >
            <RecordingDot on={phase === 'holding'} motion={motion} />
            {time}
            <LiveBars bars={live.bars} color={colors.teal} />
            <Animated.View style={slideStyle} className="flex-row items-center">
              <Ionicons name="chevron-back" size={15} color={colors.muted} />
              <Txt variant="caption" tone="muted">
                Cancelar
              </Txt>
            </Animated.View>
          </Animated.View>
          <Animated.View
            entering={entering}
            exiting={exiting}
            pointerEvents="none"
            className="absolute right-3 h-[68px] w-11 items-center justify-center rounded-full border border-line bg-card dark:border-line-dark dark:bg-card-dark"
            style={[{ bottom: 66 }, lockStyle]}
          >
            <Ionicons name="lock-closed" size={17} color={colors.teal} />
            <Ionicons name="chevron-up" size={17} color={colors.muted} style={{ marginTop: 4 }} />
          </Animated.View>
        </>
      ) : null}

      {recording || phase === 'review' || phase === 'sending' || phase === 'stopping' ? (
        <Animated.View
          entering={entering}
          className="absolute bottom-0 left-3 right-3 top-2 flex-row items-center bg-card dark:bg-card-dark"
          style={{ zIndex: 3 }}
        >
          <Round
            icon={phase === 'sending' ? 'close' : 'trash-outline'}
            label={phase === 'sending' ? 'Cancelar envío' : 'Eliminar nota de voz'}
            color={colors.coral}
            onPress={() => (phase === 'sending' ? abort.current?.abort() : void discard())}
          />
          {recording ? (
            <>
              <RecordingDot on={phase === 'locked'} motion={motion} />
              {time}
              <LiveBars bars={live.bars} color={phase === 'locked' ? colors.teal : colors.muted} />
              <Round
                icon={phase === 'locked' ? 'pause' : 'mic'}
                label={phase === 'locked' ? 'Pausar grabación' : 'Continuar grabando'}
                color={colors.tealDeep}
                onPress={phase === 'locked' ? pause : resume}
              />
              <Round icon="headset-outline" label="Escuchar antes de enviar" color={colors.tealDeep} onPress={() => void finish('review')} />
            </>
          ) : draft && phase !== 'stopping' ? (
            <>
              <Review draft={draft} />
              <Pressable
                onPress={() => {
                  setOnce(!once);
                  tell(once ? 'Podrá escucharlo las veces que quiera' : 'Podrá escucharlo una sola vez');
                }}
                disabled={phase === 'sending'}
                hitSlop={4}
                accessibilityRole="switch"
                accessibilityState={{ checked: once }}
                accessibilityLabel="Escuchar una sola vez"
                className="mx-1 active:opacity-70"
              >
                <View
                  className="h-8 w-8 items-center justify-center rounded-full"
                  style={{ borderWidth: 1.5, borderColor: once ? colors.teal : colors.muted, backgroundColor: once ? colors.teal : 'transparent' }}
                >
                  <Text style={{ color: once ? '#FFFFFF' : colors.muted, fontSize: 14, fontWeight: '700' }}>1</Text>
                </View>
              </Pressable>
            </>
          ) : (
            <View className="flex-1" />
          )}
          <Pressable
            onPress={() => {
              if (phase === 'review' && draft) void submit(draft, once);
              else void finish('send');
            }}
            disabled={phase === 'sending' || phase === 'stopping'}
            accessibilityRole="button"
            accessibilityLabel={phase === 'sending' ? `Enviando, ${progress} por ciento` : 'Enviar nota de voz'}
            className="ml-1 active:opacity-80"
          >
            <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: colors.coral }}>
              {phase === 'sending' ? (
                <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }}>{progress}%</Text>
              ) : (
                <Ionicons name="send" size={19} color="#FFFFFF" style={{ marginLeft: 2 }} />
              )}
            </View>
          </Pressable>
        </Animated.View>
      ) : null}
      {hint && phase === 'review' ? <Pill text={hint} entering={entering} exiting={exiting} /> : null}
    </>
  );
}

function Round({ icon, label, color, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} className="h-11 w-10 items-center justify-center active:opacity-60">
      <Ionicons name={icon} size={22} color={color} />
    </Pressable>
  );
}

function Pill({ text, entering, exiting }: { text: string } & Pick<React.ComponentProps<typeof Animated.View>, 'entering' | 'exiting'>) {
  return (
    <Animated.View
      entering={entering}
      exiting={exiting}
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      className="absolute right-3 rounded-full bg-ink px-3.5 py-2"
      style={{ bottom: 58 }}
    >
      <Text style={{ color: '#FFFFFF', fontSize: 13 }}>{text}</Text>
    </Animated.View>
  );
}

function RecordingDot({ on, motion }: { on: boolean; motion: boolean }) {
  const { colors } = useTheme();
  const v = useSharedValue(1);
  useEffect(() => {
    v.value = 1;
    if (!on || !motion) return;
    v.value = withRepeat(withTiming(0.25, { duration: 650 }), -1, true);
    return () => cancelAnimation(v);
  }, [on, motion, v]);
  const style = useAnimatedStyle(() => ({ opacity: v.value }));
  return (
    <Animated.View
      style={[{ width: 9, height: 9, borderRadius: 5, marginLeft: 4, backgroundColor: on ? colors.coral : colors.muted }, style]}
    />
  );
}

/** Volumen real del micrófono, solo en este teléfono */
function LiveBars({ bars, color }: { bars: number[]; color: string }) {
  const [width, setWidth] = useState(0);
  const levels = useMemo(() => [...Array<number>(Math.max(0, LIVE_BARS - bars.length)).fill(0), ...bars], [bars]);
  return (
    <View className="mx-2 flex-1" onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {width ? <Bars levels={levels} width={width} height={28} color={color} /> : null}
    </View>
  );
}

function Review({ draft }: { draft: Draft }) {
  const { colors } = useTheme();
  const state = useVoice(DRAFT);
  const { rate } = useVoiceSettings();
  const [drag, setDrag] = useState<number | null>(null);
  const levels = useMemo(() => waveLevels(draft.wave), [draft.wave]);
  const track = useMemo<VoiceTrack>(() => ({ id: DRAFT, path: draft.uri, duration: draft.duration, local: true }), [draft]);
  const onDrag = useCallback((s: number | null) => setDrag(s), []);
  const total = state?.duration || draft.duration;
  return (
    <>
      <PlayButton state={state} size={34} background={colors.fill} color="#FFFFFF" onPress={() => toggleVoice(track)} />
      <View className="mx-2 flex-1">
        <Waveform
          levels={levels}
          height={28}
          color={colors.muted}
          playedColor={colors.teal}
          time={state?.time ?? 0}
          duration={total}
          playing={state?.status === 'playing'}
          rate={rate}
          active={!!state && state.status !== 'error'}
          onSeek={(ratio) => seekVoice(track, ratio)}
          onDrag={onDrag}
        />
      </View>
      <Txt variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
        {clock(state || drag !== null ? total - (drag ?? state?.time ?? 0) : total)}
      </Txt>
    </>
  );
}
