import React, { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { AvatarFace } from '../components/Avatar';
import { MoodGrid } from '../components/MoodGrid';
import { PartnerSheet, StatusBadge } from '../components/PartnerSheet';
import { MoodWeek } from '../components/MoodWeek';
import { Button, Card, Input, Screen, SectionTitle, Txt } from '../components/ui';
import { getMood, MOOD_TEXT_MAX } from '../constants/moods';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { useStatus } from '../context/StatusContext';
import { useTheme } from '../context/ThemeContext';
import { subscribeMoodHistorySince, updateMood } from '../services/db';
import type { MoodHistoryEntry, MoodKey } from '../types';
import { formatTime, startOfDay, tsToDate } from '../utils/date';
import { firstName } from '../utils/format';
import { success } from '../utils/haptics';
import { useNow } from '../utils/hooks';
import { friendly } from '../utils/errors';

export default function MoodScreen() {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const { colors } = useTheme();
  const now = useNow(60_000);
  const [mood, setMood] = useState<MoodKey>(userDoc?.currentMood ?? 'happy');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const { partner: partnerStatus } = useStatus();
  const [profileOpen, setProfileOpen] = useState(false);
  const [weekHistory, setWeekHistory] = useState<MoodHistoryEntry[]>([]);

  const todayKey = startOfDay(now).getTime();
  const coupleId = couple?.coupleId;
  useEffect(() => {
    if (!coupleId) return undefined;
    // Últimos 7 días (hoy incluido): sirve para la semana y para el historial de hoy
    return subscribeMoodHistorySince(coupleId, new Date(todayKey - 6 * 86_400_000), setWeekHistory);
  }, [coupleId, todayKey]);
  const history = weekHistory.filter((e) => (tsToDate(e.createdAt)?.getTime() ?? Date.now()) >= todayKey);
  const partnerUid = couple && userDoc ? (couple.user1Id === userDoc.uid ? couple.user2Id : couple.user1Id) : null;

  const save = async () => {
    if (!userDoc || !couple) return;
    setSaving(true);
    try {
      await updateMood({ user: userDoc, coupleId: couple.coupleId, partner, mood, text });
      success();
      setText('');
    } catch (e) {
      Alert.alert('No se pudo actualizar', friendly(e));
    } finally {
      setSaving(false);
    }
  };

  const whoFor = (entry: MoodHistoryEntry) => {
    const mine = entry.userId === userDoc?.uid;
    return {
      name: mine ? 'Tú' : firstName(partner?.displayName),
      avatarId: mine ? userDoc?.avatarId : partner?.avatarId,
    };
  };

  return (
    <Screen scroll>
      <View className="flex-row items-start justify-between">
        <View className="flex-1 pr-3">
          <Txt variant="overline" tone="teal">
            Estado de ánimo
          </Txt>
          <Txt variant="display" className="mt-1">
            ¿Cómo te sientes hoy?
          </Txt>
        </View>
        {partner ? (
          <Pressable
            onPress={() => setProfileOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Perfil de ${firstName(partner.displayName)}`}
            className="items-center active:opacity-70"
          >
            <View className="rounded-full border-2 p-0.5" style={{ borderColor: colors.coral }}>
              <AvatarFace avatarId={partner.avatarId} mood={partner.currentMood} size={44} />
              {partnerStatus ? <StatusBadge emoji={partnerStatus.emoji} /> : null}
            </View>
            <Txt variant="caption" tone="muted" className="mt-1">
              {getMood(partner.currentMood).emoji} {firstName(partner.displayName)}
            </Txt>
          </Pressable>
        ) : null}
      </View>
      <PartnerSheet visible={profileOpen} onClose={() => setProfileOpen(false)} />

      <View className="mt-6">
        <MoodGrid selected={mood} onSelect={setMood} avatarId={userDoc?.avatarId ?? ''} />
      </View>

      <Card className="mt-2">
        <Input
          value={text}
          onChangeText={setText}
          maxLength={MOOD_TEXT_MAX}
          placeholder="¿Qué estás haciendo o sintiendo?"
          multiline
          className="min-h-[72px]"
          style={{ textAlignVertical: 'top' }}
        />
        <View className="mb-3 mt-1 flex-row justify-between">
          <Txt variant="caption" tone="muted">
            Tu pareja lo verá al instante
          </Txt>
          <Txt variant="caption" tone={text.length >= MOOD_TEXT_MAX ? 'coral' : 'muted'}>
            {text.length}/{MOOD_TEXT_MAX}
          </Txt>
        </View>
        <Button title="Actualizar estado" icon="sparkles" onPress={save} loading={saving} />
      </Card>

      <SectionTitle>Su semana</SectionTitle>
      <MoodWeek
        history={weekHistory}
        myUid={userDoc?.uid}
        partnerUid={partnerUid}
        partnerName={firstName(partner?.displayName)}
        now={now}
      />

      <SectionTitle>Historial de hoy</SectionTitle>
      {history.length === 0 ? (
        <Txt tone="muted">Aún no hay cambios hoy. ¡Sé quien empiece!</Txt>
      ) : (
        <View>
          {history.map((entry, index) => {
            const who = whoFor(entry);
            const def = getMood(entry.mood);
            const at = tsToDate(entry.createdAt);
            return (
              <View key={entry.id} className="flex-row">
                <View className="mr-3 items-center">
                  <AvatarFace avatarId={who.avatarId} mood={entry.mood} size={36} />
                  {index < history.length - 1 ? <View className="w-0.5 flex-1 bg-line dark:bg-line-dark" /> : null}
                </View>
                <View className="flex-1 pb-5">
                  <View className="flex-row items-center justify-between">
                    <Txt className="font-semibold">
                      {who.name} · {def.label} {def.emoji}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      {at ? formatTime(at) : ''}
                    </Txt>
                  </View>
                  {entry.text ? (
                    <Txt tone="muted" className="mt-0.5">
                      “{entry.text}”
                    </Txt>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
