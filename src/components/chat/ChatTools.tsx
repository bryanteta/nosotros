import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Image,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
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
import { Button, Txt } from '../ui';
import { supabase } from '../../services/supabase';
import { upload, type Media } from '../../services/chatMedia';
import { WallpaperEditor } from './Wallpaper';
import {wallpaper,type Wallpaper} from '../../services/chatStyle';
import { clock, Voice, VideoCover } from './MediaView';
import { PHOTO_PRESETS, useMediaSettings } from '../../services/mediaSettings';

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
export const StyleContext = React.createContext({
  color: themes[0][1],
  size: 16,
});
export const gestures = [
  '💋 Un beso para ti',
  '🫂 Te mando un abrazo',
  '💓 Estoy pensando en ti',
  '🥰 Te extraño',
  '🌙 Buenas noches',
  '☀️ Buenos días',
];
type Asset = {
  uri: string;
  type: Media['type'];
  duration?: number;
  width?: number;
};
type Signal=(activity:import('../../services/chatPresence').Activity|null)=>void;
type Props = {
  signal:Signal;
  onPanel:(open:boolean)=>void;
  uid: string;
  couple: string;
  text: string;
  wallpaper?: Wallpaper;
  aspect:number;
  mic: React.MutableRefObject<(()=>void)|null>;
  background: (w?: Wallpaper) => void;
  customize: (index: number, size: number, name: string) => void;
  name: string;
  index: number;
  size: number;
  send: (body: string, attachment?: Awaited<ReturnType<typeof upload>>) => void;
  scheduled: () => void;
};
type Plan = { id: string; body: string; due_at: string };

type Icon = React.ComponentProps<typeof Ionicons>['name'];

/** Acceso del menú principal: icono en un cuadro de color y nombre debajo. */
function Tile({ icon, label, tint, run }: { icon: Icon; label: string; tint: string; run: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={run}
      className="w-1/4 items-center py-2 active:opacity-60"
    >
      <View
        style={{
          backgroundColor: tint + '1F',
          width: 58,
          height: 58,
          borderRadius: 20,
        }}
        className="items-center justify-center"
      >
        <Ionicons name={icon} size={26} color={tint} />
      </View>
      <Txt className="mt-1.5 text-center text-[12.5px] font-medium" numberOfLines={2}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Fila de lista con icono, texto, ayuda opcional y marca o flecha a la derecha. */
function Row({
  icon,
  label,
  hint,
  selected,
  danger,
  run,
}: {
  icon?: Icon;
  label: string;
  hint?: string;
  selected?: boolean;
  danger?: boolean;
  run: () => void;
}) {
  const { colors } = useTheme();
  const tint = danger ? colors.coral : colors.tealDeep;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={run}
      className="mb-2 flex-row items-center rounded-2xl border px-3.5 py-3 active:opacity-70"
      style={{
        borderColor: selected ? colors.teal : colors.line,
        backgroundColor: selected ? colors.tealSoft : colors.card,
      }}
    >
      {icon ? (
        <View
          className="mr-3 h-9 w-9 items-center justify-center rounded-full"
          style={{
            backgroundColor: selected ? colors.card : danger ? colors.coralSoft : colors.tealSoft,
          }}
        >
          <Ionicons name={icon} size={18} color={tint} />
        </View>
      ) : null}
      <View className="flex-1">
        <Txt className="font-semibold" style={danger ? { color: colors.coral } : undefined}>
          {label}
        </Txt>
        {hint ? (
          <Txt variant="caption" tone="muted" className="mt-0.5">
            {hint}
          </Txt>
        ) : null}
      </View>
      {selected !== undefined ? (
        <Ionicons
          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
          size={22}
          color={selected ? colors.teal : colors.line}
        />
      ) : null}
    </Pressable>
  );
}

/** Interruptor con título y explicación. */
function Toggle({
  icon,
  label,
  hint,
  value,
  change,
}: {
  icon: Icon;
  label: string;
  hint: string;
  value: boolean;
  change: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View className="mb-2 flex-row items-center rounded-2xl border border-line bg-card px-3.5 py-3 dark:border-line-dark dark:bg-card-dark">
      <View className="mr-3 h-9 w-9 items-center justify-center rounded-full bg-teal-soft dark:bg-teal-soft-dark">
        <Ionicons name={icon} size={18} color={colors.tealDeep} />
      </View>
      <View className="flex-1 pr-2">
        <Txt className="font-semibold">{label}</Txt>
        <Txt variant="caption" tone="muted" className="mt-0.5">
          {hint}
        </Txt>
      </View>
      <Switch
        value={value}
        onValueChange={change}
        trackColor={{ true: colors.teal, false: colors.line }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

function Label({ children }: { children: string }) {
  return (
    <Txt variant="overline" tone="muted" className="mb-2 mt-3">
      {children}
    </Txt>
  );
}

export function ChatTools(props: Props) {
  const { colors } = useTheme();
  const { locked } = useAppLock();
  const [editing,setEditing]=useState<Wallpaper>();
  const [quick,setQuick]=useState(false);
  React.useImperativeHandle(props.mic, () => () => {
    Keyboard.dismiss();
    setQuick(true);
    setPanel('voice');
  }, []);
  const [panel, setPanel] = useState('');
  useEffect(()=>{
    props.onPanel(!!panel);
    return ()=>props.onPanel(false);
  },[panel,props.onPanel]);
  useEffect(() => {
    if (locked && panel === 'voice') {setQuick(false);setPanel('');}
  }, [locked, panel]);
  const [files, setFiles] = useState<Asset[]>([]);
  const [caption, setCaption] = useState('');
  const [once, setOnce] = useState(false);
  const [hours, setHours] = useState<number | null>(null);
  const { quality } = useMediaSettings();
  const [hd, setHd] = useState(quality === 'hd');
  const [progress, setProgress] = useState<number | null>(null);
  const uploading=progress===null?null:files[0]?.type;
  useEffect(()=>{
    if(!uploading||once)return;
    props.signal(uploading);
    const t=setInterval(()=>props.signal(uploading),3000);
    return ()=>{clearInterval(t);props.signal(null)};
  },[uploading,once,props.signal]);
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
    setQuick(false);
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
      setHd(quality === 'hd');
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
        const { width, compress } = PHOTO_PRESETS[hd ? 'hd' : quality === 'hd' ? 'standard' : quality];
        if (asset.type === 'image')
          uri = (
            await manipulateAsync(uri, (asset.width || 0) > width ? [{ resize: { width } }] : [], {
              format: SaveFormat.JPEG,
              compress,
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
              : caption.trim() ||
                  {
                    image: '📷 Foto',
                    video: '🎥 Video',
                    voice: '🎙 Nota de voz',
                  }[asset.type],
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
    const { error } = await supabase.from('chat_scheduled').insert({
      couple_id: props.couple,
      body: props.text.trim(),
      due_at: due.toISOString(),
    });
    setWorking(false);
    if (error) return Alert.alert('No se pudo programar. El borrador sigue disponible.');
    props.scheduled();
    close();
    Alert.alert('Programado', due.toLocaleString());
  }
  const first = files[0];
  const timerOptions: [number, string, string][] = [
    [0, 'Desactivados', 'Los mensajes se quedan'],
    [1, '1 hora', 'Para algo rápido'],
    [24, '24 horas', 'Desaparecen al día siguiente'],
    [168, '7 días', 'Una semana'],
    [720, '30 días', 'Un mes'],
  ];
  const pickTime = () => {
    const [h, m] = time.split(':').map(Number);
    const value = new Date();
    value.setHours(h, m, 0, 0);
    DateTimePickerAndroid.open({
      value,
      mode: 'time',
      is24Hour: true,
      onChange: (event, picked) => {
        if (event.type === 'set' && picked)
          setTime(String(picked.getHours()).padStart(2, '0') + ':' + String(picked.getMinutes()).padStart(2, '0'));
      },
    });
  };
  if (locked) return null;
  if (editing) return (
    <WallpaperEditor
      initial={editing}
      aspect={props.aspect}
      tint={themes[props.index][1]}
      cancel={() => setEditing(undefined)}
      save={(value) => { props.background(value); setEditing(undefined); close(); }}
    />
  );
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
      <Pressable accessibilityRole="button" accessibilityLabel="Abrir cámara" className="h-11 w-11 items-center justify-center" onPress={()=>{Keyboard.dismiss();void pick('image');}}>
        <Ionicons name="camera-outline" size={25} color={colors.tealDeep}/>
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
        {panel === 'options' && (
          <>
            <View className="-mx-1 flex-row flex-wrap">
              <Tile icon="camera" label="Cámara" tint="#2F6E6C" run={() => pick('image')} />
              <Tile icon="videocam" label="Video" tint="#C0446A" run={() => pick('video')} />
              <Tile icon="images" label="Galería" tint="#7451A2" run={() => pick('both')} />
              <Tile icon="mic" label="Nota de voz" tint="#D0702F" run={() => {setQuick(false);setPanel('voice');}} />
            </View>
            <View className="my-2 h-px bg-line dark:bg-line-dark" />
            <View className="-mx-1 flex-row flex-wrap">
              <Tile icon="gift" label="Un detalle" tint="#E26D74" run={() => setPanel('love')} />
              <Tile
                icon="time"
                label="Programar"
                tint="#276C99"
                run={() => {
                  setDate(new Date());
                  setPanel('schedule');
                  void list();
                }}
              />
              <Tile
                icon="hourglass"
                label="Temporales"
                tint="#8A6A1F"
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
              <Tile
                icon="color-palette"
                label="Personalizar"
                tint="#32704B"
                run={() => {
                  setName(props.name);
                  setPanel('style');
                }}
              />
            </View>
          </>
        )}
        {panel === 'timer' && (
          <>
            <View className="mb-3 flex-row rounded-2xl bg-teal-soft p-3 dark:bg-teal-soft-dark">
              <Ionicons
                name="information-circle"
                size={18}
                color={colors.tealDeep}
                style={{ marginRight: 8, marginTop: 1 }}
              />
              <Txt variant="caption" tone="teal" className="flex-1 text-[13px] leading-[18px]">
                Los mensajes nuevos desaparecerán para los dos desde que se envían. Los anteriores conservan su
                duración.
              </Txt>
            </View>
            {timerOptions.map(([h, label, hint]) => (
              <Row
                key={h}
                icon={h === 0 ? 'infinite' : 'hourglass-outline'}
                label={label}
                hint={hint}
                selected={hours === h}
                run={async () => {
                  if (h === hours || working) return;
                  setWorking(true);
                  const { error } = await supabase.rpc('chat_set_timer', {
                    cid: props.couple,
                    hours_value: h,
                  });
                  setWorking(false);
                  if (error) return Alert.alert('No se pudo cambiar el temporizador.');
                  setHours(h);
                  setPanel('');
                }}
              />
            ))}
          </>
        )}
        {panel === 'love' && (
          <>
            <Txt tone="muted" className="mb-3">
              Se envía al instante como mensaje.
            </Txt>
            <View className="-mx-1 flex-row flex-wrap">
              {gestures.map((g) => {
                const [emoji, ...rest] = g.split(' ');
                return (
                  <Pressable
                    key={g}
                    accessibilityRole="button"
                    accessibilityLabel={rest.join(' ')}
                    onPress={() => {
                      props.send(g);
                      close();
                    }}
                    className="w-1/2 p-1 active:opacity-60"
                  >
                    <View className="items-center rounded-2xl border border-line bg-paper px-2 py-4 dark:border-line-dark dark:bg-paper-dark">
                      <Txt style={{ fontSize: 30, lineHeight: 38 }} accessibilityElementsHidden>
                        {emoji}
                      </Txt>
                      <Txt className="mt-1 text-center text-[13px] font-semibold">{rest.join(' ')}</Txt>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
        {panel === 'style' && (
          <>
            <Label>Color del chat</Label>
            <View className="flex-row flex-wrap">
              {themes.map(([label, color], i) => {
                const active = props.index === i;
                return (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected: active }}
                    onPress={() => props.customize(i, props.size, name)}
                    className="w-1/4 items-center py-1.5"
                  >
                    <View
                      className="items-center justify-center rounded-full"
                      style={{
                        width: 50,
                        height: 50,
                        borderWidth: 3,
                        borderColor: active ? color : 'transparent',
                      }}
                    >
                      <View
                        className="items-center justify-center rounded-full"
                        style={{
                          width: 38,
                          height: 38,
                          backgroundColor: color,
                        }}
                      >
                        {active ? <Ionicons name="checkmark" size={20} color="#FFFFFF" /> : null}
                      </View>
                    </View>
                    <Txt
                      variant="caption"
                      tone={active ? 'default' : 'muted'}
                      className="mt-1 text-center"
                      numberOfLines={1}
                    >
                      {label}
                    </Txt>
                  </Pressable>
                );
              })}
            </View>
            <Label>Tamaño del texto</Label>
            <View className="flex-row rounded-2xl bg-paper p-1 dark:bg-paper-dark">
              {[
                [14, 'Pequeño'],
                [16, 'Normal'],
                [19, 'Grande'],
              ].map(([s, label]) => {
                const active = s === props.size;
                return (
                  <Pressable
                    key={s}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => props.customize(props.index, s as number, name)}
                    className="flex-1 items-center rounded-xl py-2"
                    style={active ? { backgroundColor: colors.card, elevation: 2 } : undefined}
                  >
                    <Txt
                      style={{
                        fontSize: s as number,
                        fontWeight: '700',
                        color: active ? colors.tealDeep : colors.muted,
                      }}
                    >
                      Aa
                    </Txt>
                    <Txt variant="caption" tone={active ? 'teal' : 'muted'}>
                      {label}
                    </Txt>
                  </Pressable>
                );
              })}
            </View>
            <Label>Fondo</Label>
            <View className="flex-row items-center">
              {props.wallpaper ? (
                <Image
                  source={{ uri: props.wallpaper.uri }}
                  style={{
                    width: 54,
                    height: 72,
                    borderRadius: 12,
                    marginRight: 12,
                  }}
                />
              ) : (
                <View
                  className="mr-3 items-center justify-center rounded-xl border border-dashed border-line dark:border-line-dark"
                  style={{ width: 54, height: 72 }}
                >
                  <Ionicons name="image-outline" size={22} color={colors.muted} />
                </View>
              )}
              <View className="flex-1">
                <Button
                  size="sm"
                  variant="secondary"
                  icon="images-outline"
                  title={props.wallpaper ? 'Cambiar fondo' : 'Elegir de la galería'}
                  onPress={async () => {
                    try {
                      const result = await Picker.launchImageLibraryAsync({
                        mediaTypes: ['images'],
                        quality: 1,
                      });
                      if (result.canceled) return;
                      const photo = await manipulateAsync(result.assets[0].uri, [{ resize: { width: 720 } }], {
                        format: SaveFormat.JPEG,
                        compress: 0.6,
                        base64: true,
                      });
                      void deleteAsync(photo.uri, { idempotent: true }).catch(() => {});
                      if (!photo.base64 || photo.base64.length > 800000) throw Error();
                      setEditing({...wallpaper('data:image/jpeg;base64,'+photo.base64),zoom:1.15});
                    } catch {
                      Alert.alert('Prueba con otra foto para el fondo.');
                    }
                  }}
                />
                {props.wallpaper ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="trash-outline"
                    title="Quitar fondo"
                    className="mt-1"
                    onPress={() => props.background()}
                  />
                ) : null}
              </View>
            </View>
            {props.wallpaper&&<Button title="Ajustar posición y opacidad" size="sm" icon="options-outline" className="mt-2" onPress={()=>setEditing(props.wallpaper)}/>}
            <Label>Apodo de tu pareja</Label>
            <TextInput
              style={field}
              value={name}
              onChangeText={setName}
              maxLength={28}
              placeholder="Nombre de tu pareja"
              placeholderTextColor={colors.muted}
            />
            <Txt variant="caption" tone="muted" className="mb-3">
              Solo se ve en este teléfono.
            </Txt>
            <Button
              title="Guardar"
              icon="checkmark"
              onPress={() => {
                props.customize(props.index, props.size, name);
                close();
              }}
            />
          </>
        )}
        {panel === 'schedule' && (
          <>
            <View className="mb-3 rounded-2xl bg-paper p-3.5 dark:bg-paper-dark">
              <Txt variant="overline" tone="muted" className="mb-1">
                Mensaje
              </Txt>
              <Txt numberOfLines={4} tone={props.text.trim() ? 'default' : 'muted'}>
                {props.text.trim() || 'Escribe el mensaje en el chat y vuelve aquí para programarlo.'}
              </Txt>
            </View>
            <DatePickerField value={date} onChange={setDate} label="Fecha" />
            {Platform.OS !== 'android' ? (
              <TextInput value={time} style={field} onChangeText={setTime} maxLength={5} placeholder="HH:mm" />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'Hora ' + time}
                onPress={pickTime}
                className="my-2 flex-row items-center rounded-2xl border border-line px-3.5 py-3 active:opacity-70 dark:border-line-dark"
              >
                <Ionicons name="time-outline" size={20} color={colors.tealDeep} />
                <View className="ml-3 flex-1">
                  <Txt variant="caption" tone="muted">
                    Hora
                  </Txt>
                  <Txt className="text-[17px] font-semibold">{time}</Txt>
                </View>
                <Txt tone="teal" className="font-semibold">
                  Cambiar
                </Txt>
              </Pressable>
            )}
            <Button
              title="Programar mensaje"
              icon="paper-plane"
              loading={working}
              disabled={!props.text.trim()}
              onPress={schedule}
              className="mt-2"
            />
            {plans.length > 0 && <Label>Programados</Label>}
            {plans.map((p) => (
              <View
                key={p.id}
                className="mb-2 flex-row items-center rounded-2xl border border-line px-3.5 py-3 dark:border-line-dark"
              >
                <View className="mr-3 h-9 w-9 items-center justify-center rounded-full bg-teal-soft dark:bg-teal-soft-dark">
                  <Ionicons name="calendar" size={17} color={colors.tealDeep} />
                </View>
                <View className="flex-1 pr-2">
                  <Txt variant="caption" tone="teal" className="font-semibold">
                    {new Date(p.due_at).toLocaleString([], {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Txt>
                  <Txt numberOfLines={2}>{p.body}</Txt>
                </View>
                <Pressable
                  accessibilityLabel="Cancelar envío"
                  hitSlop={8}
                  className="h-9 w-9 items-center justify-center rounded-full bg-coral-soft dark:bg-coral-soft-dark"
                  onPress={async () => {
                    const { data, error } = await supabase.from('chat_scheduled').delete().eq('id', p.id).select('id');
                    if (error || !data?.length) Alert.alert('No se pudo cancelar. Comprueba si ya se envió.');
                    void list();
                  }}
                >
                  <Ionicons name="close" size={18} color={colors.coral} />
                </Pressable>
              </View>
            ))}
          </>
        )}
        {panel === 'voice' && (
          <Recorder signal={props.signal} quick={quick}
            cancel={close}
            ready={(a) => {
              setFiles([a]);
              setPanel('preview');
            }}
          />
        )}
        {panel === 'preview' && first && (
          <>
            <View className="mb-3 overflow-hidden rounded-2xl bg-paper dark:bg-paper-dark">
              {first.type === 'voice' ? (
                <View className="p-3">
                  <Voice uri={first.uri} />
                </View>
              ) : first.type === 'video' ? (
                <VideoCover uri={first.uri} />
              ) : (
                <Image source={{ uri: first.uri }} style={{ height: 240 }} resizeMode="contain" />
              )}
            </View>
            {files.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3">
                {files.map((f, i) => (
                  <Pressable
                    key={f.uri}
                    accessibilityLabel={'Ver archivo ' + (i + 1)}
                    onPress={() => {
                      if (progress === null) setFiles([f, ...files.filter((_, j) => j !== i)]);
                    }}
                    className="mr-2"
                  >
                    <View
                      className="overflow-hidden rounded-xl"
                      style={{
                        borderWidth: 2,
                        borderColor: i === 0 ? colors.teal : 'transparent',
                      }}
                    >
                      {f.type === 'image' ? (
                        <Image source={{ uri: f.uri }} style={{ width: 56, height: 56 }} />
                      ) : (
                        <View className="items-center justify-center bg-ink" style={{ width: 56, height: 56 }}>
                          <Ionicons name="videocam" size={20} color="#FFFFFF" />
                        </View>
                      )}
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            {files.some((f) => f.type === 'image') && (
              <Toggle
                icon="sparkles-outline"
                label="Alta calidad (HD)"
                hint="Más nitidez, tarda más en subir"
                value={hd}
                change={() => setHd(!hd)}
              />
            )}
            <Toggle
              icon="eye-off-outline"
              label="Ver una sola vez"
              hint={
                once
                  ? 'Tu pareja podrá abrirlo solo una vez. Caduca en máx. 7 días. Otra cámara aún podría fotografiarlo.'
                  : 'Desaparece después de que tu pareja lo abra'
              }
              value={once}
              change={() => {
                if (progress === null) setOnce(!once);
              }}
            />
            {!once && (
              <TextInput
                style={field}
                value={caption}
                editable={progress === null}
                onChangeText={setCaption}
                maxLength={2000}
                placeholder="Añade una descripción…"
                placeholderTextColor={colors.muted}
              />
            )}
            {progress !== null && (
              <View className="my-2 h-2 overflow-hidden rounded-full bg-line dark:bg-line-dark">
                <View className="h-2 rounded-full bg-teal dark:bg-teal-dark" style={{ width: `${progress}%` }} />
              </View>
            )}
            <View className="mt-2 flex-row">
              <Button title="Cancelar" variant="outline" onPress={close} className="mr-2 flex-1" />
              <Button
                title={progress === null ? (files.length > 1 ? 'Enviar ' + files.length : 'Enviar') : progress + ' %'}
                icon="send"
                loading={progress !== null && progress === 0}
                onPress={submit}
                className="flex-[2]"
              />
            </View>
          </>
        )}
      </BottomSheet>
    </>
  );
}

function Recorder({ ready, cancel, quick, signal }: { signal:Signal;quick:boolean; ready: (a: Asset) => void; cancel: () => void }) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true }, (status) => {
    if (status.isFinished && status.url && !busy.current && live.current && !status.hasError)
      ready({ uri: status.url, type: 'voice', duration: 300 });
  });
  const state = useAudioRecorderState(recorder, 200);
  useEffect(()=>{
    if(!state.isRecording)return;
    signal('recording');
    const t=setInterval(()=>signal('recording'),3000);
    return ()=>{clearInterval(t);signal(null)};
  },[state.isRecording,signal]);
  const [wave, setWave] = useState<number[]>([]);
  useEffect(() => {
    if (state.isRecording && state.metering != null)
      setWave((prev) => [...prev.slice(-29), Math.max(3, Math.min(40, 40 + (state.metering ?? -40) * 0.65))]);
  }, [state.isRecording, state.durationMillis, state.metering]);
  const autoStarted=useRef(false);
  useEffect(()=>{
    if(quick&&!autoStarted.current){autoStarted.current=true;void change();}
  },[quick]);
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
      } else if (state.isRecording) {
        recorder.pause();
        // Sin esperar al siguiente sondeo del estado
        signal(null);
      }
      else {
        if (!started) {
          if (!(await requestRecordingPermissionsAsync()).granted)
            return Alert.alert('Activa el micrófono en Ajustes.');
          if (!live.current) return;
          await setAudioModeAsync({
            allowsRecording: true,
            playsInSilentMode: true,
          });
          await recorder.prepareToRecordAsync();
          if (!live.current || AppState.currentState !== 'active') {
            await recorder.stop().catch(() => undefined);
            return;
          }
          setStarted(true);
        }
        recorder.record({
          forDuration: Math.max(1, 300 - state.durationMillis / 1000),
        });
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
    <View className="items-center">
      <Txt className="mt-1 text-[34px] font-semibold" style={{ fontVariant: ['tabular-nums'], lineHeight: 44 }}>
        {clock(state.durationMillis / 1000)}
      </Txt>
      <Txt variant="caption" tone="muted">
        {state.isRecording ? 'Grabando… máx. 5:00' : started ? 'En pausa' : 'Máximo 5 minutos'}
      </Txt>
      <View className="my-4 h-12 flex-row items-center justify-center">
        {(wave.length ? wave : Array.from({ length: 30 }, () => 4)).map((h, i) => (
          <View
            key={i}
            style={{
              width: 4,
              borderRadius: 2,
              marginHorizontal: 1.5,
              height: h,
              backgroundColor: state.isRecording ? '#4F9A98' : '#A9C9C8',
            }}
          />
        ))}
      </View>
      {(!started || hold.current) && (
        <Pressable
          accessibilityLabel="Mantener pulsado para grabar"
          className="items-center"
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
          <View
            className="items-center justify-center rounded-full bg-teal dark:bg-teal-fill"
            style={{ width: 84, height: 84, elevation: 4 }}
          >
            <Ionicons name="mic" size={38} color="#FFFFFF" />
          </View>
          <Txt variant="caption" tone="muted" className="mt-2 text-center">
            Mantén pulsado para grabar{'\n'}← desliza para cancelar · ↑ para soltar
          </Txt>
        </Pressable>
      )}
      <View className="mt-4 w-full flex-row">
        <Button
          title={state.isRecording ? 'Pausar' : started ? 'Continuar' : 'Grabar'}
          icon={state.isRecording ? 'pause' : 'mic'}
          variant={started ? 'outline' : 'secondary'}
          onPress={() => change()}
          className={started ? 'mr-2 flex-1' : 'flex-1'}
        />
        {started && <Button title="Terminar" icon="checkmark" onPress={() => change(true)} className="flex-1" />}
      </View>
    </View>
  );
}
