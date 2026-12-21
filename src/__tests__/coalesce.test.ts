import { coalesce } from '../services/coalesce';

it('repite una vez lo pedido durante una ejecución y espera al final', async () => {
  const release: (() => void)[] = [];
  const task = jest.fn(() => new Promise<void>((r) => release.push(r)));
  const sync = coalesce(task);
  const first = sync();
  const second = sync();
  void sync();
  expect(task).toHaveBeenCalledTimes(1);
  let done = false;
  void second.then(() => (done = true));
  release[0]();
  await new Promise((r) => setTimeout(r, 0));
  expect(task).toHaveBeenCalledTimes(2);
  expect(done).toBe(false);
  release[1]();
  await first;
  expect(task).toHaveBeenCalledTimes(2);
  const later = sync();
  expect(task).toHaveBeenCalledTimes(3);
  release[2]();
  await later;
});
