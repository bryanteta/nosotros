import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { usePresence } from '../context/PresenceContext';

/** true si se pueden animar la presencia y el corazón: preferencia propia y accesibilidad del sistema */
export function useMotion(): boolean {
  const { animations } = usePresence();
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => live && setReduced(v))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return animations && !reduced;
}
