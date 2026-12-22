import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useMotion } from '../../hooks/useMotion';
import { clock } from '../../services/clock';
import { wavePath } from '../../services/voiceWave';

const HOLD_MS = 320;
const STEP_S = 5;

export const Bars = memo(function Bars({
  levels,
  width,
  height,
  color,
}: {
  levels: number[];
  width: number;
  height: number;
  color: string;
}) {
  const d = useMemo(() => wavePath(levels, width, height), [levels, width, height]);
  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={color} strokeWidth={Math.min(3, (width / levels.length) * 0.58)} strokeLinecap="round" />
    </Svg>
  );
});

/** Ondas con progreso. Se toca o se arrastra para ir a cualquier punto. */
export function Waveform({
  levels,
  height = 30,
  color,
  playedColor,
  time,
  duration,
  playing,
  rate,
  active,
  onSeek,
  onDrag,
  onLongPress,
}: {
  levels: number[];
  height?: number;
  color: string;
  playedColor: string;
  time: number;
  duration: number;
  playing: boolean;
  rate: number;
  /** Con progreso: el resto se dibuja con una sola capa */
  active: boolean;
  onSeek: (ratio: number) => void;
  /** Segundo bajo el dedo, o null al soltar */
  onDrag?: (seconds: number | null) => void;
  onLongPress?: () => void;
}) {
  const motion = useMotion();
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const p = useSharedValue(duration ? time / duration : 0);

  useEffect(() => {
    if (dragging) return;
    const at = duration ? Math.min(1, time / duration) : 0;
    if (!motion || !active || Math.abs(at - p.value) > 0.2) {
      p.value = at;
      return;
    }
    // Avanza de forma continua entre dos avisos del reproductor
    const ahead = playing && duration ? Math.min(1, at + (0.2 * rate) / duration) : at;
    p.value = withTiming(ahead, { duration: playing ? 220 : 120, easing: Easing.linear });
  }, [time, duration, playing, rate, active, dragging, motion, p]);
  useEffect(() => () => cancelAnimation(p), [p]);

  const latest = useRef({ width, duration, onSeek, onDrag, onLongPress });
  latest.current = { width, duration, onSeek, onDrag, onLongPress };
  const responder = useMemo(() => {
    let start = 0;
    let moved = false;
    let held = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const at = (dx: number) => Math.max(0, Math.min(1, (start + dx) / (latest.current.width || 1)));
    const end = () => {
      clearTimeout(timer);
      setDragging(false);
      latest.current.onDrag?.(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      // La lista conserva su desplazamiento vertical
      onShouldBlockNativeResponder: () => false,
      onPanResponderGrant: (e) => {
        start = e.nativeEvent.locationX;
        moved = false;
        held = false;
        timer = setTimeout(() => {
          held = true;
          latest.current.onLongPress?.();
        }, HOLD_MS);
      },
      onPanResponderMove: (_e, g) => {
        if (held || (!moved && Math.abs(g.dx) < 6)) return;
        clearTimeout(timer);
        if (!moved) {
          moved = true;
          setDragging(true);
        }
        p.value = at(g.dx);
        latest.current.onDrag?.(at(g.dx) * latest.current.duration);
      },
      onPanResponderRelease: (_e, g) => {
        end();
        if (held) return;
        p.value = at(g.dx);
        latest.current.onSeek(at(g.dx));
      },
      onPanResponderTerminate: end,
    });
  }, [p]);

  // Dos desplazamientos opuestos recortan la capa sin recalcular tamaños en cada cuadro
  const clip = useAnimatedStyle(() => ({ transform: [{ translateX: (p.value - 1) * width }] }));
  const inner = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - p.value) * width }] }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: p.value * width - 5 }] }));

  return (
    <View
      {...responder.panHandlers}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      style={{ height, justifyContent: 'center' }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Posición del audio"
      accessibilityValue={{ text: `${clock(time)} de ${clock(duration)}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        if (duration) onSeek((time + (e.nativeEvent.actionName === 'increment' ? STEP_S : -STEP_S)) / duration);
      }}
    >
      {width ? (
        <View pointerEvents="none" style={{ width, height }}>
          <Bars levels={levels} width={width} height={height} color={color} />
          {active || dragging ? (
            <>
              <Animated.View style={[{ position: 'absolute', width, height, overflow: 'hidden' }, clip]}>
                <Animated.View style={inner}>
                  <Bars levels={levels} width={width} height={height} color={playedColor} />
                </Animated.View>
              </Animated.View>
              <Animated.View
                style={[
                  {
                    position: 'absolute',
                    top: height / 2 - 5,
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: playedColor,
                  },
                  knob,
                ]}
              />
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
