# Rendimiento del chat y archivos

Se repite con `npm run bench` (compara con otra versión usando `BENCH_OLD`).

## Medido en computadora (Node, datos sintéticos)

| Conversación | Mensaje nuevo: antes → ahora | Página vieja: antes → ahora | Filas nuevas al recibir un mensaje | Burbujas repintadas al sincronizar sin cambios |
| --- | --- | --- | --- | --- |
| 1.000 | 0,62 → 0,14 ms | 0,43 → 0,14 ms | 1.009 → 1 | 50 → 0 |
| 5.000 | 2,51 → 0,61 ms | 2,31 → 0,60 ms | 5.037 → 1 | 50 → 0 |
| 10.000 | 4,19 → 1,14 ms | 4,18 → 1,16 ms | 10.072 → 1 | 50 → 0 |

Los tiempos son de computadora: en un teléfono son mayores; lo comparable es la proporción.

| Archivos | Antes | Ahora |
| --- | --- | --- |
| Enlaces firmados para recorrer 200 fotos | 200 peticiones | 12 (simulado, grupos de 17) |
| Peso por foto en la lista (8 imágenes de prueba, media) | 56 KB (1280 px) | 10 KB (480 px) |
| Canales de cambios del chat con el chat abierto | 2 | 1 |
| Filas montadas al abrir | 24 | 14 |
| Pantallas montadas alrededor de lo visible | 11 | 7 |

Los canales, las filas y las pantallas salen de la configuración del código, no de un cronómetro. Las 200 peticiones de antes también: se pedía un enlace por foto. Las 8 imágenes son fondos de Windows, más ligeros que una foto de cámara.

### Escribir y enviar seguido

Pantalla real del chat con datos inventados (`npm run test:integracion`, `escritura.integration.tsx`), 60 letras y 100 mensajes. Sin teléfono: indica cuánto trabajo se hace, no los milisegundos que tarda un móvil.

| | Antes | Ahora |
| --- | --- | --- |
| Dibujo por letra, 50 / 2.000 mensajes cargados | 5,1 / 2,4 ms | 0,5–0,6 / 0,2 ms |
| Hojas, herramientas y micrófono repintados por letra | 7, 1 y 1 | 0 |
| Los mismos, por mensaje enviado | 21, 3 y 3 | 0, 0 y 2 |
| Filas en memoria 5 s después de leer 1.000 mensajes viejos y bajar | todas | 152 |

El dibujo por mensaje enviado varía demasiado entre pasadas para afirmar una mejora con esta prueba.

En el POCO X3 NFC, con una app aparte y mensajes inventados. Procesador usado (hilo de JavaScript + hilo de pantalla), pareja en línea, una pasada por versión:

| | Antes | Ahora |
| --- | --- | --- |
| Chat abierto sin tocar nada, por segundo | 10 + 678 ms | 0 + 206 ms |
| Por letra | 17 + 20 ms | 11 + 12 ms |
| Por mensaje escrito y enviado | 388 + 634 ms | 312 + 298 ms |
| Inicio sin tocar nada, por segundo | 0 + 520 ms | 0 + 354 ms |
| Por letra tras recorrer mucho historial (pareja desconectada) | 15 + 17 ms | 11 + 10 ms |

La mejora en el teléfono viene de las animaciones sin fin (`useLoop`): con Reanimated cada cuadro volvía a montar la pantalla, y el avatar de Inicio seguía animándose detrás del chat. Repintar solo la barra de escritura, por sí solo, no bajó el gasto por letra en el teléfono. La memoria tampoco bajó: 249–256 MB antes, 278–282 MB ahora, tras sesiones de distinta duración.

## Medido en un POCO X3 NFC (APK versionCode 6, chat real)

| Prueba | Resultado |
| --- | --- |
| Desplazar rápido, 4 tandas de 12 gestos | 1,0–3,1 % de cuadros lentos; mediana 13–14 ms; percentil 95 de 20–23 ms |
| Memoria antes y después de esas tandas | 310 → 308 MB |
| Memoria con una foto abierta y al cerrarla | 339 → 287 MB |
| Abrir y cerrar el teclado leyendo mensajes viejos | los mensajes vuelven a la misma posición exacta |
| Espacio usado: tras limpiar, abrir el chat y abrir una foto | 0 KB, 60 KB, 0,2 MB |

No hay medidas equivalentes de la versión anterior en el teléfono, así que esto no demuestra cuánto mejoró.

## Sin medir

- Batería. La comparación de fluidez con la versión anterior, con datos inventados, está en [PRUEBAS.md](PRUEBAS.md).
- FlashList: no se añadió porque no hay una medición en teléfono que demuestre una mejora sobre la lista actual.

## Cómo funciona

- `fileCache.ts`: archivos en la carpeta privada de la app, una carpeta por usuario y pareja, límite de 150 MB (75–500) y LRU. Máximo 3 descargas a la vez.
- Los mensajes temporales van a `chat-temp/`, que se vacía al salir del chat y al abrir la app. Los de una sola vez no pasan por aquí.
- `signedUrls.ts`: enlaces reutilizados hasta 15 s antes de caducar, sin peticiones repetidas y agrupados.
- `mediaFiles.ts`: la lista usa la miniatura; el original se descarga al abrirlo. Las fotos antiguas no tienen miniatura en el servidor: se descarga el original una vez y se crea en el teléfono.
- `backoff.ts`: reintentos a los 2, 4, 8… s hasta 5 min, solo si algo falló y con la app en primer plano.
- Al cerrar sesión, borrar la cuenta o desvincularse (también si lo hace la otra persona) se borran mensajes, archivos y enlaces del teléfono.
