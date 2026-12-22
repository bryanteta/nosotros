# Nosotros 💞

App privada para parejas (Android e iOS): chat privado, estado de ánimo en tiempo real, calendario compartido, toques con vibración, fotos instantáneas, "Llegué a casa" y "Estoy afuera" (alarma).

**Stack:** Expo SDK 54 · React Native 0.81 · TypeScript estricto · React Navigation 7 · NativeWind 4 · Reanimated 4 · **Supabase** (Auth con Google, Postgres con RLS, Realtime) · Firebase (solo importación antigua y copia diaria) · Cloudinary (fotos de la galería) · Expo Notifications · módulo nativo propio `modules/nosotros-alarm` (Android).

Para instalar **1.4.0** sigue la [guía de chat y privacidad](CHAT-MULTIMEDIA.md). Comprueba las cuotas del plan de Storage y de las funciones antes de activar videos.

## Estructura

```
App.tsx                         Proveedores, navegación, avisos globales
index.ts                        Registra la tarea de alarma en segundo plano
modules/nosotros-alarm/         Alarma nativa Android (MediaPlayer USAGE_ALARM + servicio en primer plano)
supabase/
  schema.sql                    Esquema base (perfiles, parejas, ánimo, calendario, fotos, toques)
  migrations/20261220_001_chat.sql   Chat privado (tablas, RLS, funciones, push del servidor, realtime)
src/
  config/                       Claves PÚBLICAS (Supabase publishable, Cloudinary, Firebase web)
  services/db.ts                Operaciones de la app con Supabase
  services/chat.ts              Operaciones del chat (mensajes, reacciones, leídos, realtime)
  services/chatLogic.ts         Lógica pura del chat (con pruebas)
  services/chatStorage.ts       Copia local: caché, cola de salida y borradores
  services/legacy.ts            Importación desde Firebase y copia diaria
  services/notifications.ts     Canales, permisos y envío de push
  hooks/useChat.ts              Estado de la conversación
  hooks/useChatUnread.tsx       Contador de no leídos + confirmación de "entregado"
  context/                      Auth, pareja, tema
  navigation/                   Stack raíz (Inicio, Ajustes, Chat) + 5 pestañas
  screens/  components/  components/chat/  constants/  utils/  types/
  __tests__/                    Pruebas Jest
```

## Puesta en marcha

### Supabase
1. En el **SQL Editor** del proyecto ejecuta, en orden:
   1. `supabase/schema.sql`
   2. Las migraciones y la función indicadas en [Chat y privacidad](CHAT-MULTIMEDIA.md), en orden.

   Activa la limpieza después de desplegar la función.
2. **Authentication → Providers → Google:** activado con el Web Client ID y el Android Client ID ("Skip nonce checks" activado).
3. **Realtime → Settings:** deja permitido el acceso a canales privados (lo usa "escribiendo…").
4. La app solo usa la clave **publishable** (`src/config/supabase.ts`). Nunca pongas la `service_role` en la app.

### Notificaciones
- Las de toques, ánimo, etc. se envían desde la app con el servicio de Expo.
- **Las del chat las envía el servidor:** el trigger `chat_notify` usa `pg_net` y llama a Expo. El token de push de la pareja nunca sale de la base de datos, y el servidor respeta las preferencias, el silencio y si el chat está abierto.
- **Android:** la clave FCM v1 debe estar subida en expo.dev → Credentials.

### Desarrollo
```bash
npm ci
npm run typecheck
npm test
npx expo-doctor
npm start            # con un development build (Google Sign-In no funciona en Expo Go)
```

### APK de prueba (local, sin EAS)
```bash
node scripts/build-apk.js        # deja el APK en apk/
```
Requisitos:
- Android SDK + JDK 17.
- `credentials.json` y `credentials/` en la raíz. Contienen la llave de firma, **no están en git** y deben guardarse aparte: sin esa llave no se puede actualizar la app instalada.

### Actualización por aire (OTA)
```bash
eas update --channel preview --platform android --message "..."
```
Solo para cambios de JavaScript. Los cambios nativos (módulos o permisos nuevos) requieren un APK nuevo.

## Chat: cómo funciona
- **Privacidad:** cada mensaje pertenece a la pareja (`couple_id`).
  - Las políticas RLS solo dejan leer y escribir a los dos miembros actuales, y el servidor fija la hora y valida remitente y respuestas.
  - Al desvincularse, la pareja se borra y con ella el chat. Una pareja nueva empieza de cero.
- **Cifrado:** el tráfico va cifrado (HTTPS/WSS) y en el servidor lo protege RLS. **No hay cifrado de extremo a extremo** (ver ROADMAP).
- **Envío:**
  - Cada mensaje tiene un id generado en el teléfono (`client_message_id`, único por remitente), así que los reintentos nunca duplican.
  - Sin conexión, el mensaje queda en una cola guardada en el teléfono y se envía solo al volver la red.
- **Entregado / leído:** una sola fila por persona (`chat_read_state`) con hasta qué hora recibió y leyó. "Entregado" se marca cuando el teléfono de la pareja descarga el mensaje; "Leído", cuando abre el chat.
- **Información de un mensaje:** `chat_message_events` guarda una hora del servidor por mensaje y tipo (entregado, leído, abierto). Se borra con el mensaje, al eliminarlo o al caducar. Si alguien apaga sus confirmaciones, la base de datos no entrega sus horas de lectura ni reproducción.
- **Escribiendo… / En el chat:** canal privado `chat:<pareja>` con Broadcast y Presence. No escribe en la base de datos.
- **Editar** (15 min) y **eliminar para ambos** solo mediante funciones del servidor que validan autor y tiempo.

## Bloqueo con huella, rostro o código
Ajustes → **Privacidad y seguridad**.
- **Qué hace:** pide verificar que eres tú (huella digital, reconocimiento facial, Face ID, Touch ID o el PIN, patrón o contraseña del teléfono) al abrir la app y al volver de segundo plano, según el tiempo elegido: inmediatamente, 30 s, 1 min, 5 min o 15 min.
- **Activar o desactivar** también pide verificación. Si el teléfono no tiene ningún bloqueo configurado, la opción queda deshabilitada.
- **Es local:** la preferencia se guarda con `expo-secure-store` solo en ese teléfono (no se sincroniza ni se copia a otros dispositivos). La sesión de Supabase sigue iniciada; el bloqueo es una capa extra.
- **Sin datos biométricos:** la app nunca recibe la huella ni el rostro; `expo-local-authentication` solo devuelve si la verificación salió bien.
- **Arranque sin fugas:** con el bloqueo activo, la app no se monta hasta desbloquear, así que no se ve nada privado ni un instante.
- **Mientras está bloqueada:** el botón atrás no cierra el bloqueo; tocar una notificación abre su pantalla solo después de desbloquear; el chat no marca mensajes como leídos. La alarma de "Estoy afuera" sigue sonando, pero su ventana aparece al desbloquear.
- **Sin bucles:** las idas y vueltas de AppState que provoca el propio diálogo del sistema se ignoran, y el diálogo se abre solo una vez por bloqueo. Si se cancela, se reintenta con el botón **Desbloquear**.
- **Si falla la huella o el rostro,** el mismo diálogo del sistema ofrece el PIN, patrón o código del teléfono.
- Con "Inmediatamente", salir a la cámara, la galería o un permiso del sistema también cuenta como salir de la app y pedirá desbloquear al volver.
- Requiere el APK 1.1.0 o posterior.

## Privacidad visual
También en Ajustes → **Privacidad y seguridad**. Todo menos las notificaciones se guarda solo en el teléfono.

- **Ocultar en apps recientes** (activado por defecto):
  - Android 13 o posterior: `setRecentsScreenshotEnabled(false)` (módulo propio `modules/nosotros-privacy`); las capturas siguen permitidas.
  - Android 12 o anterior: no existe esa API, así que al salir de la app se pone `FLAG_SECURE` y se quita al volver. La miniatura queda en blanco.
  - iOS: pantalla con el logo al quedar inactiva, más el desenfoque del sistema de `expo-screen-capture`.
- **Capturas y grabaciones** (`expo-screen-capture`): permitir, bloquear en el chat, en fotografías o en toda la app.
  - Android: `FLAG_SECURE`; las capturas y grabaciones salen en negro. Las ventanas emergentes (`Modal`) abiertas en esas pantallas heredan la protección.
  - iOS: la librería oculta el contenido en capturas (iOS 13+) y grabaciones (iOS 11+). No se ha probado en un iPhone.
  - Nada impide fotografiar la pantalla con otro dispositivo.
- **Contenido de las notificaciones**: remitente y contenido, solo el remitente, o solo "Tienes una nueva notificación".
  - Se guarda en el perfil de quien recibe (`profiles.notification_privacy`, migración `supabase/migrations/20261221_001_notification_privacy.sql`).
  - Chat: lo aplica el servidor (`chat_notify`).
  - Ánimo, fotos, toques, "Estoy afuera" y demás: se envían desde la app de la pareja, que aplica la preferencia (versión 1.2.0 o posterior; una versión anterior la ignora).
  - Recordatorios del calendario: se programan en el propio teléfono y también la respetan.
  - Al activar el bloqueo, si la persona nunca eligió, se pone "Tienes una nueva notificación".
- **Teclado, ventanas y transiciones**: al bloquear o salir de la app se cierra el teclado; el bloqueo se abre sin animación y encima de cualquier ventana emergente; la alerta de "Estoy afuera" espera al desbloqueo. Los diálogos nativos del sistema (`Alert`) no se pueden cerrar desde la app.
- **Notificación con la app bloqueada**: primero se pide la huella o el código y después se abre su pantalla.
- Para todas las funciones actuales se requiere el **APK 1.4.0**.

## Documentos
- [CHANGELOG.md](CHANGELOG.md): qué cambió.
- [PRUEBAS.md](PRUEBAS.md): qué se probó, con qué resultado y qué falta.
- [ROADMAP.md](ROADMAP.md): qué falta, por fases.
