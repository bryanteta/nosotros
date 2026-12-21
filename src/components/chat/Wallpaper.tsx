import React, { useMemo, useState, useRef } from 'react';
import { Image, Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { clamp, drag, frame, wallpaper, type Wallpaper } from '../../services/chatStyle';
import { useTheme } from '../../context/ThemeContext';
import { Button, Txt } from '../ui';

// memo: el fondo es una imagen grande en base64; si se vuelve a renderizar con cada
// letra que se escribe, el texto completo viaja otra vez a la vista nativa
export const Backdrop = React.memo(BackdropBase);

function BackdropBase({ value, move }: { value: Wallpaper; move?: (w: Wallpaper) => void }) {
  const imageSource = useMemo(() => ({ uri: value.uri }), [value.uri]);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [image, setImage] = useState<{ uri: string; ratio: number }>();
  const ratio = image?.uri === value.uri ? image.ratio : 1;
  const start = useRef({ value, x: 0, y: 0 });
  const positioning = frame(value, box.width, box.height, ratio);
  return (
    <View
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      pointerEvents={move ? 'auto' : 'none'}
      onLayout={(e) => setBox(e.nativeEvent.layout)}
      onStartShouldSetResponder={() => !!move}
      onResponderGrant={({ nativeEvent: e }) => {
        start.current = { value, x: e.pageX, y: e.pageY };
      }}
      onResponderMove={({ nativeEvent: e }) =>
        move?.(drag(start.current.value, box, ratio, e.pageX - start.current.x, e.pageY - start.current.y))
      }
    >
      <Image
        source={imageSource}
        fadeDuration={0}
        resizeMode="stretch"
        onLoad={({ nativeEvent: { source } }) => {
          if (source.width && source.height) setImage({ uri: value.uri, ratio: source.width / source.height });
        }}
        style={{ position: 'absolute', ...positioning, opacity: value.opacity }}
      />
    </View>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  change,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  change: (n: number) => void;
}) {
  const { colors } = useTheme();
  const width = useRef(1);
  const pct = `${(100 * (value - min)) / (max - min)}%` as const;
  const slide = (x: number) => change(Math.round(min + (max - min) * clamp(x / width.current)));
  return (
    <View>
      <View className="flex-row justify-between">
        <Txt className="font-semibold">{label}</Txt>
        <Txt>{value}%</Txt>
      </View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent: e }) =>
          change(clamp(value + (e.actionName === 'increment' ? 5 : -5), min, max))
        }
        onLayout={(e) => {
          width.current = e.nativeEvent.layout.width;
        }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => slide(e.nativeEvent.locationX)}
        onResponderMove={(e) => slide(e.nativeEvent.locationX)}
        style={{ height: 40, justifyContent: 'center', marginHorizontal: 10 }}
      >
        <View pointerEvents="none" style={{ backgroundColor: colors.line, height: 6, borderRadius: 5 }}>
          <View style={{ backgroundColor: colors.tealDeep, width: pct, height: 6, borderRadius: 5 }} />
          <View
            style={{
              position: 'absolute',
              left: pct,
              marginLeft: -10,
              top: -7,
              width: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: colors.tealDeep,
              borderColor: colors.card,
              borderWidth: 2,
            }}
          />
        </View>
      </View>
    </View>
  );
}

export function WallpaperEditor({
  initial,
  aspect,
  tint,
  save,
  cancel,
}: {
  initial: Wallpaper;
  aspect: number;
  tint: string;
  save: (w: Wallpaper) => void;
  cancel: () => void;
}) {
  const [w, set] = useState(initial);
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const [area, setArea] = useState({ width, height: height / 2 });
  const previewWidth = Math.min(area.width, area.height * aspect);
  return (
    <Modal onRequestClose={cancel} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper, paddingHorizontal: 20 }}>
        <View className="flex-row items-center justify-between py-3">
          <Pressable onPress={cancel} hitSlop={10}>
            <Txt>Cancelar</Txt>
          </Pressable>
          <Txt variant="heading">Ajustar fondo</Txt>
          <Pressable hitSlop={10} onPress={() => set(wallpaper(w.uri))}>
            <Txt>Restablecer</Txt>
          </Pressable>
        </View>
        <View className="flex-1 items-center justify-center" onLayout={(e) => setArea(e.nativeEvent.layout)}>
          <View
            style={{
              width: previewWidth,
              height: previewWidth / aspect,
              borderRadius: 18,
              overflow: 'hidden',
              backgroundColor: tint + '13',
            }}
          >
            <Backdrop value={w} move={set} />
            <View pointerEvents="none" style={{ position: 'absolute', bottom: 10, left: 8, right: 8 }}>
              <View style={{ alignSelf: 'flex-start', backgroundColor: colors.card, padding: 9, borderRadius: 15 }}>
                <Txt>¿Nos vemos? 💛</Txt>
              </View>
              <View
                style={{
                  alignSelf: 'flex-end',
                  marginTop: 6,
                  backgroundColor: tint,
                  padding: 9,
                  borderRadius: 15,
                }}
              >
                <Txt style={{ color: 'white' }}>Siempre</Txt>
              </View>
            </View>
          </View>
        </View>
        <Txt className="text-center my-3" tone="muted">
          Arrastra la foto. Aumenta el zoom para moverla más.
        </Txt>
        <Slider
          label="Zoom"
          min={100}
          max={300}
          value={Math.round(w.zoom * 100)}
          change={(n) => set({ ...w, zoom: n / 100 })}
        />
        <Slider
          label="Opacidad"
          min={0}
          max={100}
          value={Math.round(w.opacity * 100)}
          change={(n) => set({ ...w, opacity: n / 100 })}
        />
        <Button title="Guardar fondo" icon="checkmark" onPress={() => save(w)} className="mb-3" />
      </SafeAreaView>
    </Modal>
  );
}
