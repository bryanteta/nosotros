import { useEffect, useRef, useState } from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';
import { cancelAnimation, runOnUI, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { EASE_OUT } from '../utils/motion';

/**
 * Android con edge-to-edge no redimensiona la ventana: el hueco del teclado se deja a mano. La
 * conversación se desliza con el teclado y solo se vuelve a medir una vez, no en cada cuadro.
 */
export function useKeyboardLift(bottomInset: number, motion: boolean) {
  const [open, setOpen] = useState(false);
  const pad = useSharedValue(0);
  const lift = useSharedValue(0);
  const latest = useRef({ bottomInset, motion });
  latest.current = { bottomInset, motion };
  useEffect(() => {
    const android = Platform.OS === 'android';
    const go = (target: number) => {
      runOnUI((to: number, animate: boolean) => {
        'worklet';
        const now = pad.value + lift.value;
        cancelAnimation(lift);
        const timing = { duration: 210, easing: EASE_OUT };
        if (!animate) {
          pad.value = to;
          lift.value = 0;
        } else if (to >= now) {
          // Sube deslizándose y al llegar el hueco ocupa el lugar del desplazamiento
          lift.value = withTiming(to - pad.value, timing, (done) => {
            if (!done) return;
            pad.value = to;
            lift.value = 0;
          });
        } else {
          pad.value = to;
          lift.value = now - to;
          lift.value = withTiming(0, timing);
        }
      })(target, latest.current.motion);
    };
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      setOpen(true);
      // La barra de escritura ya deja libre el margen del sistema, que ahora tapa el teclado
      if (android)
        go(Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY - Math.max(latest.current.bottomInset, 8) + 8));
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setOpen(false);
      if (android) go(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [pad, lift]);
  const style = useAnimatedStyle(() => ({ paddingBottom: pad.value, transform: [{ translateY: -lift.value }] }));
  return { open, style };
}
