import 'firebase/auth';
import type { Persistence } from 'firebase/auth';

// El build de React Native de firebase/auth exporta esta función,
// pero los tipos públicos (web) no la declaran.
declare module 'firebase/auth' {
  export function getReactNativePersistence(storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  }): Persistence;
}
