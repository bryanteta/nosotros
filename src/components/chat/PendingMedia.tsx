import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { readyFile, uploads, useUpload } from '../../services/uploads';
import type { ChatMessage } from '../../types/chat';

/** Anillo de avance con lo que se ponga en el centro */
export function ProgressRing({
  percent,
  size = 58,
  children,
}: {
  percent: number;
  size?: number;
  children?: React.ReactNode;
}) {
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.28)" strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="#FFFFFF"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - Math.max(0.02, Math.min(1, percent / 100)))}
          fill="none"
        />
      </Svg>
      {children}
    </View>
  );
}

/** Foto o video mío mientras se prepara, sube, espera o falla */
export function PendingMedia({
  message: m,
  onRetry,
  onCancel,
  onLongPress,
}: {
  message: ChatMessage;
  onRetry: (m: ChatMessage) => void;
  onCancel: (m: ChatMessage) => void;
  onLongPress: () => void;
}) {
  const state = useUpload(m.clientId);
  const spec = m.upload!;
  const stage = state?.stage ?? (m.status === 'failed' ? 'failed' : m.media ? 'done' : 'waiting');
  const failed = m.status === 'failed' || stage === 'failed';
  const [broken, setBroken] = useState(false);
  // La copia comprimida reemplaza a la elegida en cuanto está lista
  const uri = stage === 'preparing' ? spec.uri : readyFile(m);
  const label = failed
    ? m.error ?? state?.error ?? 'No se pudo enviar. Toca para reintentar.'
    : {
        preparing: spec.type === 'image' ? 'Comprimiendo…' : 'Preparando…',
        waiting: 'En espera…',
        uploading: `Subiendo ${state?.percent ?? 0} %`,
        retrying: 'Sin conexión, reintentando…',
        done: 'Enviando…',
        failed: '',
      }[stage];
  const press = () => {
    if (failed) return onRetry(m);
    if (stage === 'done') return;
    Alert.alert('¿Cancelar el envío?', spec.type === 'image' ? 'La foto no se enviará.' : 'El video no se enviará.', [
      stage === 'retrying'
        ? { text: 'Reintentar ahora', onPress: () => uploads.wake() }
        : { text: 'Seguir enviando', style: 'cancel' },
      { text: 'Cancelar envío', style: 'destructive', onPress: () => onCancel(m) },
    ]);
  };
  return (
    <Pressable
      onPress={press}
      onLongPress={onLongPress}
      delayLongPress={280}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={failed ? 'Reintenta sin volver a elegir el archivo' : 'Toca para cancelar'}
      style={{ marginVertical: 5 }}
    >
      <View
        style={{ width: 220, height: spec.type === 'image' ? 200 : 150, borderRadius: 14, overflow: 'hidden', backgroundColor: '#1B2A2A' }}
        className="items-center justify-center"
      >
        {spec.type === 'image' && !spec.once && !broken ? (
          <Image
            key={uri}
            source={{ uri }}
            resizeMethod="resize"
            resizeMode="cover"
            fadeDuration={0}
            onError={() => stage !== 'preparing' && setBroken(true)}
            style={{ position: 'absolute', width: '100%', height: '100%' }}
          />
        ) : (
          <View className="absolute left-3 top-3 flex-row items-center">
            <Ionicons name={spec.once ? 'eye-off' : spec.type === 'video' ? 'videocam' : 'image'} size={16} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', marginLeft: 6, fontSize: 12.5 }}>
              {spec.once ? 'Una sola vez' : spec.type === 'video' ? 'Video' : 'Foto'}
            </Text>
          </View>
        )}
        <View className="absolute inset-0" style={{ backgroundColor: 'rgba(11,18,18,0.35)' }} />
        <View className="items-center justify-center rounded-full" style={{ backgroundColor: 'rgba(11,18,18,0.55)', width: 58, height: 58 }}>
          {failed ? (
            <Ionicons name="refresh" size={26} color="#FFFFFF" />
          ) : stage === 'uploading' ? (
            <ProgressRing percent={state?.percent ?? 0}>
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </ProgressRing>
          ) : stage === 'done' ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <ActivityIndicator color="#FFFFFF" size={50} style={{ position: 'absolute' }} />
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </>
          )}
        </View>
        <View className="absolute bottom-2 left-2 right-2 items-center">
          <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: 'rgba(11,18,18,0.66)' }}>
            <Text
              style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '600', textAlign: 'center', fontVariant: ['tabular-nums'] }}
              numberOfLines={3}
            >
              {label}
            </Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}
