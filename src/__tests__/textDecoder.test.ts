import { installLatin1Decoder, isLatin1Label, Latin1Decoder } from '../polyfills/textDecoder';

describe('TextDecoder latin1 para Hermes', () => {
  it('decodifica bytes de 0 a 255', () => {
    const bytes = new Uint8Array([0x48, 0x6f, 0x6c, 0x61, 0x20, 0xf1, 0xe9, 0xff]);
    expect(new Latin1Decoder().decode(bytes)).toBe('Hola ñéÿ');
    expect(new Latin1Decoder().decode(bytes.buffer)).toBe('Hola ñéÿ');
    expect(new Latin1Decoder().decode(bytes.subarray(5, 7))).toBe('ñé');
    expect(new Latin1Decoder().decode()).toBe('');
  });

  it('textos largos sin exceder argumentos', () => {
    const big = new Uint8Array(50000).fill(0x61);
    expect(new Latin1Decoder().decode(big)).toHaveLength(50000);
  });

  it('reconoce las etiquetas de latin1', () => {
    expect(isLatin1Label('latin1')).toBe(true);
    expect(isLatin1Label(' ISO-8859-1 ')).toBe(true);
    expect(isLatin1Label('utf-8')).toBe(false);
  });

  it('en un entorno como Hermes añade latin1 y conserva utf-8', () => {
    // Simula Hermes: TextDecoder que solo acepta utf-8
    class HermesDecoder {
      constructor(label = 'utf-8') {
        if (!/^utf-?8$/i.test(label)) throw new RangeError('Unknown encoding: ' + label);
      }
      decode() {
        return 'utf8';
      }
    }
    const target: { TextDecoder?: unknown } = { TextDecoder: HermesDecoder };
    installLatin1Decoder(target as never);
    const D = target.TextDecoder as new (l?: string) => { decode(b?: Uint8Array): string };
    expect(new D('latin1').decode(new Uint8Array([0xe1]))).toBe('á');
    expect(new D('utf-8').decode()).toBe('utf8');
    expect(new D().decode()).toBe('utf8');
    expect(() => new D('utf-16')).toThrow('Unknown encoding');
  });
});
