// Copia de las fotos, videos y audios de la pareja. Solo lee de la nube: allá no borra ni cambia nada.
// Usa el permiso de quien entró (su sesión, solo en memoria), así que ve exactamente lo que ve esa persona.
// No copia mensajes temporales ni de una sola vez, y lo que se borra en la app se borra también aquí.
'use strict';
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const TYPES = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime', m4a: 'audio/mp4',
};
const NAME = /^(?:[0-9a-f-]{36}\/[0-9a-f-]{36}\/(?:stickers\/)?|fotos\/)[a-z0-9-]+\.(jpg|png|webp|mp4|mov|m4a)$/;
const PAGE = 500;
const PARALLEL = 2;
const MAX_FILE = 60 * 1024 * 1024;
const EVERY_MS = 5 * 60_000;
/** Lo borrado en la app deja de servirse enseguida; del disco se quita después de este margen */
const GRACE_MS = 24 * 3_600_000;

function createCopy({ state, url, apikey, photos = 'https://res.cloudinary.com/', reserve = 5 * 1024 ** 3, grace = GRACE_MS, say = console.log }) {
  const dir = path.join(state, 'copia');
  const indexFile = path.join(state, 'copia.json');
  fs.mkdirSync(dir, { recursive: true });
  /** nombre -> { size, sha, gone? } */
  let index = new Map();
  try {
    index = new Map(Object.entries(JSON.parse(fs.readFileSync(indexFile, 'utf8'))));
  } catch {
    // primera vez, o índice dañado: se vuelve a comprobar todo
  }
  let session = null; // { token, until }
  let running = null;
  let stopped = false;
  let status = { last: null, pending: 0, failed: 0, held: 0, full: false };

  const full = (name) => path.join(dir, ...name.split('/'));
  function save() {
    fs.writeFileSync(indexFile + '.tmp', JSON.stringify(Object.fromEntries(index)));
    fs.renameSync(indexFile + '.tmp', indexFile);
  }
  const auth = () => ({ apikey, Authorization: `Bearer ${session.token}` });

  /** Lista completa o error: con una lista a medias se borraría de más */
  async function rows(table, query) {
    const all = [];
    for (let after = ''; ; ) {
      const r = await fetch(`${url}/rest/v1/${table}?${query}${after && `&id=gt.${after}`}&order=id.asc&limit=${PAGE}`, {
        headers: auth(),
        signal: AbortSignal.timeout(20_000),
      });
      if (!r.ok) throw new Error(`${table}: ${r.status}`);
      const page = await r.json();
      if (!Array.isArray(page)) throw new Error(`${table}: respuesta inesperada`);
      if (!page.length) return all;
      all.push(...page);
      after = page[page.length - 1].id;
    }
  }

  async function wanted() {
    const [messages, stickers, shots] = [
      await rows('chat_messages', 'select=id,message_type,media_path,media_meta&media_path=not.is.null&deleted_at=is.null&expires_at=is.null&once_only=is.false'),
      await rows('chat_stickers', 'select=id,path'),
      await rows('instant_photos', 'select=id,image_url'),
    ];
    const list = new Map();
    const cloud = (name) => NAME.test(name) && list.set(name, `${url}/storage/v1/object/authenticated/chat-private/${name}`);
    for (const m of messages) {
      cloud(m.media_path);
      if (m.message_type === 'image' && m.media_meta?.mini === true) cloud(m.media_path.replace(/\.[a-z0-9]+$/, '-mini.jpg'));
    }
    for (const s of stickers) cloud(s.path);
    for (const p of shots) {
      const ext = /\.(jpe?g|png|webp)$/i.exec(p.image_url ?? '')?.[1].toLowerCase().replace('jpeg', 'jpg') ?? 'jpg';
      const name = `fotos/${p.id}.${ext}`;
      if (p.image_url?.startsWith(photos) && NAME.test(name)) list.set(name, p.image_url);
    }
    return list;
  }

  const good = (name) => {
    const hit = index.get(name);
    return !!hit && fs.statSync(full(name), { throwIfNoEntry: false })?.size === hit.size;
  };

  async function download(name, from) {
    const file = full(name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const part = file + '.part';
    try {
      const r = await fetch(from, {
        headers: name.startsWith('fotos/') ? {} : auth(),
        redirect: 'error',
        signal: AbortSignal.timeout(180_000),
      });
      if (r.status !== 200 || !r.body) throw new Error(String(r.status));
      const hash = createHash('sha256');
      let size = 0;
      const meter = new Transform({
        transform(chunk, _e, done) {
          size += chunk.length;
          hash.update(chunk);
          done(size > MAX_FILE ? new Error('demasiado grande') : null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(r.body), meter, fs.createWriteStream(part, { mode: 0o600 }));
      const told = r.headers.get('content-encoding') ? null : r.headers.get('content-length');
      if (!size || (told !== null && Number(told) !== size)) throw new Error('incompleto');
      if (fs.statSync(part).size !== size) throw new Error('mal guardado');
      fs.renameSync(part, file);
      index.set(name, { size, sha: hash.digest('hex') });
    } finally {
      fs.rmSync(part, { force: true });
    }
  }

  /** Retira lo que ya no está en la app. Si de golpe falta más de la mitad, puede ser un fallo: no se borra. */
  function retire(list) {
    const t = Date.now();
    let gone = 0;
    for (const [name, hit] of index) {
      if (list.has(name)) delete hit.gone;
      else {
        hit.gone ??= t;
        gone += 1;
      }
    }
    if (gone > 20 && gone > index.size / 2) return gone;
    for (const [name, hit] of index) {
      if (hit.gone === undefined || t - hit.gone < grace) continue;
      fs.rmSync(full(name), { force: true });
      index.delete(name);
    }
    return 0;
  }

  async function pass() {
    const list = await wanted();
    const held = retire(list);
    if (held && !status.held) say(`Copia: faltan de golpe ${held} archivos en la app; por seguridad no se borran`);
    const missing = [...list].filter(([name]) => !good(name));
    status = { ...status, held, pending: missing.length, failed: 0, full: false };
    save();
    let done = 0;
    const work = async () => {
      for (let next = missing.shift(); next && !stopped; next = missing.shift()) {
        const disk = await fs.promises.statfs(dir);
        if (disk.bavail * disk.bsize < reserve) {
          status.full = true;
          return;
        }
        if (session.until <= Date.now()) return;
        try {
          await download(...next);
          done += 1;
          status.pending -= 1;
          if (done % 20 === 0) save();
        } catch (e) {
          // Se reintenta en la próxima vuelta. Sin el nombre: los registros no llevan datos de la pareja
          status.failed += 1;
          if (status.failed === 1) say('Copia: un archivo no se pudo bajar:', e.message);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    save();
    status.last = Date.now();
    if (status.full) say('Copia: queda poco espacio en el disco, se detuvo');
    if (done) say(`Copia: ${done} archivos nuevos, ${index.size} en total, ${status.pending} pendientes`);
  }

  function run() {
    if (stopped || !session || session.until <= Date.now()) return Promise.resolve();
    running ??= pass()
      .catch((e) => say('Copia: no se pudo revisar:', e.message))
      .finally(() => (running = null));
    return running;
  }
  const timer = setInterval(run, EVERY_MS);

  return {
    /** Alguien de la pareja entró: su sesión sirve hasta que venza (una hora) */
    offer(token) {
      const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      const until = Number(exp) * 1000 - 60_000;
      if (!Number.isFinite(until) || (session && session.until >= until)) return;
      session = { token, until };
      void run();
    },
    run,
    find(name) {
      const hit = NAME.test(name) ? index.get(name) : undefined;
      if (!hit || hit.gone !== undefined || !good(name)) return null;
      return { file: full(name), type: TYPES[name.slice(name.lastIndexOf('.') + 1)] };
    },
    status() {
      let files = 0;
      let bytes = 0;
      for (const hit of index.values()) {
        if (hit.gone !== undefined) continue;
        files += 1;
        bytes += hit.size;
      }
      return { files, bytes, ...status };
    },
    stop() {
      stopped = true;
      session = null;
      clearInterval(timer);
    },
  };
}
module.exports = { createCopy };
