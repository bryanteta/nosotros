# Roadmap

Estado real a 2026-12-20. ✅ hecho y probado con pruebas automáticas o compilación · 🟡 hecho pero falta probarlo en teléfonos · ⏳ pendiente.

## Fase 1 — Auditoría ✅
Repositorio revisado. No había ninguna implementación previa del chat.

## Fase 2 — Chat funcional 🟡
Código completo. Falta:
- Ejecutar la migración en Supabase (necesita autorización del dueño).
- Probarlo entre los dos teléfonos.

Incluye:
- Base de datos con RLS, mensajes de texto, interfaz, tiempo real, paginación, no leídos, entregado y leído.
- Notificaciones enviadas por el servidor.

## Fase 3 — Chat avanzado
- 🟡 Respuestas, reacciones, edición, eliminación, favoritos, búsqueda de texto, "escribiendo…" y presencia.
- 🟡 Sin conexión: cola de salida y caché de los últimos 80 mensajes en AsyncStorage.
- 🟡 Fotos, video, audios, miniaturas, temporizador, apertura única, temas, fondo, mensajes fijados y programación. El servidor está desplegado y verificado con SQL en producción (2026-12-21); falta la prueba entre dos teléfonos. Consulta la [guía de validación](CHAT-MULTIMEDIA.md).
- 🟡 Filtro de multimedia en búsqueda.
- ⏳ Filtro por fecha y tipo individual.
- ⏳ **Pantallas dedicadas:** medios compartidos y enlaces.
- ⏳ **Selector de emojis** propio (hoy se usa el teclado del sistema).
- ⏳ **SQLite (expo-sqlite)** en lugar de AsyncStorage para un historial offline grande.
- ⏳ **Varios dispositivos por persona:** hoy hay un token de push por perfil. Requiere la tabla `push_devices`.

## Fase 4 — Estabilidad y privacidad ⏳
- **Migración segura desde Firebase:**
  - Verificar la identidad de ambos y pedir confirmación antes de importar.
  - Llevar un registro del resultado y bloquear la importación si las identidades no coinciden.
- **Eliminación real en Cloudinary:** necesita una función de servidor con el API Secret. No se puede hacer desde la app sin exponerlo.
- **Copias de seguridad:**
  - Paginación completa y estado visible.
  - Restauración probada.
  - Evaluar un cron del servidor.
  - El chat **no** se copia a Firebase.
- **Calendario:**
  - Límite de programación de recordatorios.
  - Eventos que ya pasaron en el día.
  - Cancelar recordatorios al cerrar sesión o desvincularse.
  - Avisos 5, 15, 30 y 60 min antes y el día anterior.
  - Eventos recurrentes.
- **"Estoy afuera":** sesiones persistentes con UUID y estados, respuestas rápidas, cancelación sincronizada y consentimiento del receptor.
- **iOS:**
  - Falta el `iosClientId` de Google: el dueño debe crear el cliente OAuth iOS para `com.nosotros.app`.
  - Falta la cuenta de Apple Developer para APNs.
- **Bloqueo biométrico o PIN** y ocultar la app en la vista de recientes.

## Fase 5 — Experiencia de pareja ⏳
Pregunta del día, "¿Qué necesitas ahora?", línea del tiempo, cartas para el futuro, planificador de citas, listas compartidas y widgets.

## Fase 6 — Entrega ⏳
- Pruebas E2E con Maestro.
- Pruebas SQL de RLS con una tercera cuenta.
- APK firmado y probado en los dos teléfonos.

## Costes
Hoy todo cabe en los planes gratuitos:
- **Supabase Free:** 500 MB de base de datos, 2 M de mensajes realtime al mes y 1 GB de Storage.
- **Expo Push:** gratis.
- **Cloudinary Free.**

Las notas de voz y las fotos del chat consumirán Storage; con dos personas no debería pasar del gratuito.
