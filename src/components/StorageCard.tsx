import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Switch, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { cacheUsage, clearCache } from '../services/fileCache';
import { changeMediaSettings, LIMITS_MB, useMediaSettings, type PhotoQuality } from '../services/mediaSettings';
import { knowsNetwork } from '../services/network';
import { success, tapLight } from '../utils/haptics';
import { Button, Card, Divider, Txt } from './ui';

const MB = 1024 * 1024;
const QUALITIES: { value: PhotoQuality; label: string; hint: string }[] = [
  { value: 'saver', label: 'Ahorro', hint: 'Más ligeras, usan menos datos' },
  { value: 'standard', label: 'Estándar', hint: 'Buen equilibrio para ver en el teléfono' },
  { value: 'hd', label: 'Alta (HD)', hint: 'Más nitidez, tardan más en subir' },
];

export const formatSize = (bytes: number) =>
  bytes < 100 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / MB).toFixed(1).replace('.', ',')} MB`;

export function StorageCard() {
  const { colors } = useTheme();
  const settings = useMediaSettings();
  const [used, setUsed] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);

  const measure = useCallback(() => {
    let live = true;
    cacheUsage()
      .then((n) => live && setUsed(n))
      .catch(() => live && setUsed(0));
    return () => {
      live = false;
    };
  }, []);
  useFocusEffect(measure);

  const confirmClear = () =>
    Alert.alert(
      'Limpiar caché',
      'Se borran de este teléfono las copias de fotos, videos, audios y stickers. Los mensajes no se borran: todo se vuelve a descargar cuando lo abras.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Limpiar',
          onPress: async () => {
            setClearing(true);
            try {
              await clearCache();
              success();
            } catch {
              Alert.alert('No se pudo limpiar', 'Inténtalo otra vez.');
            } finally {
              setClearing(false);
              measure();
            }
          },
        },
      ],
    );

  return (
    <Card className="mt-4">
      <View className="mb-3 flex-row items-center">
        <Ionicons name="folder-open" size={20} color={colors.teal} />
        <Txt variant="heading" className="ml-2">
          Almacenamiento y datos
        </Txt>
      </View>
      <Divider className="mb-3" />

      <View className="flex-row items-center justify-between">
        <Txt className="font-semibold">Espacio utilizado</Txt>
        {used === null ? <ActivityIndicator color={colors.teal} /> : <Txt tone="muted">{formatSize(used)}</Txt>}
      </View>
      <View className="mt-2 h-2 overflow-hidden rounded-full" style={{ backgroundColor: colors.line }}>
        <View
          className="h-2 rounded-full"
          style={{
            backgroundColor: colors.teal,
            width: `${Math.min(100, ((used ?? 0) / (settings.limitMb * MB)) * 100)}%`,
          }}
        />
      </View>
      <Txt variant="caption" tone="muted" className="mt-2">
        Al llegar al límite del chat se borra primero lo que llevas más tiempo sin ver. Los mensajes temporales y los de
        una sola vez no se guardan aquí.
      </Txt>

      <Txt className="mb-2 mt-4 font-semibold">Límite</Txt>
      <View className="flex-row rounded-2xl bg-paper p-1 dark:bg-paper-dark">
        {LIMITS_MB.map((mb) => {
          const active = settings.limitMb === mb;
          return (
            <Pressable
              key={mb}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Límite de ${mb} megas`}
              onPress={() => {
                tapLight();
                changeMediaSettings({ limitMb: mb });
                setTimeout(measure, 400);
              }}
              className="h-10 flex-1 items-center justify-center rounded-xl"
              style={{ backgroundColor: active ? colors.tealSoft : 'transparent' }}
            >
              <Txt tone={active ? 'teal' : 'muted'} className="text-[13px] font-semibold">
                {mb} MB
              </Txt>
            </Pressable>
          );
        })}
      </View>
      <View className="mt-3">
        <Button
          title="Limpiar caché"
          icon="trash-outline"
          variant="secondary"
          loading={clearing}
          onPress={confirmClear}
        />
      </View>

      <Txt className="mt-5 font-semibold">Descarga automática</Txt>
      <Txt variant="caption" tone="muted" className="mb-1 mt-1">
        Fotos antiguas sin miniatura, notas de voz y videos ya vistos. Las miniaturas ligeras siempre se muestran y la
        foto completa se descarga al abrirla.
      </Txt>
      <Option icon="wifi" label="Por WiFi" value={settings.wifi} change={(wifi) => changeMediaSettings({ wifi })} />
      <Option
        icon="cellular"
        label="Con datos móviles"
        value={settings.mobile}
        change={(mobile) => changeMediaSettings({ mobile })}
      />
      {!knowsNetwork ? (
        <Txt variant="caption" tone="muted" className="mt-1">
          Esta versión de la app no distingue el tipo de red: solo descarga sola si las dos opciones están activas.
          Instala el APK nuevo para separarlas.
        </Txt>
      ) : null}

      <Txt className="mb-1 mt-5 font-semibold">Calidad de las fotos que envías</Txt>
      {QUALITIES.map((q) => {
        const active = settings.quality === q.value;
        return (
          <Pressable
            key={q.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            onPress={() => {
              tapLight();
              changeMediaSettings({ quality: q.value });
            }}
            className="min-h-[48px] flex-row items-center py-1.5 active:opacity-60"
          >
            <Ionicons
              name={active ? 'radio-button-on' : 'radio-button-off'}
              size={20}
              color={active ? colors.teal : colors.muted}
            />
            <View className="ml-3 flex-1">
              <Txt>{q.label}</Txt>
              <Txt variant="caption" tone="muted">
                {q.hint}
              </Txt>
            </View>
          </Pressable>
        );
      })}
    </Card>
  );
}

function Option({
  icon,
  label,
  value,
  change,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: boolean;
  change: (v: boolean) => void;
}) {
  const { colors } = useTheme();
  return (
    <View className="min-h-[48px] flex-row items-center">
      <Ionicons name={icon} size={20} color={colors.teal} />
      <Txt className="ml-3 flex-1">{label}</Txt>
      <Switch
        value={value}
        onValueChange={change}
        trackColor={{ true: colors.teal, false: colors.line }}
        thumbColor="#FFFFFF"
        accessibilityLabel={`Descarga automática ${label.toLowerCase()}`}
      />
    </View>
  );
}
