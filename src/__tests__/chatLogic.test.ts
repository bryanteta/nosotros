import {
  buildRows,
  canEdit,
  displayStatus,
  firstUnread,
  mergeMessages,
  newClientId,
  outboxToMessage,
  splitLinks,
  validateBody,
} from '../services/chatLogic';
import type { ChatMessage, ChatOutboxItem } from '../types/chat';

const ME = 'me';
const YOU = 'you';
let n = 0;
const msg = (p: Partial<ChatMessage> = {}): ChatMessage => {
  n += 1;
  return {
    id: `m${n}`,
    clientId: `c${n}`,
    coupleId: 'k',
    senderId: ME,
    type: 'text',
    body: `hola ${n}`,
    replyToId: null,
    createdAt: 1_000_000 + n * 1000,
    editedAt: null,
    deletedAt: null,
    status: 'sent',
    ...p,
  };
};

describe('mensajes', () => {
  it('valida vacíos y el límite de 2000', () => {
    expect(validateBody('   ').error).toBeTruthy();
    expect(validateBody('a'.repeat(2001)).error).toBeTruthy();
    expect(validateBody('  hola 👋\nqué tal  ')).toEqual({ body: 'hola 👋\nqué tal', error: null });
    expect(validateBody('😍'.repeat(500)).error).toBeNull();
  });

  it('ids de cliente únicos', () => {
    const ids = new Set(Array.from({ length: 5000 }, newClientId));
    expect(ids.size).toBe(5000);
  });

  it('no duplica: el mensaje local se reemplaza al confirmarse', () => {
    const o: ChatOutboxItem = { clientId: 'abc', coupleId: 'k', senderId: ME, body: 'hola', replyToId: null, createdAt: 5, attempts: 0 };
    const local = outboxToMessage(o, true);
    const server = msg({ id: 'srv1', clientId: 'abc', body: 'hola' });
    const merged = mergeMessages([local], [server]);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('srv1');
    // El mismo mensaje recibido dos veces (reintento + tiempo real)
    expect(mergeMessages(merged, [server, { ...server }])).toHaveLength(1);
  });

  it('gana la versión editada o eliminada', () => {
    const a = msg();
    const edited = { ...a, body: 'nuevo', editedAt: a.createdAt + 10 };
    expect(mergeMessages([edited], [a])[0].body).toBe('nuevo');
    const deleted = { ...a, body: null, deletedAt: a.createdAt + 20 };
    expect(mergeMessages([edited], [deleted])[0].deletedAt).not.toBeNull();
  });

  it('ordena de más nuevo a más viejo, también con 600 mensajes', () => {
    const many = Array.from({ length: 600 }, () => msg());
    const shuffled = [...many].sort(() => Math.random() - 0.5);
    const merged = mergeMessages([], shuffled);
    expect(merged).toHaveLength(600);
    for (let i = 1; i < merged.length; i += 1) expect(merged[i - 1].createdAt).toBeGreaterThanOrEqual(merged[i].createdAt);
  });
});

describe('estados', () => {
  it('entregado y leído solo con confirmación de la pareja', () => {
    const m = msg({ createdAt: 100 });
    expect(displayStatus(m, null)).toBe('sent');
    expect(displayStatus(m, { userId: YOU, lastDeliveredAt: 50, lastReadAt: 0 })).toBe('sent');
    expect(displayStatus(m, { userId: YOU, lastDeliveredAt: 100, lastReadAt: 0 })).toBe('delivered');
    expect(displayStatus(m, { userId: YOU, lastDeliveredAt: 100, lastReadAt: 120 })).toBe('read');
    expect(displayStatus({ ...m, status: 'pending' }, { userId: YOU, lastDeliveredAt: 999, lastReadAt: 999 })).toBe('pending');
    expect(displayStatus({ ...m, status: 'failed' }, null)).toBe('failed');
  });

  it('editar solo lo propio y dentro de 15 minutos', () => {
    const m = msg({ createdAt: 0 });
    expect(canEdit(m, ME, 14 * 60_000)).toBe(true);
    expect(canEdit(m, ME, 16 * 60_000)).toBe(false);
    expect(canEdit(m, YOU, 1000)).toBe(false);
    expect(canEdit({ ...m, deletedAt: 1 }, ME, 1000)).toBe(false);
  });

  it('primer mensaje sin leer y cuántos son', () => {
    const list = mergeMessages([], [msg({ senderId: YOU, createdAt: 10 }), msg({ senderId: YOU, createdAt: 20 }), msg({ senderId: ME, createdAt: 30 }), msg({ senderId: YOU, createdAt: 40 })]);
    const r = firstUnread(list, ME, 15);
    expect(r.count).toBe(2);
    expect(list.find((x) => x.id === r.id)?.createdAt).toBe(20);
  });
});

describe('filas', () => {
  it('agrupa seguidos y separa días', () => {
    const base = new Date(2025, 5, 10, 10).getTime();
    const list = mergeMessages([], [
      msg({ senderId: YOU, createdAt: base - 86_400_000 }),
      msg({ senderId: ME, createdAt: base }),
      msg({ senderId: ME, createdAt: base + 60_000 }),
      msg({ senderId: YOU, createdAt: base + 120_000 }),
    ]);
    const rows = buildRows(list, { now: base });
    expect(rows.filter((r) => r.kind === 'day').map((r) => (r as { label: string }).label)).toEqual(['Hoy', 'Ayer']);
    const mine = rows.filter((r) => r.kind === 'message' && r.message.senderId === ME) as Extract<(typeof rows)[number], { kind: 'message' }>[];
    // newest first: el de base+60s es el final del grupo, el de base el inicio
    expect(mine[0].groupEnd).toBe(true);
    expect(mine[0].groupStart).toBe(false);
    expect(mine[1].groupStart).toBe(true);
  });
});

describe('enlaces', () => {
  it('detecta enlaces sin la puntuación final', () => {
    const parts = splitLinks('mira https://ejemplo.com/a?b=1. y www.test.mx!');
    expect(parts.filter((p) => p.url).map((p) => p.url)).toEqual(['https://ejemplo.com/a?b=1', 'https://www.test.mx']);
    expect(parts.map((p) => p.text).join('')).toBe('mira https://ejemplo.com/a?b=1. y www.test.mx!');
  });
});

describe('Adjuntos en la cola', () => {
  for (const type of ['image', 'video', 'voice'] as const) {
    test(type + ' conserva su ruta privada al reintentar y no se duplica al confirmar', () => {
      const item: ChatOutboxItem = {
        clientId: newClientId(), coupleId: 'k', senderId: ME, createdAt: 123,
        body: 'Un detalle', attempts: 1, replyToId: null,
        media: { type, path: 'k/me/file', duration: 12 },
      };
      const local = outboxToMessage(item, true);
      expect(local.type).toBe(type);
      expect(local.media).toEqual(item.media);
      const saved = msg({ ...local, id: 'real', status: 'sent' });
      expect(mergeMessages([local], [saved])).toEqual([saved]);
      expect(canEdit(saved, ME, 130)).toBe(false);
    });
  }
});
