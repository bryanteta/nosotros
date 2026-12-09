import {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  SlideInUp,
  SlideOutUp,
  type WithSpringConfig,
  ZoomIn,
} from 'react-native-reanimated';

/**
 * Movimiento de toda la app en un solo lugar: resortes firmes que llegan
 * rápido y se asientan sin rebotar, y salidas cortas.
 */
export const SPRING: WithSpringConfig = { damping: 22, stiffness: 240, mass: 0.9 };
/** Para respuestas al tacto: un poco más vivo */
export const SPRING_PRESS: WithSpringConfig = { damping: 18, stiffness: 420, mass: 0.6 };
/** Para paneles que entran: sin pasarse de su sitio */
export const SPRING_SHEET: WithSpringConfig = { damping: 28, stiffness: 260, mass: 0.9, overshootClamping: true };

export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);
export const EASE_IN = Easing.bezier(0.55, 0, 1, 0.45);

/** Entrada suave para bloques de contenido, con retraso opcional para escalonar */
export const enterUp = (index = 0) =>
  FadeInDown.duration(420)
    .delay(index * 60)
    .easing(EASE_OUT)
    .withInitialValues({ opacity: 0, transform: [{ translateY: 14 }] });

export const fadeIn = FadeIn.duration(260).easing(EASE_OUT);
export const fadeOut = FadeOut.duration(180).easing(EASE_IN);

export const popIn = ZoomIn.springify().damping(SPRING.damping!).stiffness(SPRING.stiffness!).mass(SPRING.mass!);

export const toastIn = SlideInUp.springify().damping(24).stiffness(260).mass(0.8);
export const toastOut = SlideOutUp.duration(240).easing(EASE_IN);
