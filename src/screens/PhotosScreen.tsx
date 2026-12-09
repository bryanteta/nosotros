import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { CameraView, type CameraType, type FlashMode, useCameraPermissions } from 'expo-camera';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, Image, Modal, Pressable, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Input, Screen, SectionTitle, Txt } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { imageUrl } from '../config/cloudinary';
import { deleteInstantPhoto, subscribePhotos, uploadInstantPhoto } from '../services/firebase';
import type { InstantPhoto } from '../types';
import { daysBetween, formatRelative, tsToDate } from '../utils/date';
import { firstName } from '../utils/format';
import { success, tapLight, tapMedium } from '../utils/haptics';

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

function PhotoGrid({ photos, onOpen }: { photos: InstantPhoto[]; onOpen: (p: InstantPhoto) => void }) {
  return (
    <View className="flex-row flex-wrap">
      {photos.map((p, i) => (
        <Pressable
          key={p.id}
          onPress={() => onOpen(p)}
          accessibilityLabel={p.caption || 'Foto'}
          style={{ width: THUMB, height: THUMB, marginRight: i % 3 === 2 ? 0 : 8, marginBottom: 8 }}
          className="overflow-hidden rounded-lg bg-line dark:bg-line-dark"
        >
          <Image source={{ uri: imageUrl(p.imageUrl, 400) }} style={{ width: '100%', height: '100%' }} />
        </Pressable>
      ))}
    </View>
  );
}

export default function PhotosScreen() {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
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
  const [viewer, setViewer] = useState<InstantPhoto | null>(null);

  const removePhoto = (photo: InstantPhoto) => {
    if (!couple) return;
    Alert.alert('Borrar foto', 'Se borrará para los dos. ¿Continuar?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () => {
          setViewer(null);
          deleteInstantPhoto(couple.coupleId, photo).catch((e: Error) => Alert.alert('No se pudo borrar', e.message));
        },
      },
    ]);
  };

  const coupleId = couple?.coupleId;
  useEffect(() => {
    if (!coupleId) return undefined;
    return subscribePhotos(coupleId, setPhotos);
  }, [coupleId]);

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
      Alert.alert('No se pudo tomar la foto', (e as Error).message);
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
      Alert.alert('No se pudo enviar', (e as Error).message);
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
            Necesitamos tu permiso para usar la cámara y enviar fotos instantáneas.
          </Txt>
          <Button title="Permitir cámara" size="sm" onPress={requestPermission} className="mt-4" />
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
            className="h-20 w-20 items-center justify-center rounded-full border-4 border-teal active:opacity-80"
          >
            <View className="h-16 w-16 items-center justify-center rounded-full bg-teal">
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
      {today.length ? <PhotoGrid photos={today} onOpen={setViewer} /> : <Txt tone="muted">Aún no hay fotos hoy. ¡Manda la primera! 📸</Txt>}

      {week.length ? (
        <>
          <SectionTitle>Esta semana</SectionTitle>
          <PhotoGrid photos={week} onOpen={setViewer} />
        </>
      ) : null}

      {older.length ? (
        <>
          <SectionTitle>Anteriores</SectionTitle>
          <PhotoGrid photos={older} onOpen={setViewer} />
        </>
      ) : null}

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
            <Txt tone="white" className="px-6 pb-6 text-center text-[17px]">
              {viewer.caption}
            </Txt>
          ) : null}
        </View>
      </Modal>
    </Screen>
  );
}
