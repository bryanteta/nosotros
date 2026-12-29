import { clockLabel, correct, createClock, indexSongs, jumped, parseRoom, positionAt, searchSongs, shuffled } from '../services/musicLogic';

const song = (id: string, title: string, artist = '') => ({ id, title, artist, album: '', seconds: 100 });

test('el reloj usa la medida más rápida e ignora las lentas', () => {
  const c = createClock();
  c.hint(5_000, 1_000);
  expect(c.offset()).toBe(4_000);
  c.sample(1_000, 6_020, 1_040); // 40 ms: diferencia exacta 5000
  c.sample(1_100, 6_900, 1_900); // 800 ms: poco fiable
  expect(c.offset()).toBe(5_000);
  c.sample(2_000, 7_000, 1_000); // imposible
  expect(c.offset()).toBe(5_000);
  c.sample(80_000, 90_005, 80_010); // las viejas caducan: los relojes se van desviando
  expect(c.offset()).toBe(10_000);
});

test('posición según la hora de la emisora', () => {
  const room = parseRoom({ current: { ...song('a', 'A'), q: 1, by: 'x' }, playing: true, pos: 10, at: 1_000, queue: [], loading: false })!;
  expect(positionAt(room, 500)).toBe(10);
  expect(positionAt(room, 3_500)).toBe(12.5);
  expect(positionAt(room, 1e9)).toBe(100);
  expect(positionAt({ ...room, playing: false }, 9_000)).toBe(10);
});

test('datos raros de la sala no rompen nada', () => {
  expect(parseRoom(null)).toBeNull();
  expect(parseRoom('x')).toBeNull();
  expect(parseRoom({ playing: true, queue: [null, {}, { q: 1 }, { q: 2, id: 'b', by: 3 }], pos: 'x' })).toEqual({
    current: null, playing: false, pos: 0, at: 0, loading: false, queue: [{ q: 2, id: 'b', by: '' }],
  });
});

test('corrige poco a poco, salta solo si va muy lejos y no oscila', () => {
  expect(correct(0.015, 1)).toEqual({ kind: 'none' });
  expect(correct(0.5, 1)).toEqual({ kind: 'seek' });
  expect(correct(-0.2, 1)).toEqual({ kind: 'rate', rate: 1.07 });
  expect(correct(0.2, 1)).toEqual({ kind: 'rate', rate: 0.93 });
  expect(correct(0.005, 0.99)).toEqual({ kind: 'rate', rate: 1 });
  for (const from of [0.39, -0.39, 0.1, -0.05]) {
    let drift = from;
    let rate = 1;
    let ticks = 0;
    for (; ticks < 80; ticks += 1) {
      const c = correct(drift, rate);
      expect(c.kind).not.toBe('seek');
      if (c.kind === 'rate') rate = c.rate;
      if (rate === 1 && ticks) break;
      drift += (rate - 1) * 0.25;
    }
    expect(Math.abs(drift)).toBeLessThan(0.03);
    expect(ticks * 0.25).toBeLessThan(9);
  }
});

test('distingue mover la barra de un atasco de red', () => {
  expect(jumped(0.25, 0.25)).toBe(false);
  expect(jumped(8, 0.25)).toBe(false);
  expect(jumped(60, 60.1)).toBe(false);
  expect(jumped(0.25, 30)).toBe(true);
  expect(jumped(0.25, -5)).toBe(true);
});

test('busca sin acentos, en cualquier orden, por canción o artista', () => {
  const list = indexSongs([song('1', 'Canción de Año Nuevo', 'Luna'), song('2', 'Otra', 'Ñandú')]);
  expect(searchSongs(list, 'luna cancion').map((s) => s.id)).toEqual(['1']);
  expect(searchSongs(list, 'NANDU').map((s) => s.id)).toEqual(['2']);
  expect(searchSongs(list, '  ')).toHaveLength(2);
  expect(searchSongs(list, 'nada')).toHaveLength(0);
});

test('mezclar conserva todas y los tiempos se leen bien', () => {
  expect(shuffled([1, 2, 3, 4], () => 0).sort()).toEqual([1, 2, 3, 4]);
  expect(clockLabel(65.9)).toBe('1:05');
  expect(clockLabel(3_725)).toBe('1:02:05');
  expect(clockLabel(-3)).toBe('0:00');
});
