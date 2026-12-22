# Chat y privacidad · 1.4.0

## Orden de despliegue

1. Verifica el proyecto de Nosotros y su copia de seguridad. La tabla chat_messages debe tener identificadores UUID. Si existe una tabla experimental con identificadores bigint, migra sus datos antes de continuar.
2. En el editor SQL de Supabase, sobre el esquema base, aplica en orden las migraciones pendientes. Usa los archivos completos. Los prefijos de fecha se repiten, por lo que no conviene ejecutar db push por fecha.
   - [Chat](supabase/migrations/20261220_001_chat.sql)
   - [Privacidad de notificaciones](supabase/migrations/20261221_001_notification_privacy.sql)
   - [Multimedia y programación](supabase/migrations/20261221_002_multimedia.sql)
   - [Apertura única y temporizador](supabase/migrations/20261221_003_ephemeral.sql)
3. Con Supabase CLI autenticado, desde la raíz ejecuta `supabase functions deploy chat-private --project-ref eaygaaswpdiymfhqvruq`. La configuración del repositorio deja la validación al manejador. GET verifica la sesión con Auth antes de reclamar el archivo. POST comprueba el secreto de limpieza mediante una función reservada al servicio. Nunca copies la clave de servicio a la app.
4. Ejecuta [activate-cleanup.sql](supabase/activate-cleanup.sql) en ese mismo proyecto. Requiere Vault, pg_net y Cron. La URL corresponde al proyecto de Nosotros. En otra instancia, cambia la URL antes de ejecutar el archivo. El secreto aleatorio se genera dentro de Vault. El antiguo script clean-chat.mjs ya no hace falta con la cola activa.
5. Comprueba en Cron los trabajos nosotros-chat, nosotros-expire y nosotros-purge. Revisa la respuesta de pg_net y los registros de la función. El éxito del trabajo SQL solo confirma que la petición se encoló. Verifica que ambos buckets son privados, que no hay políticas generales que den acceso al resto de usuarios y que Storage admite 50 MiB.
6. Ejecuta `npm ci` y genera una compilación nativa nueva en ambos teléfonos. Para Android, usa `npm run apk` con el SDK y las credenciales locales de firma o `eas build --platform android --profile preview` en la cuenta autorizada. Conserva la firma existente. Las versiones anteriores no incluyen todos los módulos. En iOS se necesita además el cliente OAuth real del proyecto.

## Prueba de aceptación

- En el chat pulsa **+**. Selecciona hasta diez archivos. Revisa cada vista previa, alterna entre estándar y HD, interrumpe la red durante un video grande y cancela otra subida. En archivos de más de 6 MiB se reanuda por bloques durante la sesión con reintentos limitados. Si se cierra la app, el archivo sigue en la cola y se envía al abrir el chat; solo hay que elegirlo otra vez si el sistema borró la copia.
- Graba una nota pulsando o manteniendo el botón. Desliza a la izquierda para cancelar o hacia arriba para seguir grabando. Comprueba pausa, escucha previa, velocidad y el límite de cinco minutos.
- En una foto, video o audio activa **①** antes de enviar. El receptor confirma la apertura. El emisor y otras cuentas no pueden descargarlo. Comprueba que dos intentos simultáneos solo entregan un archivo y que el visor se cierra al salir o al terminar la reproducción. El cliente borra el archivo temporal al cerrar y limpia residuos al arrancar.
- La autorización se consume antes de descargar. Una interrupción puede perderla. La marca «Abierto» indica autorización, no reproducción completa. Una sola apertura limita descargas en la app, sin impedir que un dispositivo modificado o una cámara externa haga una copia. No hay cifrado de extremo a extremo.
- Activa **+ → Mensajes temporales**. El plazo rige desde el envío y solo para los mensajes posteriores. Se usa el plazo más corto para una apertura única, con máximo de siete días. Comprueba que el contenido desaparece también de respuestas, visor y búsquedas. Los mensajes con caducidad no se guardan en el historial local de confirmados.
- El servidor comprueba expiraciones cada minuto. Los archivos abiertos se encolan con diez minutos de margen para la descarga. La limpieza procesa hasta 50 por lote cada cinco minutos. Los archivos sin mensaje se detectan tras 24 horas. Si falla el proceso, revisa chat_purge. Las URLs normales ya firmadas pueden funcionar hasta diez minutos y las temporales hasta un minuto desde la firma.
- En la lupa, activa **Multimedia**. En fotos normales, comprueba la opción explícita de compartir una copia en Fotos mediante Cloudinary. Los fondos, apodos, colores y el mensaje fijado se guardan en el teléfono. Mantén pulsado el aviso fijado para quitarlo.
- Programa un texto y cierra la aplicación. Comprueba la entrega en el siguiente ciclo de un minuto, cancela otro mensaje y verifica que las notificaciones respetan la privacidad.

## Pruebas sin datos reales

Con Node 24 ejecuta desde la raíz:

```sh
npm run typecheck
npm test -- --runInBand
npm ci --prefix supabase/tests
node supabase/tests/chat-local.mjs
node supabase/tests/edge-local.mjs
```

La prueba SQL usa PostgreSQL en memoria y simula esquemas de Supabase, Vault y Cron. La prueba de la función simula HTTP. Las pruebas físicas requieren el entorno desplegado.
