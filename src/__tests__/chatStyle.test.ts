import { drag, frame, readWallpaper, wallpaper } from '../services/chatStyle';
import { sharedCard, validSpark } from '../services/chispa';

const uri = 'data:image/jpeg;base64,YQ==';
const w = wallpaper(uri);
test('conserva el fondo anterior y las preferencias nuevas, incluso opacidad cero', () => {
  expect(readWallpaper(uri)).toEqual(w);
  const adjusted = { ...w, x: 0, y: 1, zoom: 2, opacity: 0 };
  expect(readWallpaper(JSON.stringify(adjusted))).toEqual(adjusted);
  expect(readWallpaper('incompleto')).toBeUndefined();
});
test.each([0.4, 0.75, 1, 2])('el encuadre cubre las esquinas con relación %f', (ratio) => {
  for (const zoom of [1, 1.8, 3]) {
    for (const delta of [-4000, 0, 4000]) {
      const moved = drag({ ...w, zoom }, { width: 320, height: 530 }, ratio, delta, delta);
      const f = frame(moved, 320, 530, ratio);
      expect(f.left).toBeLessThanOrEqual(0.001);
      expect(f.top).toBeLessThanOrEqual(0.001);
      expect(f.left + f.width).toBeGreaterThanOrEqual(319.999);
      expect(f.top + f.height).toBeGreaterThanOrEqual(529.999);
    }
  }
});
test('mover una foto ampliada desplaza el fondo sin invertir el gesto', () => {
  const moved = drag({ ...w, zoom: 2 }, { width: 300, height: 400 }, 0.75, 30, -40);
  expect(moved.x).toBeCloseTo(0.4);
  expect(moved.y).toBeCloseTo(0.6);
});
test('los dos teléfonos ven la misma tarjeta y se respeta el nivel menor', () => {
  const a = { level: 2, seed: 15, step: 2 },
    b = { level: 0, seed: 1, step: 1 };
  expect(sharedCard(a, b)).toEqual(sharedCard(b, a));
  expect(sharedCard(a, b).level).toBe(0);
  expect(sharedCard(a, b).text).not.toEqual(sharedCard(a, { ...b, step: 2 }).text);
  expect(validSpark(b)).toBe(true);
  expect(validSpark(null)).toBe(false);
  expect(validSpark({ ...a, level: 4 })).toBe(false);
  expect(validSpark({ ...a, step: -1 })).toBe(false);
});
test('cada nivel ofrece ocho tarjetas distintas', () => {
  const all = new Set<string>();
  for (let level = 0; level < 3; level++) {
    const a = { level, seed: 4, step: 0 };
    for (let step = 0; step < 8; step++) all.add(sharedCard(a, { ...a, step }).text);
  }
  expect(all.size).toBe(24);
});
