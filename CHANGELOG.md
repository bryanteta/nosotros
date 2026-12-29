# Changelog

## Copia de fotos y videos en casa

- La emisora guarda una copia de las fotos, videos, audios y stickers del chat y de las fotos instantáneas. En la nube no se borra ni cambia nada.
- El chat pide primero esa copia; si la emisora está apagada, va lenta o no tiene el archivo, usa la nube como siempre.
- Los mensajes temporales y de una sola vez no se copian. Lo que se borra en la app se borra también de la copia.
- Usa la sesión de la pareja: sin claves de administrador, migraciones ni módulos nativos nuevos. Inactiva mientras `src/config/emisora.ts` esté vacío.

## Nuestra música

- Los dos escuchan la misma canción a la vez, también con la pantalla apagada. La música es de ustedes: vive en su propia computadora (la emisora, carpeta [emisora/](emisora/README.md)).
- Lista con buscador, cola compartida (quién puso cada una, pasar a otra, subir, quitar, mezclar), invitar y un reproductor pequeño en las pestañas y el chat.
- Pausar, adelantar o cambiar de canción vale para los dos, también desde la notificación o los audífonos. "Dejar de escuchar" solo saca a quien lo toca.
- Una nota de voz o una grabación detiene la música solo en ese teléfono y después se reincorpora donde va el otro.
- Ajuste manual para audífonos Bluetooth, que suenan un poco tarde.
- La emisora reconoce a la pareja por su sesión de Nosotros. Sin tablas nuevas en Supabase, sin otra contraseña y sin módulos nativos nuevos.
- Mientras `src/config/emisora.ts` esté vacío, la función no aparece en la app.

## El teclado ya no tapa lo que se escribe

- Al enviar fotos o videos, la descripción y el botón Enviar quedan a la vista sobre el teclado. La descripción crece con el texto en vez de quedarse en una línea.
- Lo mismo en el resto de hojas y pantallas con campos de texto (buscar, estado, ánimo, calendario, stickers, toques, fotos). Sin módulos nativos nuevos.

## Chat más ligero al escribir y con el uso

- Las animaciones que no paran (avatar de Inicio, corazón, "escribiendo", "grabando") las lleva el sistema, y la de Inicio se detiene al salir de esa pantalla. Antes ocupaban más de medio núcleo del teléfono con el chat quieto.
- Lo que se escribe vive en la barra de escritura (`Composer`): cada letra repinta solo esa barra, no la conversación, las hojas ni las herramientas.
- Al volver abajo, el historial cargado al subir se suelta a los 5 s y quedan 150 mensajes. Sigue en el servidor y se carga otra vez al subir.
- Enviar un mensaje propio ya no consulta las notificaciones del sistema, y las confirmaciones repetidas no repintan nada.
- Corregido: editar o eliminar un mensaje viejo que no estaba cargado podía dejar un hueco al subir por la conversación.
- Medidas en [RENDIMIENTO.md](RENDIMIENTO.md). Sin migraciones ni módulos nativos nuevos.

## Experiencia y estabilidad

- Fotos y videos aparecen en el chat al enviarlos, con progreso circular, porcentaje y cancelar. Siguen subiendo al salir del chat, dos a la vez, y se reintentan sin volver a elegirlos.
- Mensajes, reacciones y estados (enviado, entregado, leído) se animan solo cuando ocurren, no al recorrer el historial. Respeta "Quitar animaciones".
- Chat: contador exacto de nuevos, vuelve a donde estabas, responder algo antiguo no mueve la lista y, al ir a un mensaje citado, el botón regresa a la respuesta.
- Buscar por fecha, sola o con texto, e ir a ese día.
- Menú del chat → "Fotos, videos, audios y enlaces": galería por fechas y por páginas. Sin eliminados, ocultos ni contenido de una sola apertura; lo temporal lleva un reloj, no se guarda y desaparece a su hora.
- Errores en español, con reintento, y botón a Ajustes cuando un permiso quedó denegado. Un fallo en una pantalla o mensaje ya no deja la app en blanco.
- La app abre sin conexión con lo guardado. Las peticiones tienen límite de tiempo.
- Corregido: un mensaje escrito mientras salía el anterior se quedaba pendiente; faltaban mensajes si llegaban más de 50 sin abrir el chat; el borrador se perdía al salir enseguida; el contador sumaba uno aunque llegaran varios.
- Ir a un mensaje lejano llega siempre a su sitio. Con letra grande o pantalla pequeña ya no se enciman ni cortan Inicio, el encabezado del chat, las pestañas y los botones.
- Resultados y pendientes en [PRUEBAS.md](PRUEBAS.md). Sin migraciones ni módulos nativos nuevos.

## Estados temporales

- Mi estado: 12 sugerencias o texto propio de hasta 60 caracteres, emoji y duración de 30 minutos a 24 horas o hasta quitarlo. Se puede editar, ocultar y quitar.
- Se ve en Inicio, en el perfil de la pareja y como insignia junto al avatar del chat; al tocarla se abre completo.
- Respuestas según el estado (abrazo, "Yo también", "Estoy aquí", "Buenas noches", abrir Chispa). Solo se envían al tocarlas y usan los toques existentes.
- Independiente del mood: una fila por persona, sin historial, y caduca con la hora del servidor.
- Realtime solo transmite que hubo un cambio. El contenido se pide a `status_get`, que aplica pareja, vencimiento y "oculto".
- Aviso opcional para quien comparte y para quien recibe; respeta silencio, horario y privacidad de notificaciones.
- Requiere la migración 009 antes de publicar la app.

## Notas de voz

- Grabar manteniendo pulsado el micrófono: izquierda cancela, arriba bloquea. Pausa, revisión, borrar y volver a grabar, y envío de una sola apertura.
- Reproducción dentro de la burbuja: ondas para ir a cualquier punto, 1×, 1.5× y 2× (se recuerda), tiempo transcurrido y restante, y audios nuevos destacados.
- Un solo reproductor para todo el chat; se libera al salir, bloquear, recibir una llamada o tras 30 s en pausa.
- Los audios se descargan solo al tocarlos. Los temporales se escuchan con un enlace breve y no se guardan.
- Al salir o bloquear, el micrófono se cierra y la grabación queda lista para revisar. Nunca graba en segundo plano.
- Las ondas (40 niveles) viajan en `media_meta.wave`; los audios anteriores muestran un patrón neutro. Sin migración ni módulos nativos nuevos.

## Información de mensajes

- Mantén pulsado un mensaje propio → Información: vista previa, estado y horas de envío, entrega, lectura, apertura o reproducción y edición.
- Horas del servidor, una sola vez por evento. Lo anterior a esta versión aparece como no disponible.
- Ajuste "Confirmaciones de lectura y reproducción" en Privacidad y avisos, aplicado en la base de datos.
- `active_until` deja de ser visible para la pareja.
- Requiere la migración 008 antes de publicar la app.

## Presencia del chat

- Encabezado de alto fijo con un solo estado a la vez, transición suave y punto verde sobre el avatar.
- Burbuja con el avatar de la pareja: tres puntos al escribir, micrófono y ondas decorativas al grabar. No se transmite texto, audio ni nivel de voz.
- Corazón en vivo por el canal privado `chat:<pareja>`: ambos dentro y con permiso, límite de 3 segundos, sin mensajes ni base de datos. Ambos teléfonos necesitan esta versión.
- Corregido: reconectar el canal borraba la invitación de Chispa; la última conexión se actualiza cuando la pareja se va.
- Preferencias en Chat → Privacidad y avisos: corazón, vibración y animaciones. Se respeta "Quitar animaciones" del sistema.
- Sin migraciones ni módulos nativos nuevos.

## Rendimiento y almacenamiento · versionCode 6

- Caché privada de fotos, audios, videos y stickers con límite de 150 MB y borrado de lo menos usado.
- Las fotos nuevas llevan una miniatura ligera; la original se descarga al abrirla. Requiere la migración `20261224_007_miniatures.sql`; sin ella se usa el original, como antes.
- La lista repinta solo lo que cambia y mantiene la posición si estás leyendo mensajes antiguos.
- Un solo canal de cambios, reintentos progresivos y sin temporizadores de reintento en segundo plano.
- Ajustes → Almacenamiento y datos. Distinguir WiFi de datos móviles necesita el APK nuevo (`expo-network`).
- Los videos se pausan al salir de la app y el reproductor se libera al cerrar el visor.
- Medidas en [RENDIMIENTO.md](RENDIMIENTO.md).

## Modo oscuro nuevo

- Fondo casi negro azulado, tarjetas y bordes más fríos, Llegué en verde oscuro y Afuera en rojo oscuro con texto blanco, avatares con fondo degradado y resplandor tenue. El modo claro no cambia.
- Corregido: íconos y textos blancos sobre verde claro en el chat y los stickers en modo oscuro.
- `scripts/build-apk.js` regenera siempre la fecha del paquete; antes un APK nuevo podía abrir una actualización OTA anterior en lugar de su propio código.

## 1.4.0 · versionCode 5

- Incluye en el binario: capturas compartidas, stickers, chat más fluido, visor de fotos, presencia opcional, lectura por visibilidad y sincronización paginada.
- La presencia ("En línea y última conexión") necesita la migración `20261223_006_presence.sql`.
- Corregido: al reconectar durante otra sincronización se podía perder un mensaje hasta la siguiente.

## Capturas compartidas, fluidez del chat y visor de fotos

- **Capturas para los dos:** la protección de capturas se guarda también en el perfil y cada teléfono aplica la opción más estricta entre la suya y la de su pareja. Requiere la migración `20261222_005_capture_shared.sql` y la versión nueva en ambos teléfonos.
- **Chat más fluido:**
  - El estilo del chat ya no cambia de identidad en cada render; antes todas las burbujas se repintaban con cada letra.
  - El fondo de pantalla (imagen en base64) ya no se reenvía a la vista nativa al escribir.
  - La lista usa `renderItem` y callbacks estables.
  - Las fotos reutilizan su enlace firmado (antes se pedía y descargaba de nuevo al volver a verlas) y la miniatura se decodifica a su tamaño.
- **Visor de fotos:** barra superior con botón de cerrar, acciones Guardar y Compartir en Fotos con iconos, estado de carga y confirmación breve en pantalla. Miniaturas, videos y notas de voz con diseño nuevo.

## Cambios del chat · pendientes de distribución

- Ajustar fondo desde Personalizar. Arrastra la foto, modifica el zoom y ajusta la opacidad. Los fondos anteriores se conservan.
- Acceso directo a la cámara y a la grabación de voz con previsualización.
- Chispa en el icono de llama. Ambos pueden elegir intensidad desde el mismo teléfono o por el canal privado del chat. No escribe tarjetas en el historial ni envía notificaciones.
- Sin nuevas dependencias nativas ni migraciones SQL. Ambos teléfonos necesitan esta actualización para jugar a distancia.

## 1.4.0 · 2026-12-21 (versionCode 4)

- Adjuntos de una apertura, temporizador para nuevos mensajes y limpieza programada.
- Miniaturas, grabación con gestos, personalización local, filtro multimedia, mensajes fijados y reintentos por bloques.
- Se necesita un nuevo binario. Consulta [Chat y privacidad](CHAT-MULTIMEDIA.md).

### Despliegue
- En producción: migraciones `002_multimedia` y `003_ephemeral`, `activate-cleanup.sql` y la función `chat-private`. La función se publicó sin la verificación JWT del gateway, porque valida la sesión ella misma. Antes se hizo una copia en el esquema privado `backup_20261221`.
- Trabajos `nosotros-chat` y `nosotros-expire` (cada minuto) y `nosotros-purge` (cada 5 minutos) activos.

### Corregido
- La limpieza de `chat-private` ahora entrecomilla las rutas en el filtro `in.(...)` de PostgREST. Sin comillas, la cola `chat_purge` podía no vaciarse.
- Se añadió la dependencia `expo-asset`, que pedía `expo-doctor`.
- `android.versionCode` explícito (4), para que el APK se instale como actualización.

## [Sin publicar] — 2026-12-20

### Añadido
- **Privacidad visual** (Ajustes → Privacidad y seguridad): ocultar el contenido en apps recientes, bloquear capturas y grabaciones (chat, fotografías o toda la app) y elegir qué muestran las notificaciones (también en el servidor). Requiere APK nuevo (versión 1.2.0) y la migración `20261221_001_notification_privacy.sql`.
- **Bloqueo con huella, rostro o código del teléfono** (Ajustes → Privacidad y seguridad), con tiempo de bloqueo configurable y pantalla de bloqueo propia. Requiere APK nuevo (versión 1.1.0).
- **Chat privado de pareja** (fases 2 y parte de la 3):
  - **Mensajes de texto:**
    - Envío optimista con id de cliente y sin duplicados.
    - Cola sin conexión que sobrevive al cierre de la app, con reintento automático y manual.
    - Historial paginado de 50 en 50 con cursor, y resincronización al reconectar.
  - **Estados del mensaje:** Pendiente, Enviando, Enviado, Entregado, Leído y Error. Entregado y Leído solo aparecen con confirmación real de la pareja.
  - **Tiempo real:** mensajes, ediciones, eliminaciones, reacciones y confirmaciones.
  - **Escribiendo… y "En el chat"** por canal privado (Broadcast y Presence).
  - **Respuestas:** se responde deslizando a la derecha o con pulsación prolongada. Tocar la cita salta al original y lo resalta.
  - **Reacciones** ❤️ 😂 😍 🥺 😘 😢 🔥 👍: una por persona; se pueden cambiar o quitar.
  - **Edición y eliminación:**
    - Editar dentro de 15 minutos (validado en el servidor), con la etiqueta "Editado".
    - Eliminar para ambos ("Este mensaje fue eliminado") o solo para mí.
    - Copiar texto y marcar favoritos privados.
  - **Búsqueda de texto y lista de favoritos.**
  - **Interfaz:**
    - Separadores de fecha, agrupación de mensajes seguidos y marca "mensajes nuevos".
    - Botón para volver al último mensaje, con contador.
    - Enlaces tocables, borrador guardado y límite de 2000 caracteres.
    - Modo claro y oscuro.
  - **Inicio:** botón de chat con contador de no leídos (reemplaza al engrane; Ajustes sigue en la foto de perfil).
  - **Notificaciones enviadas por el servidor** (`pg_net` → Expo):
    - Vista previa discreta por defecto.
    - Preferencias: activar, mostrar texto, sonido, vibración y silenciar 1 h, 8 h o siempre.
    - No notifica si el receptor tiene el chat abierto, y tocar la notificación abre el chat.
- Migración `supabase/migrations/20261220_001_chat.sql` (idempotente, sin borrar datos).
- Pruebas con Jest (`npm test`): 25 pruebas del contador de relación y de la lógica del chat.

### Corregido
- **Contador de relación:** del 31 de enero al 1 de marzo de 2025 mostraba días negativos. Ahora da 29 días, sin valores negativos, con meses de 28 a 31 días y años bisiestos.
- **Aniversario del 29 de febrero:** en años no bisiestos se celebra el 28 (antes saltaba al 1 de marzo).

### Cambiado
- **Al cerrar sesión, borrar la cuenta o desvincularse** se borra la copia local del chat del teléfono.
- **README** actualizado a la arquitectura real (Supabase).

## 8aa7eec — Mudanza a Supabase
- Supabase como base principal; Firebase como importación y copia diaria.
- Botón "Estoy afuera" con alarma nativa en Android.
