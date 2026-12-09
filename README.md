# Nosotros 💞

App móvil para parejas (iOS y Android): estado de ánimo en tiempo real, calendario compartido, toques rápidos con vibración y fotos instantáneas.

**Stack:** Expo SDK 54 · React Native 0.81 · TypeScript estricto · React Navigation 7 · NativeWind 4 · Reanimated 4 · Firebase (Auth, Firestore) — plan gratuito Spark, sin tarjeta · Expo Notifications.

## Estructura

```
App.tsx                      Proveedores + navegación + toast de toques
src/
  config/firebaseConfig.ts   ← pega aquí tus credenciales
  services/firebase.ts       Inicialización y TODAS las operaciones con Firestore
  services/notifications.ts  Permisos, token push y envío de push (Expo → FCM/APNs)
  context/AuthContext.tsx    Google Sign-In + perfil del usuario en tiempo real
  context/CoupleContext.tsx  Pareja, vinculación por código, perfil de la pareja, toques entrantes
  context/ThemeContext.tsx   Modo claro/oscuro persistido en AsyncStorage
  navigation/                Stack raíz (onboarding → tabs) + 5 pestañas con barra propia
  screens/                   Login, Vinculación, Configuración inicial, Inicio, Ánimo,
                             Calendario, Toques, Fotos, Ajustes
  components/                UI base, avatar SVG con expresiones, bottom sheets, etc.
  constants/ utils/ types/
firestore.rules
```

## Puesta en marcha

### 1. Firebase
1. Crea un proyecto en <https://console.firebase.google.com>.
2. **Authentication → Método de acceso → Google:** actívalo.
3. **Firestore Database:** créala (modo producción). No hace falta Storage.
4. **Configuración del proyecto → Tus apps → Agregar app web.** Copia el objeto de configuración en `src/config/firebaseConfig.ts`.
5. Publica las reglas de seguridad:
   ```bash
   npm i -g firebase-tools
   firebase login
   firebase use --add        # elige tu proyecto
   firebase deploy --only firestore:rules
   ```
   No hace falta crear índices compuestos: todas las consultas usan índices simples.

### 2. Google Sign-In (IDs de cliente OAuth)
En Google Cloud Console (mismo proyecto) → *APIs y servicios → Credenciales*:
- **Web client** (lo crea Firebase al activar Google): su ID va en `webClientId`.
- **iOS:** crea un ID de cliente OAuth tipo iOS con el bundle id `com.nosotros.app` → `iosClientId`.
- **Android:** crea uno tipo Android con el paquete `com.nosotros.app` y la huella SHA-1 de tu build
  (`eas credentials` la muestra) → `androidClientId`.

Si cambias el bundle id/paquete en `app.json`, usa el mismo valor en los clientes OAuth.

### 3. Notificaciones push
Las push usan el servicio de Expo (que entrega vía FCM en Android y APNs en iOS):
```bash
npm i -g eas-cli
eas login
eas init          # rellena extra.eas.projectId en app.json
```
- **Android:** sube la clave de cuenta de servicio de FCM v1 con `eas credentials` (Android → Push Notifications).
- **iOS:** `eas credentials` genera la clave APNs automáticamente.

### 4. Ejecutar
Google Sign-In, cámara y push **no funcionan en Expo Go**: usa un *development build*.
```bash
npm install
npx expo install --fix         # alinea versiones con el SDK
eas build --profile development --platform android   # o ios
npm start                      # abre el dev build en el teléfono
```
Alternativa local (con Android Studio / Xcode): `npx expo run:android` o `npx expo run:ios`.

## Cómo funciona

- **Vinculación:** cada persona sin pareja tiene un documento `couples/{id}` "pendiente" con un código de 6 caracteres. Cuando la otra persona ingresa el código, una transacción ocupa `user2Id` y fija su `coupleId`; el creador lo ve en tiempo real y fija el suyo. Con uno de los dos códigos basta.
- **Configuración inicial:** tras vincularse, cada uno elige su avatar; la fecha de aniversario es compartida (si la pareja ya la puso, aparece precargada).
- **Avatar dinámico:** personajes SVG originales (`components/Avatar.tsx`) con 6 expresiones, una por estado de ánimo. Inicio muestra el de tu pareja y cambia en cuanto actualiza su estado.
- **Toques:** tocar el avatar en Inicio, los botones de la pestaña Toques o el mensaje personalizado crean un documento en `pokes` y mandan una push. Con la app abierta, el receptor ve un toast y siente vibración; el **zumbido** usa un canal Android de vibración intensa y una ráfaga háptica.
- **Calendario:** el registro se guarda en `calendar_events` y aparece al instante para ambos. Mantén presionado un registro para eliminarlo.
- **Fotos:** se comprimen (720 px, JPEG) y se guardan dentro de Firestore como base64 (sin Storage ni plan de pago); el feed se actualiza en tiempo real.
- **Desvincular:** borra el documento de pareja; el teléfono de la otra persona lo detecta y vuelve a la pantalla de vinculación.

## Limitaciones conocidas
- El *widget* de pantalla de inicio del teléfono (estilo Locket) requiere código nativo (WidgetKit / App Widgets) y no está incluido; las fotos sí se ven dentro de la app.
- El envío de push se hace desde el cliente con el token de Expo de la pareja. Para producción a gran escala conviene moverlo a una Cloud Function que escuche `pokes`, `mood_history` e `instant_photos`.
