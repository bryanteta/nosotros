// Qué suena, desde cuándo y qué sigue. Sin red ni archivos: se puede probar con un reloj inventado.
'use strict';

const QUEUE_MAX = 500;
const HISTORY_MAX = 50;
/** Margen para que la orden llegue a los dos antes de la hora de empezar */
const LEAD = { play: 500, seek: 500, song: 900 };
/** Sin nadie escuchando este tiempo, se pausa donde iba */
const EMPTY_MS = 60_000;

function createRoom({ prepare, has, now = Date.now, later = setTimeout, cancel = clearTimeout, onChange, saved }) {
  let current = null; // { q, id, by, seconds }
  let queue = [];
  let history = [];
  let playing = false;
  let pos = 0;
  let at = 0;
  let seq = 0;
  let loading = false;
  let turn = 0;
  let endTimer;
  let emptyTimer;
  let nobody = true;

  if (saved && Array.isArray(saved.queue)) {
    seq = Number(saved.seq) || 0;
    queue = saved.queue.slice(0, QUEUE_MAX);
    history = Array.isArray(saved.history) ? saved.history : [];
    current = saved.current ?? null;
    pos = Number(saved.pos) || 0;
  }

  const limit = (p) => Math.max(0, Math.min(p, Math.max(0, (current?.seconds ?? 0) - 0.5)));
  const position = () => pos + (playing ? Math.max(0, now() - at) / 1000 : 0);
  const snapshot = () => ({ current, playing, pos, at, queue, loading });
  const persist = () => ({ current, queue, history, seq, pos: Math.min(position(), current?.seconds ?? 0) });

  function schedule() {
    cancel(endTimer);
    if (!playing || !current) return;
    endTimer = later(() => void next(), at - now() + (current.seconds - pos) * 1000);
  }
  function changed() {
    schedule();
    onChange();
  }
  const set = (run, p, lead = 0) => {
    pos = p;
    playing = run;
    at = now() + lead;
  };
  const entry = (id, by) => ({ q: (seq += 1), id, by });

  function remember() {
    if (!current) return;
    history.push(current);
    history = history.slice(-HISTORY_MAX);
  }

  async function start(item, keepHistory = true) {
    turn += 1;
    const mine = turn;
    if (keepHistory) remember();
    current = { seconds: 0, ...item };
    set(false, 0);
    loading = true;
    // En silencio mientras se prepara: suele tardar menos de un segundo
    changed();
    const made = await prepare(item.id).catch(() => null);
    if (mine !== turn) return;
    loading = false;
    if (!made) {
      current = null;
      return next();
    }
    current = { ...current, seconds: made.seconds };
    set(!nobody, 0, LEAD.song);
    changed();
    warm();
  }
  /** Deja lista la que sigue */
  const warm = () => void (queue[0] && prepare(queue[0].id).catch(() => null));

  async function next() {
    while (queue.length) {
      const item = queue.shift();
      if (has(item.id)) return start(item);
    }
    turn += 1;
    remember();
    current = null;
    loading = false;
    set(false, 0);
    changed();
  }

  const commands = {
    play() {
      if (!current) return void next();
      if (playing || loading) return;
      set(true, limit(pos), LEAD.play);
      changed();
    },
    pause() {
      if (!playing) return;
      set(false, limit(position()));
      changed();
    },
    seek({ pos: p }) {
      if (!current || loading || !Number.isFinite(p)) return;
      set(playing, limit(p), playing ? LEAD.seek : 0);
      changed();
    },
    next: () => void next(),
    prev() {
      if (current && (position() > 5 || !history.length)) return commands.seek({ pos: 0 });
      const last = history.pop();
      if (!last) return;
      if (current) queue.unshift(entry(current.id, current.by));
      void start(entry(last.id, last.by), false);
    },
    /** Suena ya; la cola se conserva */
    now({ id }, by) {
      if (has(id)) void start(entry(id, by));
    },
    add({ ids }, by) {
      if (!Array.isArray(ids)) return;
      const good = ids.filter((id) => typeof id === 'string' && has(id)).slice(0, QUEUE_MAX - queue.length);
      if (!good.length) return;
      queue.push(...good.map((id) => entry(id, by)));
      if (!current) return void next();
      changed();
      warm();
    },
    /** Saltar a una canción de la cola */
    jump({ q }) {
      const i = queue.findIndex((x) => x.q === q);
      if (i < 0) return;
      const [item] = queue.splice(i, 1);
      void start(item);
    },
    remove({ q }) {
      const left = queue.filter((x) => x.q !== q);
      if (left.length === queue.length) return;
      queue = left;
      changed();
      warm();
    },
    /** Poner la siguiente */
    top({ q }) {
      const item = queue.find((x) => x.q === q);
      if (!item || queue[0] === item) return;
      queue = [item, ...queue.filter((x) => x !== item)];
      changed();
      warm();
    },
    clear() {
      if (!queue.length) return;
      queue = [];
      changed();
    },
  };

  return {
    snapshot,
    persist,
    position,
    /** Devuelve false si la orden no existe */
    command(name, data, by) {
      if (!Object.prototype.hasOwnProperty.call(commands, name)) return false;
      commands[name](data ?? {}, by);
      return true;
    },
    audience(n) {
      nobody = n === 0;
      cancel(emptyTimer);
      if (nobody) emptyTimer = later(() => commands.pause(), EMPTY_MS);
    },
    stop() {
      for (const t of [endTimer, emptyTimer]) cancel(t);
    },
  };
}

module.exports = { createRoom, LEAD, EMPTY_MS, QUEUE_MAX };
