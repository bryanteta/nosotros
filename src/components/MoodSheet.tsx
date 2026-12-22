import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { MOOD_TEXT_MAX } from '../constants/moods';
import { useAuth } from '../context/AuthContext';
import { useCouple } from '../context/CoupleContext';
import { updateMood } from '../services/db';
import type { MoodKey } from '../types';
import { success } from '../utils/haptics';
import { BottomSheet } from './BottomSheet';
import { MoodGrid } from './MoodGrid';
import { Button, Input, Txt } from './ui';
import { friendly } from '../utils/errors';

/** Bottom sheet rápido para actualizar el propio estado desde Inicio. */
export function MoodSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { userDoc } = useAuth();
  const { couple, partner } = useCouple();
  const [mood, setMood] = useState<MoodKey>('happy');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible && userDoc) {
      setMood(userDoc.currentMood);
      setText(userDoc.moodText);
    }
  }, [visible, userDoc]);

  const save = async () => {
    if (!userDoc || !couple) return;
    setSaving(true);
    try {
      await updateMood({ user: userDoc, coupleId: couple.coupleId, partner, mood, text });
      success();
      onClose();
    } catch (e) {
      Alert.alert('No se pudo actualizar', friendly(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="¿Cómo te sientes?">
      <MoodGrid selected={mood} onSelect={setMood} avatarId={userDoc?.avatarId ?? ''} compact />
      <Input
        value={text}
        onChangeText={setText}
        maxLength={MOOD_TEXT_MAX}
        placeholder="¿Qué estás haciendo o sintiendo?"
        returnKeyType="done"
        className="mt-1"
      />
      <View className="mb-4 mt-1 items-end">
        <Txt variant="caption" tone="muted">
          {text.length}/{MOOD_TEXT_MAX}
        </Txt>
      </View>
      <Button title="Actualizar estado" icon="sparkles" onPress={save} loading={saving} />
    </BottomSheet>
  );
}
