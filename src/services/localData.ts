import { clearChatStorage } from './chatStorage';
import { closeCache } from './fileCache';
import { forgetPlace } from './chatPosition';
import { links } from './mediaFiles';
import { clearProfiles } from './profileCache';
import { clearUploads } from './uploads';

/** Cerrar sesión, desvincularse o borrar la cuenta: mensajes, archivos y enlaces fuera del teléfono */
export async function clearLocalChat(): Promise<void> {
  links.clear();
  forgetPlace();
  await clearUploads().catch(() => undefined);
  await Promise.all([clearChatStorage(), clearProfiles(), closeCache().catch(() => undefined)]);
}
