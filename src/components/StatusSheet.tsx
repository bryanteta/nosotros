import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { KEEP_EXPIRY, STATUS_DURATIONS, STATUS_EMOJIS, STATUS_PRESETS, STATUS_TEXT_MAX } from '../constants/status';
import { useCouple } from '../context/CoupleContext';
import { useStatus } from '../context/StatusContext';
import { useTheme } from '../context/ThemeContext';
import { firstEmoji, leftLabel, presetFor, statusProblem } from '../services/statusLogic';
import { firstName } from '../utils/format';
import { success, tapLight } from '../utils/haptics';
import { BottomSheet } from './BottomSheet';
import { Button, Chip, Input, Txt } from './ui';
import { friendly } from '../utils/errors';

function Option({ label, hint, value, onChange, disabled }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-center py-2.5" style={{ opacity: disabled ? 0.45 : 1 }}>
      <View className="flex-1 pr-3">
        <Txt className="font-medium">{label}</Txt>
        <Txt variant="caption" tone="muted">
          {hint}
        </Txt>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.teal, false: colors.line }}
        thumbColor="#FFFFFF"
        accessibilityLabel={label}
      />
    </View>
  );
}

function Editor({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const { partner } = useCouple();
  const { mine, save, clear } = useStatus();
  // Lo que había al abrir: si llega un cambio mientras escribo, no me pisa el texto
  const [start] = useState(mine);
  const [emoji, setEmoji] = useState(start?.emoji ?? '🥰');
  const [text, setText] = useState(start?.text ?? '');
  const [minutes, setMinutes] = useState<number | null>(start ? KEEP_EXPIRY : 60);
  const [hidden, setHidden] = useState(start?.hidden ?? false);
  // Al editar no se vuelve a avisar salvo que lo pida
  const [announce, setAnnounce] = useState(!start);
  const [emojis, setEmojis] = useState(false);
  const [busy, setBusy] = useState<'save' | 'clear' | null>(null);
  const name = firstName(partner?.displayName);
  const problem = statusProblem(emoji, text);
  // Si terminó con la hoja abierta ya no hay vencimiento que conservar
  const canKeep = !!start && !!mine;
  useEffect(() => {
    if (!canKeep) setMinutes((m) => (m === KEEP_EXPIRY ? 60 : m));
  }, [canKeep]);

  const run = async (kind: 'save' | 'clear', task: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    try {
      await task();
      success();
      onClose();
    } catch (e) {
      Alert.alert(kind === 'save' ? 'No se pudo guardar' : 'No se pudo quitar', friendly(e));
      setBusy(null);
    }
  };

  return (
    <>
      <View className="flex-row items-center">
        <Pressable
          onPress={() => setEmojis((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={`Emoji ${emoji}. Cambiar`}
          accessibilityState={{ expanded: emojis }}
          className="mr-2 h-[50px] w-[58px] flex-row items-center justify-center rounded-lg border border-line bg-paper active:opacity-70 dark:border-line-dark dark:bg-paper-dark"
        >
          <Text style={{ fontSize: 23 }}>{emoji || '＋'}</Text>
          <Ionicons name={emojis ? 'chevron-up' : 'chevron-down'} size={12} color={colors.muted} />
        </Pressable>
        <Input
          value={text}
          onChangeText={setText}
          maxLength={STATUS_TEXT_MAX}
          placeholder="¿Cómo estás ahora?"
          accessibilityLabel="Texto del estado"
          returnKeyType="done"
          className="flex-1"
        />
      </View>
      <Txt variant="caption" tone={text.length >= STATUS_TEXT_MAX ? 'coral' : 'muted'} className="mt-1 text-right">
        {text.length}/{STATUS_TEXT_MAX}
      </Txt>

      {emojis ? (
        <View className="mb-3 mt-1">
          <View className="flex-row flex-wrap">
            {STATUS_EMOJIS.map((e) => (
              <Pressable
                key={e}
                onPress={() => {
                  tapLight();
                  setEmoji(e);
                }}
                accessibilityRole="button"
                accessibilityLabel={e}
                accessibilityState={{ selected: e === emoji }}
                className="h-11 items-center justify-center rounded-lg"
                style={{ width: '14.28%', backgroundColor: e === emoji ? colors.tealSoft : 'transparent' }}
              >
                <Text style={{ fontSize: 23 }}>{e}</Text>
              </Pressable>
            ))}
          </View>
          <Input
            value=""
            onChangeText={(v) => {
              const e = firstEmoji(v);
              if (e) setEmoji(e);
            }}
            placeholder="Otro emoji de tu teclado"
            accessibilityLabel="Otro emoji de tu teclado"
            className="mt-2"
          />
        </View>
      ) : null}

      <Txt variant="overline" tone="muted" className="mb-2">
        Sugerencias
      </Txt>
      <View className="flex-row flex-wrap">
        {STATUS_PRESETS.map((p) => (
          <View key={p.key} className="mb-2">
            <Chip
              label={`${p.emoji} ${p.label}`}
              selected={text === p.label}
              onPress={() => {
                tapLight();
                setEmoji(p.emoji);
                setText(p.label);
              }}
            />
          </View>
        ))}
      </View>

      <Txt variant="overline" tone="muted" className="mb-2 mt-3">
        Duración
      </Txt>
      <View className="flex-row flex-wrap">
        {(canKeep ? [{ minutes: KEEP_EXPIRY as number | null, label: 'Sin cambiar' }] : []).concat(STATUS_DURATIONS).map((d) => (
          <View key={d.label} className="mb-2">
            <Chip label={d.label} selected={minutes === d.minutes} onPress={() => setMinutes(d.minutes)} />
          </View>
        ))}
      </View>
      {canKeep && minutes === KEEP_EXPIRY ? (
        <Txt variant="caption" tone="muted">
          {leftLabel(mine.until, Date.now())}
        </Txt>
      ) : null}

      <View className="mt-2">
        <Option label="Ocultarlo" hint={`Solo lo verás tú. ${name} no lo verá mientras esté oculto.`} value={hidden} onChange={setHidden} />
        <Option
          label="Avisarle"
          hint={`${name} recibe una notificación si la permite, según su privacidad.`}
          value={announce && !hidden}
          onChange={setAnnounce}
          disabled={hidden}
        />
      </View>

      <Button
        title={start ? 'Guardar cambios' : hidden ? 'Guardar oculto' : 'Compartir estado'}
        className="mt-3"
        disabled={!!problem || !!busy}
        loading={busy === 'save'}
        onPress={() =>
          void run('save', () => save({ preset: presetFor(text), emoji, text, minutes, hidden, announce: announce && !hidden }))
        }
      />
      {start ? (
        <Button
          title="Quitar estado"
          icon="trash-outline"
          variant="danger"
          className="mt-2"
          disabled={!!busy}
          loading={busy === 'clear'}
          onPress={() => void run('clear', clear)}
        />
      ) : null}
      <Txt variant="caption" tone="muted" className="mt-3 text-center">
        Solo se guarda el estado actual, sin historial. Es aparte de tu mood.
      </Txt>
    </>
  );
}

/** Crear, editar, ocultar o quitar mi estado temporal. */
export function StatusSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  // Cada vez que se abre empieza con lo vigente; sigue montado mientras la hoja se cierra
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (visible) setTurn((n) => n + 1);
  }, [visible]);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Mi estado">
      {turn ? <Editor key={turn} onClose={onClose} /> : null}
    </BottomSheet>
  );
}
