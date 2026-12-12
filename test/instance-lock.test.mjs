import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { acquireInstanceLock } from '../src/instance-lock.mjs';

test('a live hub excludes other starts and a crash releases the lock despite a stale PID file', { skip: process.platform !== 'win32', timeout: 10000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'multicodex-lock-'));
  const legacyLock = path.join(root, 'server.lock');
  t.after(async () => {
    await fs.rm(legacyLock, { force: true });
    await fs.rmdir(root);
  });
  await fs.writeFile(legacyLock, String(process.pid));

  const moduleUrl = new URL('../src/instance-lock.mjs', import.meta.url).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { acquireInstanceLock } from ${JSON.stringify(moduleUrl)};
    await acquireInstanceLock(process.argv[1]);
    console.log('ready');
  `, root], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'close');
  try {
    const [ready] = await Promise.race([
      once(child.stdout, 'data'),
      exited.then(() => { throw new Error('Hub di prova chiuso prima di acquisire il blocco.'); }),
    ]);
    assert.match(ready.toString(), /ready/);
    await assert.rejects(acquireInstanceLock(root), { code: 'EADDRINUSE' });
  } finally {
    child.kill();
    await exited;
  }
  const release = await acquireInstanceLock(root);
  await release();
});
