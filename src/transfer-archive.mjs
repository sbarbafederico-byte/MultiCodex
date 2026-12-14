import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID, scryptSync, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const magic = Buffer.from('MCODEX01');
const chunk = 512 * 1024;
const invalid = () => new Error('Archivio non valido, incompleto o password errata.');
const keyFor = (password, salt) => {
  if (typeof password !== 'string' || password.length < 10 || password.length > 512) throw Error('Usa una password da 10 a 512 caratteri.');
  return scryptSync(password, salt, 32, { N: 65536, maxmem: 128 * 1024 ** 2 });
};
function nonce(index) {
  const b = Buffer.alloc(12);
  b.writeBigUInt64BE(BigInt(index), 4);
  return b;
}
export function localPath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || /[\0\r\n]/.test(value) ||
      (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(value) || value.slice(2).includes(':'))))
    throw Error('Inserisci un percorso locale assoluto.');
  return path.resolve(value);
}
export function safeName(name) {
  if (typeof name !== 'string' || !name || /[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name) ||
      /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(name)) throw invalid();
  return name;
}
export function within(file, root) {
  const rel = path.relative(root, file);
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
}
export async function* walk(root, options, stats, prefix = '') {
  for (const entry of await fs.readdir(path.join(root, prefix), { withFileTypes: true })) {
    const name = safeName(entry.name);
    const rel = prefix ? prefix + '/' + name : name;
    const file = path.join(root, rel);
    const st = await fs.lstat(file);
    if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile()) ||
        /^(\.codex|\.ssh|auth\.json|accounts\.dpapi.*|.*\.mcodex)$/i.test(name) ||
        (!options.git && /^\.git$/i.test(name)) ||
        (!options.dependencies && /^(node_modules|\.venv|__pycache__|\.cache)$/i.test(name)) ||
        (!options.secrets && /^(\.env($|\..+)|\.npmrc|\.netrc|id_rsa.*|id_ed25519.*|.*\.(pem|key|pfx|p12))$/i.test(name))) {
      stats.skipped++;
      continue;
    }
    if (!within(await fs.realpath(file), root)) throw invalid();
    yield { rel, file, dir: st.isDirectory(), size: st.size, modified: st.mtimeMs };
    if (st.isDirectory()) yield* walk(root, options, stats, rel);
  }
}

// Independent authenticated blocks bind order and archive identity. A final
// authenticated marker is mandatory even for an empty project.
export async function pack(file, password, manifest, entries) {
  const temp = file + '.' + randomUUID() + '.tmp';
  const salt = randomBytes(32), key = keyFor(password, salt);
  const out = await fs.open(temp, 'wx', 0o600);
  let index = 0, count = 0, total = 0;
  async function block(type, data) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
    if (raw.length > chunk) throw Error('Metadati troppo grandi.');
    const cipher = createCipheriv('aes-256-gcm', key, nonce(index++));
    const enc = Buffer.concat([cipher.update(gzipSync(Buffer.concat([Buffer.from(type), raw]), { level: 4 })), cipher.final(), cipher.getAuthTag()]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(enc.length);
    await out.writeFile(Buffer.concat([size, enc]));
  }
  try {
    await out.writeFile(Buffer.concat([magic, salt]));
    await block('M', manifest);
    for await (const entry of entries) {
      total += entry.size || 0;
      if (++count > 250000 || total > 100 * 1024 ** 3) throw Error('Il progetto supera 250.000 elementi o 100 GiB.');
      await block('F', entry.meta);
      if (entry.file) {
        for await (const part of createReadStream(entry.file, { highWaterMark: chunk })) await block('D', part);
        const st = await fs.stat(entry.file);
        if (st.mtimeMs !== entry.modified || st.size !== entry.size) throw Error('File modificato durante l’esportazione. Riprova.');
      }
      await block('E', {});
    }
    if (!count) throw Error('Nessun elemento da esportare. Controlla le esclusioni.');
    await block('Z', {});
    await out.sync();
    await out.close();
    try { await fs.link(temp, file); }
    catch (e) {
      if (!['EPERM','ENOTSUP','EXDEV','ENOSYS'].includes(e.code)) throw e;
      await fs.copyFile(temp,file,fs.constants.COPYFILE_EXCL);
    }
  } finally { await out.close(); await fs.unlink(temp).catch(() => {}); }
}

export async function unpack(file, password, staging) {
  const input = await fs.open(file, 'r');
  const hash = createHash('sha256');
  let index = 0, total = 0, current, handle, manifest;
  const entries = [], seen = new Set();
  async function read(n) {
    const buf = Buffer.alloc(n);
    let offset = 0;
    while (offset < n) {
      const { bytesRead } = await input.read(buf, offset, n - offset, null);
      if (!bytesRead) throw invalid();
      offset += bytesRead;
    }
    hash.update(buf);
    return buf;
  }
  try {
    if (!(await read(magic.length)).equals(magic)) throw invalid();
    const key = keyFor(password, await read(32));
    while (true) {
      const n = (await read(4)).readUInt32BE();
      if (n < 17 || n > chunk + 4096) throw invalid();
      const enc = await read(n);
      let raw;
      try {
        const dec = createDecipheriv('aes-256-gcm', key, nonce(index++));
        dec.setAuthTag(enc.subarray(-16));
        raw = gunzipSync(Buffer.concat([dec.update(enc.subarray(0,-16)), dec.final()]), { maxOutputLength: chunk + 1 });
      } catch { throw invalid(); }
      const type = String.fromCharCode(raw[0]), payload = raw.subarray(1);
      if (type === 'M' && index === 1) {
        manifest = JSON.parse(payload);
        if (typeof manifest?.name !== 'string' || !Array.isArray(manifest.roots) || !manifest.roots.length ||
            manifest.roots.length > 128 || manifest.roots.some(r => typeof r !== 'string' || !path.isAbsolute(r))) throw invalid();
      } else if (!manifest) throw invalid();
      else if (type === 'F' && !current) {
        const meta = JSON.parse(payload);
        if (entries.length >= 250000 || !['chat','file','dir'].includes(meta.type)) throw invalid();
        let name;
        if (meta.type === 'chat') {
          if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(meta.id) ||
              typeof meta.title !== 'string' || !['native','text'].includes(meta.mode)) throw invalid();
          name = 'chat/' + meta.id;
        } else {
          if (!Number.isInteger(meta.root) || !manifest.roots[meta.root] || typeof meta.rel !== 'string') throw invalid();
          name = 'files/' + meta.root + '/' + meta.rel.split('/').map(safeName).join('/');
        }
        if (seen.has(name.toLowerCase())) throw invalid();
        seen.add(name.toLowerCase());
        current = { meta, name, size: 0 };
        entries.push(current);
        if (staging) {
          const target = path.join(staging, name);
          if (!within(target, staging)) throw invalid();
          await fs.mkdir(meta.type === 'dir' ? target : path.dirname(target), { recursive: true });
          if (meta.type !== 'dir') handle = await fs.open(target, 'wx', 0o600);
        }
      } else if (type === 'D' && current && current.meta.type !== 'dir') {
        total += payload.length;
        current.size += payload.length;
        if (total > 100 * 1024 ** 3) throw Error('Archivio oltre 100 GiB.');
        if (handle) await handle.writeFile(payload);
      } else if (type === 'E' && current) {
        await handle?.close(); handle = null; current = null;
      } else if (type === 'Z' && !current && entries.length) {
        if ((await input.read(Buffer.alloc(1))).bytesRead) throw invalid();
        return { manifest, entries, total, digest: hash.digest('hex') };
      } else throw invalid();
    }
  } finally { await handle?.close(); await input.close(); }
}
