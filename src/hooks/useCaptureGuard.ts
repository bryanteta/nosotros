import { useIsFocused } from '@react-navigation/native';
import * as ScreenCapture from 'expo-screen-capture';
import { useEffect } from 'react';
import { useAppLock } from '../context/AppLockContext';
import { sharedCaptureBlocked } from '../services/appLockLogic';

/**
 * Bloquea capturas y grabaciones mientras esta pantalla está visible, si así lo
 * eligió cualquiera de las dos personas en Privacidad y seguridad.
 */
export function useCaptureGuard(area: 'chat' | 'photos') {
  const { captureLevels } = useAppLock();
  const focused = useIsFocused();
  const active = focused && sharedCaptureBlocked(captureLevels, area);

  useEffect(() => {
    if (!active) return undefined;
    const key = `nosotros-${area}`;
    ScreenCapture.preventScreenCaptureAsync(key).catch(() => undefined);
    return () => {
      ScreenCapture.allowScreenCaptureAsync(key).catch(() => undefined);
    };
  }, [active, area]);
}
