/**
 * Tipo de red (WiFi o datos). El módulo nativo solo viene en los APK desde el
 * versionCode 6: en los anteriores la red es "unknown" y nada se rompe.
 */
import { requireOptionalNativeModule } from 'expo';
import type * as NetworkT from 'expo-network';
import type { NetworkKind } from './mediaSettings';

const Network: typeof NetworkT | null = requireOptionalNativeModule('ExpoNetwork') ? require('expo-network') : null;
export const knowsNetwork = Network !== null;

let kind: NetworkKind = 'unknown';
let online: boolean | undefined;
const back = new Set<() => void>();

function read(s: NetworkT.NetworkState) {
  kind =
    s.type === 'WIFI' || s.type === 'ETHERNET' ? 'wifi' : s.type === 'CELLULAR' ? 'mobile' : 'unknown';
  const now = s.isConnected ?? undefined;
  const returned = online === false && now === true;
  online = now;
  if (returned) back.forEach((l) => l());
}

if (Network) {
  void Network.getNetworkStateAsync().then(read).catch(() => undefined);
  Network.addNetworkStateListener(read);
}

export const networkKind = () => kind;
/** Avisa cuando vuelve la conexión */
export function onBackOnline(listener: () => void) {
  back.add(listener);
  return () => void back.delete(listener);
}
