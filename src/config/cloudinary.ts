/**
 * Fotos en Cloudinary (gratis, sin tarjeta). Mientras `cloudName` esté vacío,
 * la app sigue guardando las fotos comprimidas dentro de Firestore como antes.
 *
 * Para activarlo: crea la cuenta, un upload preset "unsigned" llamado
 * nosotros_unsigned con "Return delete token" activado, y pega aquí tu Cloud name.
 */
export const CLOUDINARY = {
  cloudName: 'bqoz6efz',
  uploadPreset: 'nosotros_unsigned',
} as const;

export const cloudinaryEnabled = (): boolean => CLOUDINARY.cloudName.length > 0;

const base = () => `https://api.cloudinary.com/v1_1/${CLOUDINARY.cloudName}`;

export type CloudinaryImage = {
  url: string;
  publicId: string;
  deleteToken: string | null;
  width: number;
  height: number;
};

function randomId(): string {
  // Nunca metemos el coupleId en la URL pública
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

async function upload(file: unknown): Promise<CloudinaryImage> {
  const form = new FormData();
  form.append('file', file as never);
  form.append('upload_preset', CLOUDINARY.uploadPreset);
  form.append('public_id', randomId());

  // Sin Content-Type: React Native genera el boundary del multipart
  const res = await fetch(`${base()}/image/upload`, { method: 'POST', body: form });
  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!res.ok || !json?.secure_url) {
    throw new Error(json?.error?.message ?? 'No se pudo subir la foto. Revisa tu conexión.');
  }
  return {
    url: json.secure_url,
    publicId: json.public_id,
    deleteToken: json.delete_token ?? null,
    width: json.width,
    height: json.height,
  };
}

/** Sube un archivo local (uri de Expo). */
export function uploadImage(localUri: string): Promise<CloudinaryImage> {
  return upload({ uri: localUri, name: 'foto.jpg', type: 'image/jpeg' });
}

/** Sube una foto vieja guardada como data URI (para migrarla). */
export function uploadImageFromDataUri(dataUri: string): Promise<CloudinaryImage> {
  return upload(dataUri);
}

/** Borra usando el token que devuelve el preset (vale ~10 minutos tras subirla). */
export async function deleteImage(deleteToken: string): Promise<void> {
  const body = new FormData();
  body.append('token', deleteToken);
  await fetch(`${base()}/delete_by_token`, { method: 'POST', body });
}

/** URL optimizada (formato y calidad automáticos, ancho dado). Las fotos viejas en base64 se devuelven igual. */
export function imageUrl(url: string, width = 900): string {
  if (!url.startsWith('https://res.cloudinary.com/')) return url;
  return url.replace('/upload/', `/upload/f_auto,q_auto,w_${width}/`);
}
