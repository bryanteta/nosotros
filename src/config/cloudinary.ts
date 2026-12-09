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

/** Corta una espera que no termina, con un mensaje claro. */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * Sube una imagen dada como data URI. Se manda como JSON (no multipart con
 * archivo), que es lo más fiable en Android, y con tiempo límite.
 */
export async function uploadImageFromDataUri(dataUri: string, timeoutMs = 45_000): Promise<CloudinaryImage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${base()}/image/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: dataUri, upload_preset: CLOUDINARY.uploadPreset, public_id: randomId() }),
      signal: controller.signal,
    });
  } catch (e) {
    throw new Error(
      controller.signal.aborted
        ? 'La subida tardó demasiado. Revisa tu conexión.'
        : `No hay conexión con el servidor de fotos (${(e as Error).message}).`,
    );
  } finally {
    clearTimeout(timer);
  }
  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!res.ok || !json?.secure_url) {
    throw new Error(json?.error?.message ?? `El servidor de fotos respondió ${res.status}.`);
  }
  return {
    url: json.secure_url,
    publicId: json.public_id,
    deleteToken: json.delete_token ?? null,
    width: json.width,
    height: json.height,
  };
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
