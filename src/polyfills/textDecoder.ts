/**
 * Hermes trae TextDecoder solo para UTF-8. fast-png (stickers) crea al cargarse un
 * `new TextDecoder('latin1')`, que en el teléfono lanza «Unknown encoding: latin1»
 * y la app no llega a arrancar. Este archivo se importa antes que todo lo demás y
 * añade latin1 (ISO-8859-1) sin tocar el resto de codificaciones.
 */

const LATIN1 = new Set(['latin1', 'l1', 'iso-8859-1', 'iso8859-1', 'iso_8859-1', 'ascii', 'us-ascii', 'windows-1252']);

export class Latin1Decoder {
  readonly encoding = 'latin1';
  readonly fatal = false;
  readonly ignoreBOM = false;

  decode(input?: ArrayBuffer | ArrayBufferView | null): string {
    if (!input) return '';
    const bytes =
      input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    let out = '';
    // Por bloques para no exceder el límite de argumentos de fromCharCode
    for (let i = 0; i < bytes.length; i += 8192) {
      out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 8192)));
    }
    return out;
  }
}

export function isLatin1Label(label: unknown): boolean {
  return LATIN1.has(String(label ?? '').trim().toLowerCase());
}

type DecoderCtor = new (label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean }) => {
  decode(input?: ArrayBuffer | ArrayBufferView | null, options?: { stream?: boolean }): string;
};

export function installLatin1Decoder(target: { TextDecoder?: DecoderCtor } = globalThis as never): void {
  const Native = target.TextDecoder;
  if (Native) {
    try {
      new Native('latin1');
      return; // ya lo soporta (Node, navegadores)
    } catch {
      // Hermes: se añade abajo
    }
  }
  function PatchedTextDecoder(this: unknown, label: string = 'utf-8', options?: { fatal?: boolean; ignoreBOM?: boolean }) {
    if (isLatin1Label(label)) return new Latin1Decoder();
    if (!Native) throw new RangeError('Unknown encoding: ' + label);
    return new Native(label, options);
  }
  if (Native) PatchedTextDecoder.prototype = Native.prototype;
  target.TextDecoder = PatchedTextDecoder as unknown as DecoderCtor;
}

installLatin1Decoder();
