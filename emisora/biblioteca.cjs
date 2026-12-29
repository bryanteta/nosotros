// Canciones de la carpeta de música: títulos, portadas y la copia lista para reproducir.
'use strict';
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wav', '.wma', '.aiff']);
const COVERS = ['cover.jpg', 'folder.jpg', 'front.jpg', 'cover.png', 'folder.png'];
/** Se copian tal cual a mp4 (sin perder calidad); el resto se convierte a AAC */
const COPY = new Set(['mp3', 'aac']);
const READY_LIMIT = 10 * 1024 ** 3;

const run = (cmd, args, timeout = 120_000) =>
  new Promise((ok, no) =>
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (e, out) => (e ? no(e) : ok(out))),
  );

/** Pocos ffmpeg a la vez: la emisora es una computadora modesta */
function limiter(max) {
  let busy = 0;
  const line = [];
  const next = () => {
    if (busy >= max || !line.length) return;
    busy += 1;
    const { job, ok, no } = line.shift();
    job().then(ok, no).finally(() => {
      busy -= 1;
      next();
    });
  };
  return (job, first = false) =>
    new Promise((ok, no) => {
      line[first ? 'unshift' : 'push']({ job, ok, no });
      next();
    });
}

/** "Artista - Título.mp3", para archivos sin etiquetas */
function fromName(file) {
  const base = path.basename(file, path.extname(file)).replace(/_/g, ' ').replace(/^\d{1,3}[ .-]+(?=\S)/, '').trim();
  const at = base.indexOf(' - ');
  return at > 0 ? { artist: base.slice(0, at).trim(), title: base.slice(at + 3).trim() } : { artist: '', title: base };
}

const clean = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : '');

function createLibrary({ music, state, onChange = () => undefined }) {
  const index = path.join(state, 'biblioteca.json');
  const covers = path.join(state, 'portadas');
  const ready = path.join(state, 'listas');
  const probing = limiter(2);
  const converting = limiter(1);
  const making = new Map();
  /** ruta relativa -> { size, mtime, song } */
  let known = new Map();
  let songs = new Map();
  let rev = '';
  let scanning = null;
  let again = false;

  for (const dir of [covers, ready]) fs.mkdirSync(dir, { recursive: true });
  try {
    known = new Map(JSON.parse(fs.readFileSync(index, 'utf8')));
  } catch {
    // primera vez, o índice dañado: se reconstruye
  }

  async function* walk(dir) {
    const list = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of list) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      // Los enlaces simbólicos se ignoran: nada de fuera de la carpeta puede salir por aquí
      if (e.isDirectory()) yield* walk(full);
      else if (e.isFile() && AUDIO.has(path.extname(e.name).toLowerCase())) yield full;
    }
  }

  /** El id cambia si cambia el archivo: así ningún teléfono usa una copia vieja */
  const idOf = (rel, size, mtime) => createHash('sha256').update(`${rel}|${size}|${mtime}`).digest('hex').slice(0, 16);

  async function probe(rel, id) {
    const out = JSON.parse(
      await run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path.join(music, rel)], 30_000),
    );
    const audio = (out.streams ?? []).find((s) => s.codec_type === 'audio');
    const duration = Number(out.format?.duration ?? audio?.duration);
    if (!audio || !(duration > 0)) return null;
    const tags = {};
    for (const [k, v] of Object.entries({ ...audio.tags, ...out.format?.tags })) tags[k.toLowerCase()] = v;
    const guess = fromName(rel);
    return {
      id,
      title: clean(tags.title) || clean(guess.title) || 'Sin título',
      artist: clean(tags.artist) || clean(tags.album_artist) || clean(guess.artist),
      album: clean(tags.album),
      seconds: Math.round(duration * 10) / 10,
      codec: audio.codec_name,
      picture: (out.streams ?? []).some((s) => s.codec_type === 'video'),
    };
  }

  function publish() {
    const next = new Map();
    for (const [rel, k] of known) if (k.song) next.set(k.song.id, { ...k.song, rel });
    songs = next;
    const now = createHash('sha256')
      .update([...next.values()].map((s) => s.id).sort().join())
      .digest('hex')
      .slice(0, 12);
    if (now === rev) return;
    rev = now;
    onChange();
  }

  async function scan() {
    if (scanning) {
      again = true;
      return scanning;
    }
    scanning = (async () => {
      const found = new Set();
      const jobs = [];
      for await (const full of walk(music)) {
        const rel = path.relative(music, full).split(path.sep).join('/');
        const info = await fsp.stat(full).catch(() => null);
        if (!info) continue;
        found.add(rel);
        const old = known.get(rel);
        const mtime = Math.round(info.mtimeMs);
        if (old && old.size === info.size && old.mtime === mtime) continue;
        jobs.push(
          probing(async () => {
            const song = await probe(rel, idOf(rel, info.size, mtime)).catch(() => null);
            known.set(rel, { size: info.size, mtime, song });
          }),
        );
        // Con muchas canciones nuevas, la lista va apareciendo
        if (jobs.length % 100 === 0) {
          await Promise.all(jobs.splice(0));
          publish();
        }
      }
      await Promise.all(jobs);
      for (const rel of known.keys()) if (!found.has(rel)) known.delete(rel);
      await fsp.writeFile(index + '.tmp', JSON.stringify([...known]));
      await fsp.rename(index + '.tmp', index);
      publish();
    })().finally(() => {
      scanning = null;
      if (again) {
        again = false;
        void scan().catch(() => undefined);
      }
    });
    return scanning;
  }

  /** Una sola conversión por archivo aunque la pidan los dos a la vez */
  function once(key, job) {
    let p = making.get(key);
    if (!p) making.set(key, (p = job().finally(() => making.delete(key))));
    return p;
  }

  async function trimReady(keep) {
    const files = await Promise.all(
      (await fsp.readdir(ready)).map(async (f) => ({ f, info: await fsp.stat(path.join(ready, f)).catch(() => null) })),
    );
    let total = files.reduce((n, x) => n + (x.info?.size ?? 0), 0);
    for (const x of files.filter((y) => y.info).sort((a, b) => a.info.atimeMs - b.info.atimeMs)) {
      if (total <= READY_LIMIT) break;
      if (x.f === keep) continue;
      total -= x.info.size;
      await fsp.rm(path.join(ready, x.f), { force: true });
    }
  }

  /**
   * Copia en mp4 con índice exacto. En un mp3 de calidad variable, saltar a un punto es aproximado:
   * los dos teléfonos dirían "1:20" sonando distinto.
   */
  async function prepare(id) {
    const song = songs.get(id);
    if (!song) return null;
    const name = id + '.m4a';
    const file = path.join(ready, name);
    return once(name, async () => {
      if (!fs.existsSync(file)) {
        const make = (codec) =>
          run('ffmpeg', [
            '-v', 'error', '-y', '-i', path.join(music, song.rel), '-map', '0:a:0', '-map_metadata', '-1', ...codec,
            '-movflags', '+faststart', '-f', 'mp4', file + '.tmp',
          ], 300_000);
        await converting(async () => {
          const aac = ['-c:a', 'aac', '-b:a', '256k', '-ac', '2'];
          if (COPY.has(song.codec)) await make(['-c:a', 'copy']).catch(() => make(aac));
          else await make(aac);
          await fsp.rename(file + '.tmp', file);
        }, true).finally(() => fsp.rm(file + '.tmp', { force: true }));
        await trimReady(name);
      } else {
        const now = new Date();
        await fsp.utimes(file, now, (await fsp.stat(file)).mtime).catch(() => undefined);
      }
      const seconds = Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], 30_000)).trim());
      return { file, seconds: seconds > 0 ? seconds : song.seconds };
    });
  }

  async function cover(id) {
    const song = songs.get(id);
    if (!song) return null;
    const name = id + '.jpg';
    const file = path.join(covers, name);
    return once(name, async () => {
      if (!fs.existsSync(file)) {
        const dir = path.dirname(path.join(music, song.rel));
        const loose = (await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])).find(
          (e) => e.isFile() && COVERS.includes(e.name.toLowerCase()),
        );
        const from = song.picture ? path.join(music, song.rel) : loose ? path.join(dir, loose.name) : null;
        const scale = "scale='min(512,iw)':-2";
        if (from)
          await probing(() => run('ffmpeg', ['-v', 'error', '-y', '-i', from, '-map', '0:v:0', '-frames:v', '1', '-vf', scale, '-q:v', '4', '-f', 'mjpeg', file + '.tmp'], 30_000), true)
            .then(() => fsp.rename(file + '.tmp', file))
            .catch(() => fsp.writeFile(file, ''));
        // Vacío = ya se miró y no tiene
        else await fsp.writeFile(file, '');
      }
      return (await fsp.stat(file)).size ? file : null;
    });
  }

  /** Lo que ven los teléfonos: nunca la ruta en el disco */
  const shown = (s) => s && { id: s.id, title: s.title, artist: s.artist, album: s.album, seconds: s.seconds };

  return {
    scan,
    prepare,
    cover,
    get rev() {
      return rev;
    },
    has: (id) => songs.has(id),
    get: (id) => shown(songs.get(id)),
    list: () => [...songs.values()].map(shown),
  };
}

module.exports = { createLibrary, fromName };
