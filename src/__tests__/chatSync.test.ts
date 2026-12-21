import { fetchChangedSince, markChat } from '../services/chat';
import { supabase } from '../services/supabase';
jest.mock('../services/supabase', () => ({ supabase: { from: jest.fn(), rpc: jest.fn() } }));
test('recupera más de 500 cambios incluso cuando comparten fecha', async () => {
  const stamp = '2026-01-01T00:00:00.121234+00:00';
  const rows = Array.from({ length: 603 }, (_, i) => ({ id: String(i).padStart(4, '0'), updated_at: stamp }));
  const cursors: string[] = [];
  let start = 0;
  (supabase.from as jest.Mock).mockImplementation(() => {
    const q = {
      select: () => q,
      eq: () => q,
      gte: () => q,
      lte: () => q,
      order: () => q,
      limit: () => q,
      or: (expr: string) => {
        cursors.push(expr);
        return q;
      },
      then: (resolve: (data: unknown) => void) => {
        const data = rows.slice(start, start + 300);
        start += 300;
        resolve({ data });
      },
    };
    return q;
  });
  const result = await fetchChangedSince('pair', 1, 999);
  expect(result.map((m) => m.id)).toEqual(rows.map((r) => r.id));
  expect(cursors).toEqual(
    ['0299', '0599'].map((id) => 'updated_at.gt.' + stamp + ',and(updated_at.eq.' + stamp + ',id.gt.' + id + ')'),
  );
});
test('al leer se incluyen los microsegundos de PostgreSQL', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValue({});
  await markChat(null, 1234);
  expect(supabase.rpc).toHaveBeenCalledWith(
    'chat_mark',
    expect.objectContaining({ read_until: '1970-01-01T00:00:01.234999Z' }),
  );
});
