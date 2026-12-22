import { clearChatStorage } from './chatStorage';
import { closeCache } from './fileCache';
import { links } from './mediaFiles';

/** Cerrar sesión, desvincularse o borrar la cuenta: mensajes, archivos y enlaces fuera del teléfono */
export async function clearLocalChat(): Promise<void> {
  links.clear();
  await Promise.all([clearChatStorage(), closeCache().catch(() => undefined)]);
}
