import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { AvatarPicker } from '../components/AvatarPicker';
import { DatePickerField } from '../components/DatePickerField';
import { Button, Card, Screen, Txt } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { completeSetup } from '../services/db';
import { tsToDate } from '../utils/date';
import { firstName } from '../utils/format';
import { success } from '../utils/haptics';
import { friendly } from '../utils/errors';

export default function SetupScreen() {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const [avatarId, setAvatarId] = useState(userDoc?.avatarId || 'luna');
  const [anniversary, setAnniversary] = useState<Date>(() => tsToDate(couple?.anniversaryDate) ?? new Date());
  const [saving, setSaving] = useState(false);

  // Si la pareja ya eligió la fecha, la mostramos
  const coupleDate = tsToDate(couple?.anniversaryDate);
  const coupleDateMs = coupleDate?.getTime();
  useEffect(() => {
    if (coupleDateMs !== undefined) setAnniversary(new Date(coupleDateMs));
  }, [coupleDateMs]);

  const finish = async () => {
    if (!userDoc || !couple) return;
    setSaving(true);
    try {
      await completeSetup(userDoc.uid, couple.coupleId, avatarId, anniversary);
      success();
    } catch (e) {
      Alert.alert('No se pudo guardar', friendly(e));
      setSaving(false);
    }
  };

  return (
    <Screen scroll>
      <Txt variant="overline" tone="teal">
        Paso 2 de 2
      </Txt>
      <Txt variant="display" className="mt-1">
        {partner ? `¡Listo, ya estás con ${firstName(partner.displayName)}!` : '¡Vinculados!'}
      </Txt>
      <Txt tone="muted" className="mt-2">
        Unos detalles más y empezamos.
      </Txt>

      <Card className="mt-6">
        <Txt variant="heading" className="mb-1">
          ¿Cuándo empezó su historia?
        </Txt>
        <Txt variant="caption" tone="muted" className="mb-3">
          {coupleDate ? `${firstName(partner?.displayName)} ya la eligió; puedes ajustarla.` : 'Usaremos esta fecha para el contador de días.'}
        </Txt>
        <DatePickerField value={anniversary} onChange={setAnniversary} maximumDate={new Date()} />
      </Card>

      <Card className="mt-4">
        <Txt variant="heading" className="mb-1">
          Elige tu avatar
        </Txt>
        <Txt variant="caption" tone="muted" className="mb-4">
          Es lo que verá tu pareja en su pantalla de inicio. Su cara cambiará según tu estado de ánimo.
        </Txt>
        <AvatarPicker selected={avatarId} onSelect={setAvatarId} />
      </Card>

      <View className="mt-6">
        <Button title="Empezar" icon="arrow-forward" onPress={finish} loading={saving} />
      </View>
    </Screen>
  );
}
