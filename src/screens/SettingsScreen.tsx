import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useState } from 'react';
import { Alert, Image, Pressable, View } from 'react-native';
import { StorageCard } from '../components/StorageCard';
import { PrivacySecurityCard } from '../components/PrivacySecurityCard';
import { AvatarFace } from '../components/Avatar';
import { AvatarPicker } from '../components/AvatarPicker';
import { BottomSheet } from '../components/BottomSheet';
import { CodeActions } from '../components/CodeActions';
import { DatePickerField } from '../components/DatePickerField';
import { PartnerSheet } from '../components/PartnerSheet';
import { NotificationTestCard } from '../components/NotificationTestCard';
import { Button, Card, Divider, Screen, Txt } from '../components/ui';
import { getAvatar } from '../constants/avatars';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { cloudinaryEnabled } from '../config/cloudinary';
import { clearLocalChat } from '../services/localData';
import { migrateBase64Photos, notifyPartner, unlinkCouple, updateAnniversary, updateAvatar } from '../services/db';
import { formatLongDate, tsToDate } from '../utils/date';
import { firstName, formatInviteCode } from '../utils/format';
import { success, tapLight, warning } from '../utils/haptics';
import { friendly } from '../utils/errors';

function CardHeader({ icon, color, title }: { icon: React.ComponentProps<typeof Ionicons>['name']; color: string; title: string }) {
  return (
    <View className="mb-3 flex-row items-center">
      <Ionicons name={icon} size={20} color={color} />
      <Txt variant="heading" className="ml-2">
        {title}
      </Txt>
    </View>
  );
}

export default function SettingsScreen() {
  const navigation = useNavigation();
  const { userDoc, signOutUser, deleteAccount } = useAuth();
  const [migrating, setMigrating] = useState(false);
  const { couple, partner } = useCouple();
  const { colors, mode, setMode } = useTheme();
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const anniversary = tsToDate(couple?.anniversaryDate) ?? new Date();

  const changeAnniversary = (date: Date) => {
    if (!couple) return;
    updateAnniversary(couple.coupleId, date)
      .then(() => {
        success();
        if (userDoc) {
          notifyPartner({ sender: userDoc, partner, kind: 'anniversary', emoji: '💞', title: 'cambió la fecha de su aniversario', body: formatLongDate(date) });
        }
      })
      .catch((e: Error) => Alert.alert('No se pudo guardar la fecha', friendly(e)));
  };

  const confirmUnlink = () => {
    if (!userDoc || !couple) return;
    warning();
    Alert.alert(
      'Desvincular pareja',
      `Se desconectarán tú y ${firstName(partner?.displayName)} y se borrará para los dos todo lo compartido: estados, calendario, toques, fotos y el chat. No se puede deshacer. ¿Continuar?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Desvincular',
          style: 'destructive',
          onPress: () =>
            unlinkCouple(userDoc.uid, couple.coupleId)
              .then(clearLocalChat)
              .catch((e: Error) => Alert.alert('Error', friendly(e))),
        },
      ],
    );
  };

  const confirmDeleteAccount = () => {
    warning();
    const steps = couple
      ? `Primero te desvincularás de ${firstName(partner?.displayName)} y se borrará todo lo compartido. Luego se borrará tu cuenta.`
      : 'Se borrará tu perfil y tu cuenta.';
    Alert.alert('Eliminar mi cuenta', `${steps} No se puede deshacer.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Continuar',
        style: 'destructive',
        onPress: () =>
          Alert.alert('¿Seguro?', 'Esta es la última confirmación.', [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Eliminar para siempre',
              style: 'destructive',
              onPress: async () => {
                try {
                  if (userDoc && couple) await unlinkCouple(userDoc.uid, couple.coupleId);
                  await deleteAccount();
                } catch (e) {
                  Alert.alert('No se pudo eliminar la cuenta', friendly(e));
                }
              },
            },
          ]),
      },
    ]);
  };

  const migratePhotos = async () => {
    if (!couple) return;
    setMigrating(true);
    try {
      const n = await migrateBase64Photos(couple.coupleId);
      success();
      Alert.alert('Listo', n ? `Se pasaron ${n} fotos a la nube.` : 'No había fotos viejas por pasar.');
    } catch (e) {
      Alert.alert('No se pudieron pasar las fotos', friendly(e));
    } finally {
      setMigrating(false);
    }
  };

  const confirmSignOut = () => {
    warning();
    Alert.alert('Cerrar sesión', 'Dejarás de recibir los toques de tu pareja en este teléfono. ¿Cerrar sesión?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cerrar sesión', style: 'destructive', onPress: () => signOutUser() },
    ]);
  };

  return (
    <Screen scroll>
      <View className="mb-5 flex-row items-center">
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} accessibilityLabel="Volver" className="w-10">
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Txt variant="title" className="flex-1 text-center">
          Ajustes
        </Txt>
        <View className="w-10" />
      </View>

      {/* Cuenta con Google */}
      <Card>
        <CardHeader icon="logo-google" color="#4285F4" title="Cuenta de Google" />
        <Divider className="mb-3" />
        <View className="flex-row items-center">
          <View className="h-14 w-14 overflow-hidden rounded-full border border-line dark:border-line-dark">
            {userDoc?.photoURL ? (
              <Image source={{ uri: userDoc.photoURL }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <AvatarFace avatarId={userDoc?.avatarId} size={56} />
            )}
          </View>
          <View className="ml-3 flex-1">
            <Txt className="text-[17px] font-semibold">{userDoc?.displayName}</Txt>
            <Txt tone="muted" numberOfLines={1}>
              {userDoc?.email}
            </Txt>
            <View className="mt-1 flex-row items-center">
              <View className="mr-1.5 h-2 w-2 rounded-full" style={{ backgroundColor: colors.success }} />
              <Txt variant="caption" tone="muted">
                Conectado con Google
              </Txt>
            </View>
          </View>
        </View>
      </Card>

      {/* Código de pareja */}
      <Card className="mt-4">
        <CardHeader icon="heart-circle" color={colors.coral} title="Código de pareja" />
        <View className="mb-3 self-start rounded-lg bg-teal-soft px-4 py-2 dark:bg-teal-soft-dark">
          <Txt variant="title" className="font-display-bold tracking-[3px]" selectable>
            ❤️ {formatInviteCode(couple?.inviteCode)}
          </Txt>
        </View>
        <CodeActions code={couple?.inviteCode ?? null} />
        <View className="mt-3 flex-row items-center justify-between">
          <Pressable
            onPress={() => setProfileOpen(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Perfil de ${firstName(partner?.displayName)}`}
            className="mr-3 shrink flex-row items-center active:opacity-70"
          >
            <Ionicons name="checkmark-circle" size={18} color={colors.success} />
            <Txt tone="muted" className="ml-1.5 shrink">
              Vinculado con {firstName(partner?.displayName)}
            </Txt>
            <Ionicons name="chevron-forward" size={15} color={colors.muted} />
          </Pressable>
          <Pressable onPress={confirmUnlink} hitSlop={8} accessibilityRole="button">
            <Txt variant="caption" tone="coral" className="font-semibold">
              Desvincular
            </Txt>
          </Pressable>
        </View>
      </Card>

      <NotificationTestCard />

      {/* Inicio de la relación */}
      <Card className="mt-4">
        <CardHeader icon="heart" color={colors.coral} title="Inicio de la relación" />
        <DatePickerField value={anniversary} onChange={changeAnniversary} maximumDate={new Date()} />
        <Txt variant="caption" tone="muted" className="mt-2">
          Al cambiarla, el contador se actualiza para los dos al instante.
        </Txt>
      </Card>

      {/* Mi avatar */}
      <Card className="mt-4">
        <Pressable onPress={() => setAvatarOpen(true)} className="flex-row items-center" accessibilityRole="button">
          <AvatarFace avatarId={userDoc?.avatarId} mood={userDoc?.currentMood} size={48} />
          <View className="ml-3 flex-1">
            <Txt className="font-semibold">Mi avatar: {getAvatar(userDoc?.avatarId).name}</Txt>
            <Txt variant="caption" tone="muted">
              Así te ve tu pareja en su pantalla de inicio
            </Txt>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>
      </Card>

      <PrivacySecurityCard />

      <StorageCard />

      {cloudinaryEnabled() ? (
        <Card className="mt-4">
          <CardHeader icon="cloud-upload-outline" color={colors.teal} title="Fotos viejas" />
          <Txt tone="muted" className="mb-3">
            Pasa a la nube las fotos guardadas antes de Cloudinary para que la galería cargue más rápido.
          </Txt>
          <Button title="Pasar fotos a la nube" icon="cloud-upload-outline" variant="secondary" loading={migrating} onPress={migratePhotos} />
        </Card>
      ) : null}

      {/* Controles inferiores */}
      <View className="mt-8 flex-row items-center justify-between">
        <Button title="Cerrar sesión" icon="log-out-outline" variant="danger" onPress={confirmSignOut} />
        <View className="flex-row rounded-full border border-line bg-card p-1 dark:border-line-dark dark:bg-card-dark">
          {(['light', 'dark'] as const).map((m) => {
            const active = mode === m;
            return (
              <Pressable
                key={m}
                onPress={() => {
                  tapLight();
                  setMode(m);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={m === 'light' ? 'Modo claro' : 'Modo oscuro'}
                className="h-10 w-14 items-center justify-center rounded-full"
                style={{ backgroundColor: active ? colors.tealSoft : 'transparent' }}
              >
                <Ionicons
                  name={m === 'light' ? 'sunny' : 'moon'}
                  size={20}
                  color={active ? (m === 'light' ? '#F2B53A' : colors.tealDeep) : colors.muted}
                />
              </Pressable>
            );
          })}
        </View>
      </View>

      <Pressable onPress={confirmDeleteAccount} hitSlop={8} accessibilityRole="button" className="mt-8 items-center">
        <Txt variant="caption" tone="coral" className="font-semibold">
          Eliminar mi cuenta
        </Txt>
      </Pressable>

      <Txt variant="caption" tone="muted" className="mt-4 text-center">
        Nosotros · v1.0
      </Txt>

      <PartnerSheet visible={profileOpen} onClose={() => setProfileOpen(false)} />
      <BottomSheet visible={avatarOpen} onClose={() => setAvatarOpen(false)} title="Elige tu avatar">
        <AvatarPicker
          selected={userDoc?.avatarId ?? ''}
          onSelect={(id) => {
            if (!userDoc) return;
            updateAvatar(userDoc.uid, id)
              .then(() => {
                success();
                notifyPartner({ sender: userDoc, partner, kind: 'avatar', emoji: '✨', title: 'tiene nuevo look', body: 'Toca para ver su nuevo avatar' });
                setAvatarOpen(false);
              })
              .catch((e: Error) => Alert.alert('Error', friendly(e)));
          }}
        />
      </BottomSheet>
    </Screen>
  );
}
