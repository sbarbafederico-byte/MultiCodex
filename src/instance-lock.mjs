import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';

export async function acquireInstanceLock(root) {
  const directory = await fs.realpath(root);
  const key = createHash('sha256').update(directory.toLowerCase()).digest('hex');
  // Windows releases the named pipe with its owning process, including on crashes.
  const address = '\\\\.\\pipe\\multicodex-' + key;
  const lock = net.createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => {
    lock.once('error', reject);
    lock.listen(address, resolve);
  });
  return () => new Promise(resolve => lock.close(resolve));
}
