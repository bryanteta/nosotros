// Antes que nada: añade TextDecoder('latin1'), que Hermes no trae y usa fast-png (stickers)
import './src/polyfills/textDecoder';
import { registerRootComponent } from 'expo';
import App from './App';

// Primero: la tarea que hace sonar "estoy afuera" con la app cerrada. Solo existe
// en el APK nuevo (necesita expo-task-manager nativo); en uno viejo se omite.
try {
  require('./src/services/outsideTask');
} catch (e) {
  console.warn('[Nosotros] alarma en segundo plano no disponible:', (e as Error).message);
}

registerRootComponent(App);
