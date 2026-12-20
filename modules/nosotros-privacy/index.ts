import { requireOptionalNativeModule } from 'expo-modules-core';

interface NosotrosPrivacyNative {
  setRecentsProtection(enabled: boolean): void;
  nativeRecentsApi(): boolean;
}

// Opcional: en iOS o en un APK sin este módulo, la app sigue funcionando
const Native = requireOptionalNativeModule<NosotrosPrivacyNative>('NosotrosPrivacy');

/** Pide a Android que no muestre el contenido de la app en "recientes". */
export function setRecentsProtection(enabled: boolean): void {
  try {
    Native?.setRecentsProtection(enabled);
  } catch {
    // sin módulo nativo: queda solo la pantalla de privacidad de JS
  }
}

export const recentsProtectionAvailable = !!Native;
