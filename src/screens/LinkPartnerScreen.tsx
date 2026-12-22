import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';
import { AvatarFace } from '../components/Avatar';
import { CodeActions } from '../components/CodeActions';
import { Button, Card, Input, Screen, Txt } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { linkWithCode } from '../services/db';
import { firstName, formatInviteCode, normalizeInviteCode } from '../utils/format';
import { success, warning } from '../utils/haptics';
import { friendly } from '../utils/errors';

export default function LinkPartnerScreen() {
  const { userDoc, signOutUser } = useAuth();
  const { pendingCode, pendingError, retryPending } = useCouple();
  const { colors } = useTheme();
  const [code, setCode] = useState('');
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const link = async () => {
    if (!userDoc) return;
    setError(null);
    setLinking(true);
    try {
      await linkWithCode(userDoc.uid, code);
      success();
    } catch (e) {
      warning();
      setError(friendly(e));
    } finally {
      setLinking(false);
    }
  };

  const confirmSignOut = () =>
    Alert.alert('Cerrar sesión', '¿Quieres usar otra cuenta de Google?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cerrar sesión', style: 'destructive', onPress: () => signOutUser() },
    ]);

  return (
    <Screen scroll>
      <Txt variant="overline" tone="teal">
        Paso 1 de 2
      </Txt>
      <Txt variant="display" className="mt-1">
        ¡Conecta con tu pareja!
      </Txt>
      <Txt tone="muted" className="mt-2">
        Hola, {firstName(userDoc?.displayName, '')}. Comparte tu código o escribe el de tu pareja: con uno basta.
      </Txt>

      <Card className="mt-6 items-center">
        <Txt variant="overline" tone="muted">
          Tu código
        </Txt>
        {pendingCode ? (
          <Txt variant="display" className="my-3 font-display-bold tracking-[4px]" selectable>
            {formatInviteCode(pendingCode)}
          </Txt>
        ) : pendingError ? (
          <View className="my-3 items-center">
            <Txt tone="coral" className="text-center">
              {pendingError}
            </Txt>
            <Button title="Reintentar" variant="ghost" size="sm" onPress={retryPending} />
          </View>
        ) : (
          <ActivityIndicator className="my-5" color={colors.teal} />
        )}
        <View className="w-full">
          <CodeActions code={pendingCode} />
        </View>
        <View className="mt-3 flex-row items-center">
          <View className="mr-2 h-2 w-2 rounded-full bg-teal dark:bg-teal-dark" />
          <Txt variant="caption" tone="muted">
            Esperando a que tu pareja lo ingrese…
          </Txt>
        </View>
      </Card>

      <View className="my-4 items-center">
        <Ionicons name="swap-vertical" size={22} color={colors.muted} />
      </View>

      <Card>
        <Txt variant="heading">Introduce el código de tu pareja</Txt>
        <Input
          value={code}
          onChangeText={(t) => setCode(t.toUpperCase())}
          placeholder="Ej. LV74-92AB"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={9}
          className="mt-3 text-center text-xl font-semibold tracking-[3px]"
          returnKeyType="go"
          onSubmitEditing={link}
        />
        {error ? (
          <Txt tone="coral" className="mt-2">
            {error}
          </Txt>
        ) : null}
        <Button
          title="Vincular ahora"
          icon="heart"
          onPress={link}
          loading={linking}
          disabled={normalizeInviteCode(code).length !== 8}
          className="mt-3"
        />
      </Card>

      <View className="mt-8 flex-row items-center justify-center">
        <AvatarFace avatarId="mar" mood="happy" size={64} />
        <Ionicons name="swap-horizontal" size={22} color={colors.coral} style={{ marginHorizontal: 12 }} />
        <AvatarFace avatarId="luna" mood="in_love" size={64} />
      </View>
      <Txt variant="caption" tone="muted" className="mt-3 text-center">
        Después elegirán su avatar y la fecha en que empezó todo.
      </Txt>

      <Pressable onPress={confirmSignOut} className="mt-8 items-center" hitSlop={8}>
        <Txt variant="caption" tone="muted" className="underline">
          ¿No es tu cuenta? Cerrar sesión
        </Txt>
      </Pressable>
    </Screen>
  );
}
