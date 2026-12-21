import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, Keyboard, Pressable, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Picker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import {
  requestRecordingPermissionsAsync,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { deleteAsync } from 'expo-file-system/legacy';
import { useAppLock } from '../../context/AppLockContext';
import { useTheme } from '../../context/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import { DatePickerField } from '../DatePickerField';
import { Txt } from '../ui';
import { supabase } from '../../services/supabase';
import { upload, type Media } from '../../services/chatMedia';
import { clock, Voice, VideoCover } from './MediaView';

export const themes = [
  ['Original', '#367674'],
  ['Amor rosa', '#AF4164'],
  ['Atardecer', '#AD512E'],
  ['Lavanda', '#7451A2'],
  ['Bosque', '#32704B'],
  ['Océano', '#276C99'],
  ['Medianoche', '#384265'],
  ['Minimalista', '#525252'],
];
export const StyleContext = React.createContext({ color: themes[0][1], size: 16 });
export const gestures = [
  '💋 Un beso para ti',
  '🫂 Te mando un abrazo',
  '💓 Estoy pensando en ti',
  '🥰 Te extraño',
  '🌙 Buenas noches',
  '☀️ Buenos días',
];
type Asset = { uri: string; type: Media['type']; duration?: number; width?: number };
type Props = {
  uid: string;
  couple: string;
  text: string;
  wallpaper?: string;
  background: (uri?: string) => void;
  customize: (index: number, size: number, name: string) => void;
  name: string;
  index: number;
  size: number;
  send: (body: string, attachment?: Awaited<ReturnType<typeof upload>>) => void;
  scheduled: () => void;
};
type Plan = { id: string; body: string; due_at: string };

function Action({ title, run }: { title: string; run: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={run}
      className="rounded-xl p-3 m-1 bg-paper dark:bg-paper-dark active:opacity-60"
    >
      <Txt className="font-semibold">{title}</Txt>
    </Pressable>
  );
}

export function ChatTools(props: Props) {
  const { colors } = useTheme();
  const { locked } = useAppLock();
  const [panel, setPanel] = useState('');
  useEffect(() => {
    if (locked && panel === 'voice') setPanel('');
  }, [locked, panel]);
  const [files, setFiles] = useState<Asset[]>([]);
  const [caption, setCaption] = useState('');
  const [once, setOnce] = useState(false);
  const [hours, setHours] = useState<number | null>(null);
  const [hd, setHd] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [date, setDate] = useState(new Date());
  const [time, setTime] = useState('20:00');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [name, setName] = useState(props.name);
  const [working, setWorking] = useState(false);
  const field = {
    color: colors.ink,
    backgroundColor: colors.paper,
    borderRadius: 14,
    padding: 12,
    fontSize: 16,
    marginVertical: 6,
  };
  const voiceUri = files.find((f) => f.type === 'voice')?.uri;
  useEffect(
    () => () => {
      if (voiceUri) void deleteAsync(voiceUri, { idempotent: true }).catch(() => {});
    },
    [voiceUri],
  );
  const close = () => {
    if (working) return;
    abort.current?.abort();
    setPanel('');
    setFiles([]);
    setCaption('');
    setOnce(false);
  };
  useEffect(() => () => abort.current?.abort(), []);
  async function pick(mode: 'image' | 'video' | 'both') {
    try {
      let result: Picker.ImagePickerResult;
      if (mode === 'both') {
        result = await Picker.launchImageLibraryAsync({
          mediaTypes: ['images', 'videos'],
          allowsMultipleSelection: true,
          selectionLimit: 10,
          quality: 1,
        });
      } else {
        if (!(await Picker.requestCameraPermissionsAsync()).granted)
          throw Error('Permite usar la cámara desde Ajustes.');
        if (mode === 'video' && !(await requestRecordingPermissionsAsync()).granted)
          throw Error('Permite grabar audio para el video.');
        result = await Picker.launchCameraAsync({
          mediaTypes: mode === 'video' ? ['videos'] : ['images'],
          quality: 1,
        });
      }
      if (result.canceled) return;
      const selected = result.assets.slice(0, 10).map((a): Asset => {
        if (a.type === 'video' && !/\.(mov|mp4)$/i.test(a.uri)) throw Error('Elige videos MP4 o MOV.');
        return {
          uri: a.uri,
          type: a.type === 'video' ? 'video' : 'image',
          width: a.width,
          duration: a.duration ? a.duration / 1000 : undefined,
        };
      });
      setFiles(selected);
      setPanel('preview');
    } catch (e) {
      Alert.alert('Adjuntar', (e as Error).message);
    }
  }
  async function submit() {
    if (abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    try {
      for (const asset of files) {
        setProgress(0);
        let uri = asset.uri;
        const width = hd ? 2560 : 1280;
        if (asset.type === 'image')
          uri = (
            await manipulateAsync(uri, (asset.width || 0) > width ? [{ resize: { width } }] : [], {
              format: SaveFormat.JPEG,
              compress: hd ? 0.93 : 0.78,
            })
          ).uri;
        try {
          const attached = await upload(
            uri,
            asset.type,
            props.couple,
            props.uid,
            controller.signal,
            setProgress,
            asset.duration,
            once,
          );
          if (controller.signal.aborted) return;
          props.send(
            once
              ? '① ' + { image: 'Foto', voice: 'Audio', video: 'Video' }[asset.type]
              : caption.trim() || { image: '📷 Foto', video: '🎥 Video', voice: '🎙 Nota de voz' }[asset.type],
            attached,
          );
          setFiles((prev) => prev.slice(1));
        } finally {
          if (uri !== asset.uri) void deleteAsync(uri, { idempotent: true }).catch(() => {});
        }
      }
      close();
    } catch (e) {
      if (!controller.signal.aborted) Alert.alert('Reintentar envío', (e as Error).message);
    } finally {
      abort.current = null;
      setProgress(null);
    }
  }
  async function list() {
    const { data, error } = await supabase
      .from('chat_scheduled')
      .select('id,body,due_at')
      .eq('couple_id', props.couple)
      .order('due_at');
    if (error) Alert.alert('No se pudo consultar la programación.');
    else setPlans(data || []);
  }
  async function schedule() {
    if (working) return;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return Alert.alert('Usa la hora en formato HH:mm');
    const [h, m] = time.split(':').map(Number);
    const due = new Date(date);
    due.setHours(h, m, 0, 0);
    if (due.getTime() <= Date.now() || due.getHours() !== h) return Alert.alert('Elige una hora futura válida.');
    if (!props.text.trim() || props.text.length > 2000)
      return Alert.alert('Escribe primero un mensaje de hasta 2000 caracteres.');
    setWorking(true);
    const { error } = await supabase
      .from('chat_scheduled')
      .insert({ couple_id: props.couple, body: props.text.trim(), due_at: due.toISOString() });
    setWorking(false);
    if (error) return Alert.alert('No se pudo programar. El borrador sigue disponible.');
    props.scheduled();
    close();
    Alert.alert('Programado', due.toLocaleString());
  }
  const first = files[0];
  if (locked) return null;
  return (
    <>
      <Pressable
        accessibilityLabel="Adjuntar o personalizar"
        className="h-11 w-10 justify-center"
        onPress={() => {
          Keyboard.dismiss();
          setPanel('options');
        }}
      >
        <Ionicons name="add-circle-outline" size={30} color={colors.tealDeep} />
      </Pressable>
      <BottomSheet
        visible={!!panel}
        title={
          {
            options: 'Compartir',
            preview: 'Antes de enviar',
            schedule: 'Programar mensaje',
            voice: 'Nota de voz',
            timer: 'Mensajes temporales',
            style: 'Mi chat',
            love: 'Un detalle',
          }[panel]
        }
        onClose={close}
      >
        {panel === 'timer' && (
          <>
            <Txt>
              Los nuevos mensajes desaparecerán para ambos desde el momento del envío. Los anteriores conservan su
              duración.
            </Txt>
            {[0, 1, 24, 168, 720].map((h, i) => (
              <Action
                key={h}
                title={(hours === h ? '✓ ' : '') + ['Desactivados', '1 hora', '24 horas', '7 días', '30 días'][i]}
                run={async () => {
                  if (h === hours || working) return;
                  setWorking(true);
                  const { error } = await supabase.rpc('chat_set_timer', { cid: props.couple, hours_value: h });
                  setWorking(false);
                  if (error) return Alert.alert('No se pudo cambiar el temporizador.');
                  setHours(h);
                  setPanel('');
                }}
              />
            ))}
          </>
        )}
        {panel === 'options' && (
          <View className="flex-row flex-wrap">
            <Action title="📷 Cámara" run={() => pick('image')} />
            <Action title="🎥 Video" run={() => pick('video')} />
            <Action title="🖼 Galería" run={() => pick('both')} />
            <Action title="🎙 Nota de voz" run={() => setPanel('voice')} />
            <Action
              title="⏳ Mensajes temporales"
              run={async () => {
                const { data, error } = await supabase
                  .from('chat_timer')
                  .select('hours')
                  .eq('couple_id', props.couple)
                  .maybeSingle();
                if (error) return Alert.alert('No se pudo consultar el temporizador.');
                setHours(data?.hours ?? 0);
                setPanel('timer');
              }}
            />
            <Action title="💌 Un detalle" run={() => setPanel('love')} />
            <Action
              title="🕒 Programar"
              run={() => {
                setDate(new Date());
                setPanel('schedule');
                void list();
              }}
            />
            <Action
              title="🎨 Personalizar"
              run={() => {
                setName(props.name);
                setPanel('style');
              }}
            />
          </View>
        )}
        {panel === 'love' &&
          gestures.map((g) => (
            <Action
              key={g}
              title={g}
              run={() => {
                props.send(g);
                close();
              }}
            />
          ))}
        {panel === 'style' && (
          <>
            <Action
              title="Elegir fondo de la galería"
              run={async () => {
                try {
                  const result = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
                  if (result.canceled) return;
                  const photo = await manipulateAsync(result.assets[0].uri, [{ resize: { width: 720 } }], {
                    format: SaveFormat.JPEG,
                    compress: 0.6,
                    base64: true,
                  });
                  void deleteAsync(photo.uri, { idempotent: true }).catch(() => {});
                  if (!photo.base64 || photo.base64.length > 800000) throw Error();
                  props.background('data:image/jpeg;base64,' + photo.base64);
                } catch {
                  Alert.alert('Prueba con otra foto para el fondo.');
                }
              }}
            />
            {props.wallpaper && <Action title="Quitar fondo" run={() => props.background()} />}
            <Txt>Apodo en este teléfono</Txt>
            <TextInput
              style={field}
              value={name}
              onChangeText={setName}
              maxLength={28}
              placeholder="Nombre de tu pareja"
              placeholderTextColor={colors.muted}
            />
            <View className="flex-row flex-wrap">
              {themes.map(([label, color], i) => (
                <Pressable
                  key={label}
                  style={{ backgroundColor: color, padding: 12, borderRadius: 14, margin: 3 }}
                  onPress={() => props.customize(i, props.size, name)}
                >
                  <Txt style={{ color: 'white' }}>
                    {props.index === i ? '✓ ' : ''}
                    {label}
                  </Txt>
                </Pressable>
              ))}
            </View>
            <View className="flex-row">
              {[14, 16, 19].map((s) => (
                <Action
                  key={s}
                  title={(s === props.size ? '✓ ' : '') + 'Aa ' + s}
                  run={() => props.customize(props.index, s, name)}
                />
              ))}
            </View>
            <Action
              title="Guardar"
              run={() => {
                props.customize(props.index, props.size, name);
                close();
              }}
            />
          </>
        )}
        {panel === 'schedule' && (
          <>
            <Txt numberOfLines={3}>{props.text || 'Escribe el mensaje en el chat antes de programarlo.'}</Txt>
            <DatePickerField value={date} onChange={setDate} label="Fecha" />
            <Txt>Hora local (24 horas)</Txt>
            <TextInput value={time} style={field} onChangeText={setTime} maxLength={5} />
            <Action title={working ? 'Guardando…' : 'Programar texto'} run={schedule} />
            {plans.map((p) => (
              <View key={p.id}>
                <Txt>
                  {new Date(p.due_at).toLocaleString()} · {p.body}
                </Txt>
                <Action
                  title="Cancelar envío"
                  run={async () => {
                    const { data, error } = await supabase
                      .from('chat_scheduled')
                      .delete()
                      .eq('id', p.id)
                      .select('id');
                    if (error || !data?.length) Alert.alert('No se pudo cancelar. Comprueba si ya se envió.');
                    void list();
                  }}
                />
              </View>
            ))}
          </>
        )}
        {panel === 'voice' && (
          <Recorder
            cancel={close}
            ready={(a) => {
              setFiles([a]);
              setPanel('preview');
            }}
          />
        )}
        {panel === 'preview' && first && (
          <>
            {first.type === 'voice' ? (
              <Voice uri={first.uri} />
            ) : first.type === 'video' ? (
              <VideoCover uri={first.uri} />
            ) : (
              <Image source={{ uri: first.uri }} style={{ height: 200 }} resizeMode="contain" />
            )}
            {files.length > 1 && (
              <View className="flex-row flex-wrap">
                {files.map((f, i) => (
                  <Action
                    key={i}
                    title={(f.type === 'video' ? '🎥 ' : '📷 ') + (i + 1)}
                    run={() => {
                      if (progress === null) setFiles([f, ...files.filter((_, j) => j !== i)]);
                    }}
                  />
                ))}
              </View>
            )}
            {files.some((f) => f.type === 'image') && (
              <Action
                title={hd ? '✓ HD · Cambiar a estándar' : 'Estándar · Cambiar a HD'}
                run={() => setHd(!hd)}
              />
            )}
            <Action
              title={once ? '① Una sola apertura · Cambiar a normal' : '① Activar una sola apertura'}
              run={() => {
                if (progress === null) setOnce(!once);
              }}
            />
            {once ? (
              <Txt>
                Tu pareja solo podrá abrir cada archivo una vez. Caduca en un máximo de 7 días. Otra cámara aún
                puede copiarlo.
              </Txt>
            ) : (
              <TextInput
                style={field}
                value={caption}
                editable={progress === null}
                onChangeText={setCaption}
                maxLength={2000}
                placeholder="Descripción opcional"
                placeholderTextColor={colors.muted}
              />
            )}
            <Action
              title={progress === null ? 'Enviar (' + files.length + ')' : 'Subiendo ' + progress + ' %'}
              run={submit}
            />
            <Action title="Cancelar" run={close} />
          </>
        )}
      </BottomSheet>
    </>
  );
}

function Recorder({ ready, cancel }: { ready: (a: Asset) => void; cancel: () => void }) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true }, (status) => {
    if (status.isFinished && status.url && !busy.current && live.current && !status.hasError)
      ready({ uri: status.url, type: 'voice', duration: 300 });
  });
  const state = useAudioRecorderState(recorder, 200);
  const [wave, setWave] = useState<number[]>([]);
  useEffect(() => {
    if (state.isRecording && state.metering != null)
      setWave((prev) => [...prev.slice(-29), Math.max(3, Math.min(40, 40 + (state.metering ?? -40) * 0.65))]);
  }, [state.isRecording, state.durationMillis, state.metering]);
  const drag = useRef({ x: 0, y: 0 });
  const hold = useRef(false);
  const finishPending = useRef(false);
  const [started, setStarted] = useState(false);
  const busy = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && recorder.isRecording) recorder.pause();
    });
    return () => {
      live.current = false;
      sub.remove();
      void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    };
  }, [recorder]);
  async function change(finish = false) {
    if (busy.current) {
      if (finish) finishPending.current = true;
      return;
    }
    busy.current = true;
    try {
      if (finish) {
        const duration = state.durationMillis / 1000;
        await recorder.stop();
        if (!recorder.uri) throw Error();
        ready({ type: 'voice', uri: recorder.uri, duration });
      } else if (state.isRecording) recorder.pause();
      else {
        if (!started) {
          if (!(await requestRecordingPermissionsAsync()).granted)
            return Alert.alert('Activa el micrófono en Ajustes.');
          if (!live.current) return;
          await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
          await recorder.prepareToRecordAsync();
          if (!live.current) return;
          setStarted(true);
        }
        recorder.record({ forDuration: Math.max(1, 300 - state.durationMillis / 1000) });
        if (finishPending.current) {
          finishPending.current = false;
          await recorder.stop();
          if (recorder.uri && live.current) ready({ type: 'voice', uri: recorder.uri });
        }
      }
    } catch {
      Alert.alert('No se pudo grabar. Vuelve a intentarlo.');
    } finally {
      busy.current = false;
      finishPending.current = false;
    }
  }
  return (
    <>
      <View className="flex-row items-center h-12">
        {wave.map((h, i) => (
          <View
            key={i}
            style={{ width: 5, borderRadius: 3, marginRight: 3, height: h, backgroundColor: '#4F9A98' }}
          />
        ))}
      </View>
      {(!started || hold.current) && (
        <Pressable
          accessibilityLabel="Mantener pulsado para grabar"
          className="p-4 rounded-xl bg-teal-soft"
          onPressIn={(e) => {
            drag.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
          }}
          onLongPress={() => {
            hold.current = true;
            void change();
          }}
          onTouchEnd={(e) => {
            if (!hold.current) return;
            hold.current = false;
            if (drag.current.x - e.nativeEvent.pageX > 60) cancel();
            else if (drag.current.y - e.nativeEvent.pageY < 55) void change(true);
          }}
        >
          <Txt style={{ color: '#215D5B' }}>Mantén pulsado · ← cancelar · ↑ continuar sin pulsar</Txt>
        </Pressable>
      )}
      <Txt>{clock(state.durationMillis / 1000)} / 5:00</Txt>
      <Action title={state.isRecording ? 'Pausar' : started ? 'Continuar' : 'Grabar'} run={() => change()} />
      {started && <Action title="Terminar y escuchar" run={() => change(true)} />}
    </>
  );
}
