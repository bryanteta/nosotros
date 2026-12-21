import { CHUNK, sendChunks } from '../services/chatChunks';
const delay = async () => {};
it('consulta el offset tras perder la confirmación y no duplica bloques', async () => {
  const write = jest
    .fn()
    .mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(CHUNK + 5);
  await sendChunks(CHUNK + 5, write, async () => CHUNK, new AbortController().signal, jest.fn(), delay);
  expect(write.mock.calls).toEqual([
    [0, CHUNK],
    [CHUNK, 5],
  ]);
});
it('cancela antes de iniciar la transferencia', async () => {
  const c = new AbortController();
  c.abort();
  const write = jest.fn();
  await expect(sendChunks(1, write, async () => 0, c.signal, jest.fn(), delay)).rejects.toThrow('Cancelado');
  expect(write).not.toHaveBeenCalled();
});
it('limita los reintentos si el servidor no confirma la posición', async () => {
  const head = jest.fn().mockResolvedValue(-1);
  await expect(sendChunks(5, async () => 0, head, new AbortController().signal, jest.fn(), delay)).rejects.toThrow(
    'interrumpió',
  );
  expect(head).toHaveBeenCalledTimes(4);
});
