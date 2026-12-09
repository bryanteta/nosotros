import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useTheme } from '../context/ThemeContext';
import { sendTestPush } from '../services/notifications';
import { firstName } from '../utils/format';
import { success, warning } from '../utils/haptics';
import { Button, Card, Txt } from './ui';

type Result = { ok: boolean; text: string } | null;

function StatusRow({ ok, label }: { ok: boolean; label: string }) {
  const { colors } = useTheme();
  return (
    <View className="mt-1.5 flex-row items-center">
      <Ionicons name={ok ? 'checkmark-circle' : 'close-circle'} size={18} color={ok ? colors.teal : colors.coral} />
      <Txt variant="caption" className="ml-2 flex-1">
        {label}
      </Txt>
    </View>
  );
}

/** Diagnóstico de notificaciones: estado de ambos teléfonos y envío de prueba. */
export function NotificationTestCard() {
  const { userDoc, enableNotifications } = useAuth();
  const { partner } = useCouple();
  const { colors } = useTheme();
  const [busy, setBusy] = useState<'me' | 'partner' | 'enable' | null>(null);
  const [result, setResult] = useState<Result>(null);

  const myToken = userDoc?.pushToken || null;
  const partnerToken = partner?.pushToken || null;
  const partnerName = firstName(partner?.displayName);

  const run = async (who: 'me' | 'partner') => {
    if (!userDoc) return;
    setBusy(who);
    setResult(null);
    const to = who === 'me' ? myToken : partnerToken;
    const r = await sendTestPush(to, {
      title: who === 'me' ? '🔔 Prueba de Nosotros' : `🔔 ${firstName(userDoc.displayName)} está probando las notificaciones`,
      body: who === 'me' ? '¡Las notificaciones funcionan en este teléfono!' : 'Si ves esto, ¡funcionan! 💕',
      data: { kind: 'test' },
    });
    setBusy(null);
    if (r.ok) {
      success();
      setResult({
        ok: true,
        text: who === 'me' ? 'Enviada. Cierra la app y vuelve a probar para ver si te llega afuera.' : `Enviada al teléfono de ${partnerName}.`,
      });
    } else {
      warning();
      setResult({
        ok: false,
        text:
          who === 'me' && !myToken
            ? 'Este teléfono no tiene las notificaciones activadas.'
            : r.error ?? 'No se pudo enviar.',
      });
    }
  };

  const enable = async () => {
    setBusy('enable');
    setResult(null);
    try {
      await enableNotifications();
      success();
      setResult({ ok: true, text: 'Notificaciones activadas en este teléfono.' });
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="mt-4">
      <View className="mb-2 flex-row items-center">
        <Ionicons name="notifications" size={20} color={colors.teal} />
        <Txt variant="heading" className="ml-2">
          Notificaciones
        </Txt>
      </View>
      <StatusRow ok={!!myToken} label={myToken ? 'Este teléfono puede recibirlas' : 'Este teléfono NO está registrado'} />
      <StatusRow
        ok={!!partnerToken}
        label={partnerToken ? `El teléfono de ${partnerName} puede recibirlas` : `${partnerName} todavía no las activó`}
      />

      {!myToken ? (
        <Button title="Activar en este teléfono" icon="notifications" size="sm" className="mt-3" loading={busy === 'enable'} onPress={enable} />
      ) : null}
      <View className="mt-3 flex-row">
        <View className="flex-1 pr-1">
          <Button title="Probar aquí" variant="outline" size="sm" loading={busy === 'me'} onPress={() => run('me')} />
        </View>
        <View className="flex-1 pl-1">
          <Button
            title={`Probar a ${partnerName}`}
            variant="outline"
            size="sm"
            loading={busy === 'partner'}
            onPress={() => run('partner')}
          />
        </View>
      </View>
      {result ? (
        <Txt variant="caption" tone={result.ok ? 'teal' : 'coral'} className="mt-2">
          {result.text}
        </Txt>
      ) : null}
    </Card>
  );
}
