# Stickers de Nosotros

## Despliegue

1. Con la migración 003 y la limpieza de archivos del chat ya instaladas, ejecutar `supabase/migrations/20261222_004_stickers.sql` en Supabase. Reemplaza la tarea de caducidad para conservar los stickers activos. Si se vuelve a instalar 003, volver a ejecutar 004 al final.
2. Instalar dependencias con `npm ci`. Publicar para los dos teléfonos en el canal de Expo correspondiente si el runtime es compatible o generar la nueva build. Las versiones anteriores muestran «💟 Sticker».
3. Probar entre dos cuentas vinculadas y comprobar que un tercero no puede leer la colección. El bucket chat-private debe seguir privado.

## Prueba en teléfonos

- Abrir la cara junto al campo de texto. Enviar un avatar en respuesta a un mensaje, conservar un borrador y reintentar después de desconectar la red. Mantener pulsado para guardar como favorito. Verificar recientes al abrir de nuevo.
- Crear desde la galería y desde una foto normal del chat. Probar un fondo liso, color, texto y movimiento. Guardar comparte con la pareja de forma permanente. Tocar el sticker lo envía. Las fotos temporales o de una sola apertura quedan excluidas.
- Comprobar que enviar varias veces genera un único archivo. Borrar desde la cuenta creadora y verificar que desaparece para ambos. La cola de limpieza existente elimina el archivo de Storage. Los enlaces firmados emitidos antes del borrado pueden funcionar hasta 90 segundos.
- Los favoritos y recientes son locales. Las animaciones son efectos de entrada. El recorte usa colores conectados al borde y puede quitar partes del sujeto si el contraste es bajo. Volver a Original para deshacerlo.
