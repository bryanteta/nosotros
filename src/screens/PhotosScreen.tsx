import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { CameraView, type CameraType, type FlashMode, useCameraPermissions } from 'expo-camera';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, Image, Modal, Pressable, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Input, Screen, SectionTitle, Txt } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { imageUrl } from '../config/cloudinary';
import {
  PHOTOS_PAGE,
  REACTIONS,
  deleteInstantPhoto,
  subscribePhotos,
  togglePhotoReaction,
  uploadInstantPhoto,
} from '../services/db';
import { canSaveToGallery, saveToGallery } from '../services/saveImage';
import { ImagePicker } from '../utils/optionalNative';
import type { InstantPhoto } from '../types';
import { daysBetween, formatRelative, tsToDate } from '../utils/date';
import { firstName } from '../utils/format';
import { openSettings } from '../utils/permissions';
import { success, tapLight, tapMedium } from '../utils/haptics';
import { useCaptureGuard } from '../hooks/useCaptureGuard';
import { friendly } from '../utils/errors';

const SCREEN_W = Dimensions.get('window').width;
const VIEWFINDER = SCREEN_W - 40;
const THUMB = (SCREEN_W - 40 - 16) / 3;
const CAPTION_MAX = 60;
const FLASH_CYCLE: FlashMode[] = ['off', 'on', 'auto'];
const FLASH_ICON: Record<FlashMode, 'flash-off' | 'flash' | 'flash-outline'> = {
  off: 'flash-off',
  on: 'flash',
  auto: 'flash-outline',
};

/** Emojis de reacción agrupados con su conteo: "❤️2 😂" */
function reactionSummary(reactions: Record<string, string> | undefined): { emoji: string; count: number }[] {
  const counts = new Map<string, number>();
  Object.values(reactions ?? {}).forEach((e) => counts.set(e, (counts.get(e) ?? 0) + 1));
  return [...counts.entries()].map(([emoji, count]) => ({ emoji, count }));
}

function PhotoGrid({
  photos,
  onOpen,
  onReact,
}: {
  photos: InstantPhoto[];
  onOpen: (p: InstantPhoto) => void;
  onReact: (p: InstantPhoto) => void;
}) {
  return (
    <View className="flex-row flex-wrap">
      {photos.map((p, i) => {
        const summary = reactionSummary(p.reactions);
        return (
          <Pressable
            key={p.id}
            onPress={() => onOpen(p)}
            onLongPress={() => onReact(p)}
            delayLongPress={300}
            accessibilityLabel={p.caption || 'Foto'}
            accessibilityHint="Mantén presionado para reaccionar"
            style={{ width: THUMB, height: THUMB, marginRight: i % 3 === 2 ? 0 : 8, marginBottom: 8 }}
            className="overflow-hidden rounded-lg bg-line dark:bg-line-dark"
          >
            <Image source={{ uri: imageUrl(p.imageUrl, 400) }} style={{ width: '100%', height: '100%' }} />
            {summary.length ? (
              <View className="absolute bottom-1 left-1 flex-row rounded-full bg-black/55 px-1.5 py-0.5">
                {summary.map((r) => (
                  <Text key={r.emoji} className="text-[11px] text-white">
                    {r.emoji}
                    {r.count > 1 ? r.count : ''}
                  </Text>
                ))}
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function ReactionBar({ photo, myUid, onPick }: { photo: InstantPhoto; myUid?: string; onPick: (emoji: string) => void }) {
  const mine = myUid ? photo.reactions?.[myUid] : undefined;
  return (
    <View className="flex-row items-center justify-center rounded-full bg-white/15 px-2 py-1.5">
      {REACTIONS.map((e) => (
        <Pressable
          key={e}
          onPress={() => onPick(e)}
          accessibilityLabel={`Reaccionar ${e}`}
          className={`mx-1 h-11 w-11 items-center justify-center rounded-full ${mine === e ? 'bg-white/35' : ''} active:scale-90`}
        >
          <Text style={{ fontSize: 24 }}>{e}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function PhotosScreen() {
  useCaptureGuard('photos');
  const { userDoc } = useAuth();
  const { couple, partner, unreadPhotos, markPhotosSeen } = useCouple();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [captured, setCaptured] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [taking, setTaking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photos, setPhotos] = useState<InstantPhoto[]>([]);
  const [max, setMax] = useState(PHOTOS_PAGE);
  // Se guarda el id para que el visor muestre los cambios en vivo (reacciones)
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [reactId, setReactId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const viewer = photos.find((p) => p.id === viewerId) ?? null;
  const reactTarget = photos.find((p) => p.id === reactId) ?? null;
  const setViewer = (p: InstantPhoto | null) => setViewerId(p?.id ?? null);

  // Al estar en esta pestaña, las fotos que llegan cuentan como vistas
  useEffect(() => {
    if (isFocused && unreadPhotos > 0) markPhotosSeen();
  }, [isFocused, unreadPhotos, markPhotosSeen]);

  const react = (photo: InstantPhoto, emoji: string) => {
    if (!couple || !userDoc) return;
    tapLight();
    setReactId(null);
    togglePhotoReaction({ coupleId: couple.coupleId, photo, user: userDoc, partner, emoji }).catch((e: Error) =>
      Alert.alert('No se pudo reaccionar', friendly(e)),
    );
  };

  const pickFromGallery = async () => {
    if (!ImagePicker) return;
    tapLight();
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (!res.canceled && res.assets[0]?.uri) setCaptured(res.assets[0].uri);
    } catch (e) {
      Alert.alert('No se pudo abrir la galería', friendly(e));
    }
  };

  const save = async (photo: InstantPhoto) => {
    setSaving(true);
    try {
      if (!(await saveToGallery(photo.imageUrl))) return;
      success();
      Alert.alert('Guardada', 'La foto está en tu galería 📥');
    } catch (e) {
      Alert.alert('No se pudo guardar', friendly(e));
    } finally {
      setSaving(false);
    }
  };

  const removePhoto = (photo: InstantPhoto) => {
    if (!couple) return;
    Alert.alert('Borrar foto', 'Se borrará para los dos. ¿Continuar?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () => {
          setViewer(null);
          deleteInstantPhoto(couple.coupleId, photo).catch((e: Error) => Alert.alert('No se pudo borrar', friendly(e)));
        },
      },
    ]);
  };

  const coupleId = couple?.coupleId;
  useEffect(() => {
    if (!coupleId) return undefined;
    return subscribePhotos(coupleId, setPhotos, undefined, max);
  }, [coupleId, max]);

  const { today, week, older, latestFromPartner } = useMemo(() => {
    const now = new Date();
    const groups = { today: [] as InstantPhoto[], week: [] as InstantPhoto[], older: [] as InstantPhoto[] };
    photos.forEach((p) => {
      const d = tsToDate(p.createdAt) ?? now;
      const diff = daysBetween(d, now);
      if (diff === 0) groups.today.push(p);
      else if (diff < 7) groups.week.push(p);
      else groups.older.push(p);
    });
    return { ...groups, latestFromPartner: photos.find((p) => p.senderId !== userDoc?.uid) ?? null };
  }, [photos, userDoc?.uid]);

  const takePicture = async () => {
    if (!cameraRef.current || taking) return;
    tapMedium();
    setTaking(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.85 });
      if (photo?.uri) setCaptured(photo.uri);
    } catch (e) {
      Alert.alert('No se pudo tomar la foto', friendly(e));
    } finally {
      setTaking(false);
    }
  };

  const discard = () => {
    setCaptured(null);
    setCaption('');
  };

  const sendPhoto = async () => {
    if (!captured || !userDoc || !couple) return;
    setUploading(true);
    try {
      await uploadInstantPhoto({ coupleId: couple.coupleId, sender: userDoc, partner, localUri: captured, caption });
      success();
      discard();
    } catch (e) {
      Alert.alert('No se pudo enviar', friendly(e));
    } finally {
      setUploading(false);
    }
  };

  const author = (p: InstantPhoto) => (p.senderId === userDoc?.uid ? 'Tú' : firstName(partner?.displayName));

  const renderViewfinder = () => {
    if (captured) {
      return (
        <Animated.View entering={FadeIn} style={{ width: VIEWFINDER, height: VIEWFINDER }}>
          <Image source={{ uri: captured }} style={{ width: '100%', height: '100%' }} />
        </Animated.View>
      );
    }
    if (!permission) {
      return <ActivityIndicator color={colors.teal} />;
    }
    if (!permission.granted) {
      return (
        <View className="items-center px-8">
          <Ionicons name="camera-outline" size={40} color={colors.muted} />
          <Txt className="mt-3 text-center" tone="muted">
            {permission.canAskAgain
              ? 'Necesitamos tu permiso para usar la cámara y enviar fotos instantáneas.'
              : 'La cámara está desactivada. Actívala en Ajustes → Permisos.'}
          </Txt>
          <Button title={permission.canAskAgain ? 'Permitir cámara' : 'Abrir ajustes'} size="sm" onPress={permission.canAskAgain ? requestPermission : openSettings} className="mt-4" />
        </View>
      );
    }
    if (!isFocused) return null;
    return (
      <View style={{ width: VIEWFINDER, height: VIEWFINDER }}>
        <CameraView
          ref={cameraRef}
          style={{ flex: 1 }}
          facing={facing}
          flash={flash}
          mirror={facing === 'front'}
        />
        <Pressable
          onPress={() => {
            tapLight();
            setFacing((f) => (f === 'back' ? 'front' : 'back'));
          }}
          accessibilityLabel="Cambiar cámara"
          className="absolute right-3 top-3 h-10 w-10 items-center justify-center rounded-full bg-black/40"
        >
          <Ionicons name="camera-reverse-outline" size={22} color="#FFFFFF" />
        </Pressable>
        {ImagePicker ? (
          <Pressable
            onPress={pickFromGallery}
            accessibilityLabel="Elegir de la galería"
            className="absolute left-3 top-3 h-10 flex-row items-center rounded-full bg-black/40 px-3"
          >
            <Ionicons name="images-outline" size={20} color="#FFFFFF" />
            <Text className="ml-1.5 text-[13px] font-semibold text-white">Galería</Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <Screen scroll>
      <View className="flex-row items-end justify-between">
        <View>
          <Txt variant="overline" tone="teal">
            Fotos instantáneas
          </Txt>
          <Txt variant="display" className="mt-1">
            Este momento
          </Txt>
        </View>
        <Txt variant="caption" tone="muted" className="mb-2">
          {photos.length} {photos.length === 1 ? 'foto' : 'fotos'}
        </Txt>
      </View>

      <View
        className="mt-4 items-center justify-center overflow-hidden rounded-2xl border border-line bg-black/5 dark:border-line-dark dark:bg-white/5"
        style={{ width: VIEWFINDER, height: VIEWFINDER }}
      >
        {renderViewfinder()}
      </View>

      {captured ? (
        <View className="mt-4">
          <Input
            value={caption}
            onChangeText={setCaption}
            maxLength={CAPTION_MAX}
            placeholder="Añade un pie de foto (opcional)"
          />
          <View className="mt-3 flex-row">
            <Button title="Descartar" variant="outline" icon="close" onPress={discard} className="mr-2 flex-1" disabled={uploading} />
            <Button title="Enviar" icon="paper-plane" onPress={sendPhoto} loading={uploading} className="flex-1" />
          </View>
        </View>
      ) : (
        <View className="mt-4 flex-row items-center justify-between px-4">
          <Pressable
            onPress={() => latestFromPartner && setViewer(latestFromPartner)}
            accessibilityLabel="Última foto de tu pareja"
            className="h-12 w-12 overflow-hidden rounded-lg border border-line bg-card dark:border-line-dark dark:bg-card-dark"
          >
            {latestFromPartner ? (
              <Image source={{ uri: imageUrl(latestFromPartner.imageUrl, 800) }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <View className="flex-1 items-center justify-center">
                <Ionicons name="images-outline" size={20} color={colors.muted} />
              </View>
            )}
          </Pressable>
          <Pressable
            onPress={takePicture}
            disabled={!permission?.granted || taking}
            accessibilityLabel="Tomar foto"
            className="h-20 w-20 items-center justify-center rounded-full border-4 border-teal dark:border-teal-fill active:opacity-80"
          >
            <View className="h-16 w-16 items-center justify-center rounded-full bg-teal dark:bg-teal-fill">
              {taking ? <ActivityIndicator color="#FFFFFF" /> : null}
            </View>
          </Pressable>
          <Pressable
            onPress={() => {
              tapLight();
              setFlash((f) => FLASH_CYCLE[(FLASH_CYCLE.indexOf(f) + 1) % FLASH_CYCLE.length]);
            }}
            accessibilityLabel={`Flash: ${flash}`}
            className="h-12 w-12 items-center justify-center rounded-full border border-line bg-card dark:border-line-dark dark:bg-card-dark"
          >
            <Ionicons name={FLASH_ICON[flash]} size={22} color={flash === 'off' ? colors.muted : colors.coral} />
          </Pressable>
        </View>
      )}

      <SectionTitle>Fotos de hoy</SectionTitle>
      {today.length ? <PhotoGrid photos={today} onOpen={setViewer} onReact={(p) => setReactId(p.id)} /> : <Txt tone="muted">Aún no hay fotos hoy. ¡Manda la primera! 📸</Txt>}

      {week.length ? (
        <>
          <SectionTitle>Esta semana</SectionTitle>
          <PhotoGrid photos={week} onOpen={setViewer} onReact={(p) => setReactId(p.id)} />
        </>
      ) : null}

      {older.length ? (
        <>
          <SectionTitle>Anteriores</SectionTitle>
          <PhotoGrid photos={older} onOpen={setViewer} onReact={(p) => setReactId(p.id)} />
        </>
      ) : null}

      {photos.length >= max ? (
        <Button title="Ver más fotos" variant="outline" icon="chevron-down" onPress={() => setMax((n) => n + PHOTOS_PAGE)} className="mt-2" />
      ) : null}
      {photos.length ? (
        <Txt variant="caption" tone="muted" className="mt-3 text-center">
          Mantén presionada una foto para reaccionar
        </Txt>
      ) : null}

      <Modal visible={!!reactTarget} transparent animationType="fade" onRequestClose={() => setReactId(null)}>
        <Pressable className="flex-1 items-center justify-center bg-black/60 px-6" onPress={() => setReactId(null)}>
          {reactTarget ? (
            <>
              <Image
                source={{ uri: imageUrl(reactTarget.imageUrl, 800) }}
                style={{ width: SCREEN_W * 0.7, height: SCREEN_W * 0.7, borderRadius: 16 }}
              />
              <View className="mt-4">
                <ReactionBar photo={reactTarget} myUid={userDoc?.uid} onPick={(e) => react(reactTarget, e)} />
              </View>
            </>
          ) : null}
        </Pressable>
      </Modal>

      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <View className="flex-1 bg-black" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <View className="flex-row items-center justify-between px-5 py-3">
            <View>
              <Txt tone="white" className="font-semibold">
                {viewer ? author(viewer) : ''}
              </Txt>
              <Txt variant="caption" className="text-white/70">
                {viewer ? formatRelative(tsToDate(viewer.createdAt)) : ''}
              </Txt>
            </View>
            <View className="flex-row items-center">
              {viewer && canSaveToGallery() ? (
                <Pressable onPress={() => save(viewer)} disabled={saving} hitSlop={12} accessibilityLabel="Guardar en la galería" className="mr-5">
                  {saving ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="download-outline" size={24} color="#FFFFFF" />}
                </Pressable>
              ) : null}
              {viewer && viewer.senderId === userDoc?.uid ? (
                <Pressable onPress={() => removePhoto(viewer)} hitSlop={12} accessibilityLabel="Borrar foto" className="mr-5">
                  <Ionicons name="trash-outline" size={24} color="#FFFFFF" />
                </Pressable>
              ) : null}
              <Pressable onPress={() => setViewer(null)} hitSlop={12} accessibilityLabel="Cerrar">
                <Ionicons name="close" size={28} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
          <View className="flex-1 justify-center">
            {viewer ? (
              <Image source={{ uri: imageUrl(viewer.imageUrl, 1200) }} style={{ width: SCREEN_W, height: SCREEN_W }} resizeMode="contain" />
            ) : null}
          </View>
          {viewer?.caption ? (
            <Txt tone="white" className="px-6 pb-4 text-center text-[17px]">
              {viewer.caption}
            </Txt>
          ) : null}
          {viewer ? (
            <View className="items-center pb-6">
              <ReactionBar photo={viewer} myUid={userDoc?.uid} onPick={(e) => react(viewer, e)} />
            </View>
          ) : null}
        </View>
      </Modal>
    </Screen>
  );
}
