# Chat multimedia · 1.3.0

En el chat, pulsa **+** para acceder a cámara, video, galería, nota de voz, detalles, programación y personalización. El apodo, el color de burbujas y el tamaño de letra son locales a cada cuenta y pareja. Los seis detalles son tarjetas de texto con emoji destacado.

## Despliegue

1. Usa una base de prueba con el esquema original, la migración 20261220_001_chat y la de privacidad 20261221_001_notification_privacy. Si tienes la tabla experimental con id bigint, detente. Esta migración requiere el chat de id UUID de la rama principal.
2. Activa Cron en Supabase y ejecuta [20261221_002_multimedia.sql](supabase/migrations/20261221_002_multimedia.sql) desde el editor SQL. Comprueba que existe el bucket privado chat-private y que el límite global de Storage admite 50 MiB. Verifica las políticas existentes de Storage para descartar permisos generales.
3. Configura en un servidor seguro una tarea periódica que ejecute `node scripts/clean-chat.mjs` cada hora con SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el entorno del servidor. Nunca empaquetes esa clave en la app. Procesa hasta 100 objetos sin mensaje de más de 24 horas por ejecución. Sin esta tarea los objetos pueden quedar almacenados. Tras eliminar un mensaje, la política impide firmar nuevas URLs. Las emitidas siguen siendo válidas hasta 10 minutos.
4. Ejecuta `npm ci` y genera una compilación nativa nueva con el flujo Android o iOS del proyecto. El runtime 1.3.0 separa los módulos de audio y video de las instalaciones anteriores. Actualiza ambos dispositivos.

## Pruebas en dos teléfonos

- Comprueba cámara, permisos denegados, mezcla de fotos y videos, límite de 10 elementos y cancelación durante una subida. La subida necesita conexión y se reintenta desde el principio. El mensaje pasa a la cola tras subir el archivo. Los archivos pendientes de asociar caducan a las 23 horas.
- Prueba una foto estándar y otra HD, abrir y guardar en galería, reproducir MP4/MOV y una grabación con pausa y velocidades. Comprueba el bloqueo al salir y el regreso desde la cámara del sistema.
- Escribe un texto, elige **+ → Programar**, introduce la fecha y hora local y cierra la app. El servidor intenta enviarlo en el primer ciclo de un minuto después de la fecha. Comprueba la cancelación de un segundo mensaje y la privacidad de la notificación.
- Repite con una tercera cuenta de prueba sin acceso, borra un adjunto y comprueba la limpieza. La multimedia es normal y puede guardarse. La visualización única requiere otro mecanismo y no está habilitada aquí.
