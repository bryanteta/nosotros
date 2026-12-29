# Emisora de "Nuestra música"

Servicio pequeño para la computadora que guarda las canciones. Sirve los archivos y dice a los dos
teléfonos qué suena y desde qué hora, para que lo escuchen a la vez.

- **Canciones:** las de `/srv/musica` (subcarpetas incluidas). Lo que se copie ahí aparece solo.
- **Quién entra:** el teléfono presenta su sesión de Nosotros; la emisora le pregunta a Supabase a qué
  pareja pertenece y solo acepta la configurada en `PAREJA`. No hay tablas nuevas ni otra contraseña.
- **Qué guarda:** la cola, la canción actual, las portadas y copias listas para reproducir (hasta 10 GB)
  en `/var/lib/nosotros-musica`. Nunca modifica tu carpeta de música.
- **Red:** solo escucha dentro de la computadora. Para usarla fuera hace falta HTTPS por delante.

Los mp3 y AAC se copian sin perder calidad a un formato con índice exacto; FLAC y los demás se convierten a
AAC de 256 kbps. Así "1:20" es el mismo instante en los dos teléfonos.

| Archivo | Qué hace |
| --- | --- |
| `servidor.cjs` | Entrada, conexiones y archivos |
| `sala.cjs` | Qué suena, cola y reloj |
| `biblioteca.cjs` | Títulos, portadas y conversión |
| `copia.cjs` | Copia de fotos, videos y audios |
| `pruebas.cjs` | `node emisora/pruebas.cjs` (necesita ffmpeg y `npm install`) |

## Instalar o actualizar

1. Copiar esta carpeta a la emisora y ejecutar `sudo bash instalar.sh [id-de-la-pareja]`.
2. Completar `/etc/nosotros-musica.env` y reiniciar: `sudo systemctl restart nosotros-musica`.
   Si `PAREJA` no coincide, `journalctl -u nosotros-musica` muestra el id de la que intentó entrar.
3. Poner la dirección HTTPS en `src/config/emisora.ts`. Mientras esté vacía, la app no muestra la función.

## Copia de fotos y videos

Cuando uno de los dos abre la app, la emisora usa su sesión (solo en memoria, dura una hora) para copiar lo
que falte en `/var/lib/nosotros-musica/copia`: fotos, videos y audios del chat, stickers y fotos instantáneas.
Repite la revisión cada 5 minutos. No necesita claves de administrador.

- **En la nube solo lee.** Los originales siguen en Supabase y Cloudinary; esto no libera espacio allá.
- **No copia** mensajes temporales ni de una sola vez.
- **Lo borrado en la app** deja de servirse en la siguiente revisión y se quita del disco 24 horas después. Si de
  golpe falta más de la mitad de los archivos (y más de 20), lo toma como un posible fallo y no borra nada.
- **La app** pide primero aquí los archivos del chat y, si no responde o no los tiene, usa la nube. Las fotos
  instantáneas se copian, pero la app las sigue mostrando desde Cloudinary.
- Se detiene si quedan menos de 5 GB libres. `COPIAR=no` en `/etc/nosotros-musica.env` la desactiva.
- Los archivos no están cifrados en el disco: quien tenga la computadora y su contraseña puede verlos.
- Es un solo disco. No sustituye a la nube como respaldo.
