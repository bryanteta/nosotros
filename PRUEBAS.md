# Pruebas de experiencia y estabilidad

Diciembre de 2026. Solo aparece como probado lo que se ejecutó; el resto está en "Falta probar".

## Cómo se repiten

```sh
npm run typecheck
npm test                    # lógica
npm run test:integracion    # el chat real contra un Supabase falso con 5.000 mensajes
npm run bench               # tiempos
node supabase/tests/chat-local.mjs
```

`src/__integration__/servidorFalso.js` imita la base de datos, el tiempo real y los archivos en 127.0.0.1, con mensajes inventados. Puede cortar la conexión, retrasarla y limitar la velocidad de subida. No sustituye a Supabase: los permisos (RLS) los comprueban las pruebas de `supabase/tests`.

## Resultados en computadora

| Prueba pedida | Qué se ejecutó | Resultado |
| --- | --- | --- |
| Conversación de 5.000 mensajes | Abrir y saltar hasta el primer mensaje | Los 5.000 sin repetidos ni huecos, en 14 consultas |
| Entrada y salida rápida | 25 aperturas y cierres del chat | 0 suscripciones, canales u oyentes sin liberar; ningún aviso de React |
| Modo avión y reconexión | Corte real de conexión, 3 mensajes escritos sin red y 2 recibidos al volver | Salen en orden, una sola vez |
| Cambio de WiFi a datos | Servidor que tarda en responder, y límite de 20 s por petición | La cola sigue; una conexión muerta se corta y se reintenta |
| Segundo plano | 80 mensajes recibidos con el canal cortado | Aparecen los 80 al volver |
| Envío simultáneo de archivos | 6 archivos y un texto | Máximo 2 a la vez, cada archivo una vez; el texto no espera |
| Cancelar y reintentar | Cancelar a mitad; fallo de subida y reintento | Cancelado no envía nada; el reintento no pide elegir el archivo |
| Reintentar una foto de un grupo de tres fallidas | Reintentar solo la última | Sale sin esperar a las otras |
| Salir del chat subiendo | Cerrar la pantalla a mitad de una subida | El mensaje llega una vez |
| App cerrada con una foto en cola | Abrir con la cola guardada | Se envía |
| Búsqueda por fecha | Día con mensajes, día vacío y texto dentro de un día | Correcto; en un día vacío propone el más cercano |
| Galería | Recorrer entera cada pestaña | Sin repetidos, sin eliminados y sin contenido de una sola apertura |

Con 5.000 mensajes, recibir uno nuevo tarda 1,0 ms y crea 1 fila; ordenar 5.000 fotos en la galería, de 5 a 8 ms (computadora; un teléfono tarda más).

## Resultados en un POCO X3 NFC (Android 12)

Con una copia aparte de la app conectada al servidor falso: 5.000 mensajes y fotos inventadas, sin tocar el chat real. La copia ya se desinstaló.

| Prueba | Resultado |
| --- | --- |
| Mensajes nuevos mientras se lee algo antiguo | Contador exacto (3 de 3) y la lista no se mueve |
| Salir y volver al chat | Vuelve al mismo lugar |
| Buscar por fecha, ir a un mensaje citado y regresar | Llega centrado y se resalta |
| Galería: fotos, audios y enlaces; visor y "Ver en el chat" | Correcto |
| 10 entradas y salidas rápidas | Sin errores, 1 conexión abierta; memoria de 298 a 342 MB |
| Sin servidor (conexión cortada desde la computadora) | "Sin conexión · 1 por enviar"; la app abre con lo guardado y el mensaje sale solo al volver |
| 3 fotos a la vez | Anillo, porcentaje y "En espera…"; suben de dos en dos. Con archivos pequeños el porcentaje salta casi directo a 99 % |
| Subida que falla | Reintenta, luego "Toca para reintentar"; las fotos en cola se enviaron tras cerrar y abrir la app |
| Cancelar una subida | No se envía nada |
| Cámara denegada | Mensaje claro y "Abrir ajustes" lleva a los permisos de la app |
| Reacción en vivo; entregado → leído | Se actualizan (simulados por el servidor) |
| Modo oscuro y claro | Inicio, chat, galería y búsqueda legibles |
| Letra al 150 % y pantalla pequeña | Se leen Inicio, chat, pestañas, Ajustes, galería y búsqueda. Simulado dentro de la app, no con los ajustes del teléfono |

Desplazamiento rápido, mismos datos y gestos, 3 tandas por versión:

| Versión | Cuadros lentos | Mediana | Percentil 95 | Memoria |
| --- | --- | --- | --- | --- |
| Anterior (aed7427) | 6,0–7,7 % | 10–11 ms | 21–22 ms | 304 MB |
| Esta | 7,0–8,6 % | 11–12 ms | 22–24 ms | 294 MB |

Los rangos se solapan: no hay mejora de fluidez, y la nueva salió apenas peor. Se midió antes de los últimos retoques (botones, cancelar y grupos de fotos).

Errores encontrados en el teléfono y corregidos:

- Ir a un mensaje lejano se quedaba a medio camino. Comprobado en el teléfono.
- Con letra grande, Inicio se encimaba y se cortaban el nombre del chat, "Calendario" y botones de Ajustes. Comprobado, salvo el último ajuste del tamaño de letra en los botones.
- Mientras una subida esperaba o reintentaba no se veía cómo cancelarla. Comprobado.
- Al reintentar una sola foto de un grupo fallido, subía pero no se enviaba hasta resolver las demás. Comprobado solo con la prueba automática.

## Falta probar

En el teléfono:

- Bloqueo con huella al entrar y salir del chat y de la galería, y la app un rato en segundo plano.
- Modo avión y cambio de WiFi a datos con la antena del teléfono.
- Micrófono y galería denegados; videos reales y archivos grandes.
- TalkBack y la letra grande del propio sistema.

Con dos teléfonos:

- Recepción de notificaciones con la app abierta, en segundo plano y cerrada.
- Entregado, leído y reacciones entre dos personas.
- Todo en el Samsung A15, que además tiene su propio ahorro de batería.

## Límites conocidos

- Los videos no se comprimen al enviar: haría falta un módulo nativo y otro APK. El límite es de 50 MB.
- Las subidas siguen al salir del chat, pero Android puede detenerlas con la app en segundo plano; continúan al volver.
- La posición del chat se recuerda una hora y mientras la app siga abierta.
- La galería agrupa por la hora de envío y muestra los enlaces como texto, sin vista previa: pedirla avisaría al sitio web.
