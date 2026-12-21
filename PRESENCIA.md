# Presencia y lectura del chat

## Despliegue

Aplicar `supabase/migrations/20261223_006_presence.sql` después de las anteriores, incluida 005. Mantener Realtime habilitado. Publicar la app para ambos teléfonos. Las sesiones antiguas solo interpretan la señal de escritura básica.

En **Chat → ⋯ → Privacidad y avisos**, la opción **En línea y última conexión** empieza apagada. Cada persona decide si publica su propia actividad. Se guarda una sola fecha del servidor por persona y pareja. Al desactivar se elimina la fecha. La hora es aproximada si el sistema suspende la aplicación o se corta internet. Mientras la app está activa, se actualiza cada tres minutos y se intenta actualizar al salir.

**Aquí contigo** y **Actividad del chat** conservan el comportamiento de presencia y escritura compartidas dentro del chat por defecto. Son ajustes de este teléfono. Apagar el primero también interrumpe Chispa en vivo. Para ocultar todas las señales del encabezado, apagar tanto la presencia general como Aquí contigo. Las confirmaciones acumulativas de lectura son independientes de estos interruptores.

## Prueba con dos cuentas reales

1. Con la presencia general apagada, abrir la pantalla Inicio. La pareja no debe ver la hora de conexión. Activarla y verificar En línea desde el otro chat. Entrar ambos y comprobar Aquí contigo.
2. Escribir, responder, borrar el borrador y pausar una grabación. Probar subidas normales y de una sola apertura. El indicador temporal caduca a los seis segundos sin renovación y no transmite el contenido del borrador.
3. Revisar mensajes antiguos. Enviar desde el segundo teléfono y comprobar que lo nuevo queda sin leer hasta desplazar la lista. El marcador es acumulativo hasta el último mensaje recibido visible durante 450 ms. No acredita que se haya leído cada mensaje anterior ni abierto sus archivos.
4. Minimizar, bloquear por biometría y regresar rápidamente. Verificar que la presencia se recupera, no hay señales atascadas y llegan los avisos. Si el sistema suspende la red antes del cierre, la supresión de avisos del servidor puede tardar hasta 60 segundos en vencer.
5. Alternar wifi y datos, enviar sin conexión y recuperar. Confirmar la cola sin duplicados, el contador y la descarga de cambios. Medir fluidez y consumo en una conversación extensa.

## Verificaciones locales

Ejecutar `npm run typecheck`, `npm test -- --runInBand` y `node supabase/tests/chat-local.mjs` con las dependencias de pruebas instaladas. La prueba SQL usa PostgreSQL local simulado y no verifica la entrega real de eventos de Supabase ni los avisos push.
