import { clearChatStorage } from './chatStorage';
import { closeCache } from './fileCache';
import { forgetPlace } from './chatPosition';
import { clearCamera } from './camera';
import { clearCopy } from './mediaCopy';
import { links } from './mediaFiles';
import { clearMusic } from './music';
import { clearProfiles } from './profileCache';
import { clearUploads } from './uploads';

/** Cerrar sesión, desvincularse o borrar la cuenta: mensajes, archivos y enlaces fuera del teléfono */
export async function clearLocalChat(): Promise<void> {
  links.clear();
  clearCopy();
  clearCamera();
  forgetPlace();
  await clearUploads().catch(() => undefined);
  await Promise.all([clearChatStorage(), clearProfiles(), closeCache().catch(() => undefined), clearMusic().catch(() => undefined)]);
}
