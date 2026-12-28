import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';

/**
 * Animación que se repite sin parar, llevada por el sistema. Con Reanimated cada cuadro vuelve a montar
 * y medir la pantalla entera: medio núcleo del teléfono solo para un latido.
 * shape: recorrido de 0 a 1 dentro de cada vuelta; debe empezar y acabar en el mismo valor.
 */
export function useLoop(ms: number, shape: (t: number) => number, on: boolean): Animated.Value {
  const value = useRef(new Animated.Value(0)).current;
  const path = useRef(shape);
  path.current = shape;
  useEffect(() => {
    if (!on) return;
    const loop = Animated.loop(
      Animated.timing(value, { toValue: 1, duration: ms, easing: (t) => path.current(t), useNativeDriver: true, isInteraction: false }),
    );
    loop.start();
    return () => {
      loop.stop();
      value.setValue(0);
    };
  }, [ms, on, value]);
  return value;
}

/** Sube y baja una vez, suave en los dos extremos */
export const wave = (t: number) => (1 - Math.cos(2 * Math.PI * t)) / 2;
/** Una sola subida y bajada entre dos momentos de la vuelta; quieto el resto */
export const pulse = (t: number, from: number, to: number) => (t <= from || t >= to ? 0 : wave((t - from) / (to - from)));
