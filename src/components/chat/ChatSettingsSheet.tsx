import { usePresence } from '../../context/PresenceContext';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Switch, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { fetchPreferences, savePreferences, saveShareReceipts, saveStatusNotify } from '../../services/chat';
import { changeVoice, useVoiceSettings } from '../../services/voiceSettings';
import { type ChatPreferences, DEFAULT_CHAT_PREFERENCES } from '../../types/chat';
import { BottomSheet } from '../BottomSheet';
import { Txt } from '../ui';

const HOUR = 3_600_000;

function mutedLabel(until: number | null): string | null {
  if (until === null || until <= Date.now()) return null;
  if (until === Infinity) return 'Silenciado indefinidamente';
  const d = new Date(until);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Silenciado hasta las ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Preferencias de notificación del chat (se guardan en el servidor, que es quien envía las push). */
export function ChatSettingsSheet({ visible, uid, onClose }: { visible: boolean; uid: string; onClose: () => void }) {
  const presence=usePresence();
  const voice = useVoiceSettings();
  const { colors } = useTheme();
  const [prefs, setPrefs] = useState<ChatPreferences>(DEFAULT_CHAT_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [known, setKnown] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    setError(null);
    setKnown(false);
    fetchPreferences(uid)
      .then((p) => {
        setPrefs(p);
        setKnown(true);
      })
      .catch(() => setError('No se pudieron cargar tus preferencias.'))
      .finally(() => setLoading(false));
  }, [visible, uid]);

  const update = (patch: Partial<ChatPreferences>) => {
    const prev = prefs;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setError(null);
    savePreferences(uid, next).catch(() => {
      setPrefs(prev);
      setError('No se guardó el cambio. Revisa tu conexión.');
    });
  };

  const shareReceipts = (share: boolean) => {
    setPrefs((p) => ({ ...p, shareReceipts: share }));
    setError(null);
    saveShareReceipts(uid, share).catch(() => {
      setPrefs((p) => ({ ...p, shareReceipts: !share }));
      setError('No se guardó el cambio. Revisa tu conexión.');
    });
  };

  const statusNotify = (on: boolean) => {
    setPrefs((p) => ({ ...p, statusNotify: on }));
    setError(null);
    saveStatusNotify(uid, on).catch(() => {
      setPrefs((p) => ({ ...p, statusNotify: !on }));
      setError('No se guardó el cambio. Revisa tu conexión.');
    });
  };

  const row = (label: string, hint: string, value: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <View className="flex-row items-center py-3" style={{ opacity: disabled ? 0.45 : 1 }}>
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

  const muted = mutedLabel(prefs.mutedUntil);

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Privacidad y avisos">
      {loading ? (
        <ActivityIndicator color={colors.teal} style={{ marginVertical: 24 }} />
      ) : (
        <View>
          {row('En línea y última conexión',presence.ready?'Comparte la actividad de la app con tu pareja. Al desactivar se borra la última hora.':'Sin conexión al servicio de presencia',presence.share,presence.toggle,!presence.ready||presence.saving)}
          {row('Aquí contigo','Mostrar que abriste el chat en este teléfono. También permite Chispa en vivo.',presence.chatVisible,v=>void presence.local({chatVisible:v}))}
          {row('Actividad del chat','Mostrar escritura, grabación y envíos en este teléfono.',presence.activity && presence.chatVisible,v=>void presence.local({activity:v}),!presence.chatVisible)}
          {row(
            'Confirmaciones de lectura y reproducción',
            'Tu pareja sabrá cuándo lees un mensaje, abres una foto o escuchas un audio. La entrega y el contenido de una sola apertura siempre se confirman.',
            known && prefs.shareReceipts,
            shareReceipts,
            !known,
          )}
          <Txt variant="overline" tone="muted" className="mb-1 mt-4">
            Dentro del chat
          </Txt>
          {row(
            'Corazón interactivo',
            'Envíen un corazón cuando los dos estén en el chat. No se guarda. Ambos deben permitirlo.',
            presence.heart && presence.chatVisible,
            (v) => void presence.local({ heart: v }),
            !presence.chatVisible,
          )}
          {row(
            'Vibrar al recibir un corazón',
            'También depende de la respuesta táctil de tu teléfono.',
            presence.vibration,
            (v) => void presence.local({ vibration: v }),
            !presence.heart || !presence.chatVisible,
          )}
          {row(
            'Animaciones',
            'Estados, puntos, ondas y corazones. Se detienen si tu teléfono pide reducir el movimiento.',
            presence.animations,
            (v) => void presence.local({ animations: v }),
          )}
          {row(
            'Reproducir audios seguidos',
            'Al terminar una nota de voz, suena la siguiente si va justo después.',
            voice.auto,
            (v) => changeVoice({ auto: v }),
          )}
          <Txt variant="overline" tone="muted" className="mb-1 mt-4">
            Avisos
          </Txt>
          {row('Notificaciones', 'Avisarme cuando llegue un mensaje', prefs.notify, (v) => update({ notify: v }))}
          {row(
            'Estados de tu pareja',
            'Avisarme cuando comparta cómo está. Respeta el silencio y la privacidad de tus notificaciones.',
            known && prefs.statusNotify,
            statusNotify,
            !known,
          )}
          {row(
            'Mostrar el mensaje',
            prefs.showPreview ? 'Se verá el texto en la notificación' : 'Solo dirá "Tu pareja te ha enviado un mensaje 💬"',
            prefs.showPreview,
            (v) => update({ showPreview: v }),
            !prefs.notify,
          )}
          {row('Sonido', 'Suena al llegar un mensaje', prefs.sound, (v) => update({ sound: v }), !prefs.notify)}
          {row('Vibración', 'Vibra al llegar un mensaje', prefs.vibrate, (v) => update({ vibrate: v }), !prefs.notify || prefs.sound)}

          <Txt variant="overline" tone="muted" className="mb-2 mt-4">
            Silenciar
          </Txt>
          {muted ? (
            <Txt tone="coral" className="mb-2">
              {muted}
            </Txt>
          ) : null}
          <View className="flex-row flex-wrap">
            {[
              { label: '1 hora', v: Date.now() + HOUR },
              { label: '8 horas', v: Date.now() + 8 * HOUR },
              { label: 'Siempre', v: Infinity },
            ].map((o) => (
              <Pressable
                key={o.label}
                onPress={() => update({ mutedUntil: o.v })}
                disabled={!prefs.notify}
                className="mb-2 mr-2 rounded-full border border-line px-4 py-2 active:opacity-70 dark:border-line-dark"
              >
                <Text style={{ color: colors.ink }}>{o.label}</Text>
              </Pressable>
            ))}
            {muted ? (
              <Pressable onPress={() => update({ mutedUntil: null })} className="mb-2 mr-2 rounded-full bg-teal-soft px-4 py-2 active:opacity-70 dark:bg-teal-soft-dark">
                <Text style={{ color: colors.tealDeep }}>Quitar silencio</Text>
              </Pressable>
            ) : null}
          </View>
          <Txt variant="caption" tone="muted" className="mt-3">
            Mientras tienes el chat abierto no llegan notificaciones. El sonido y la vibración dependen también de los ajustes de tu teléfono.
          </Txt>
        </View>
      )}
      {error ? (
        <Txt tone="coral" className="mt-3">
          {error}
        </Txt>
      ) : null}
    </BottomSheet>
  );
}
