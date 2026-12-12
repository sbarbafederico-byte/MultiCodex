import { parentPort, workerData, Worker } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { atomicWrite } from './vault.mjs';
import { loadMetrics, loadProjectCatalog, scanProjectFiles, readGit, scanRollout } from './projects.mjs';

async function measureWindows(projects, publish) {
  const roots = new Map();
  for (const { id, roots: paths } of projects) {
    if (paths.length !== 1 || !path.isAbsolute(paths[0])) continue;
    const root = paths[0];
    const stat = await fs.lstat(root).catch(() => null);
    if (stat?.isDirectory() && !stat.isSymbolicLink()) {
      roots.set(id, { path: root, available: true, createdAt: stat.birthtimeMs > 0 ? stat.birthtime.toISOString() : null });
    }
  }
  if (!roots.size) return;
  const script = fileURLToPath(new URL('../scripts/Measure-Projects.ps1', import.meta.url));
  const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const env = { ...process.env };
  delete env.PSModulePath;
  const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    { windowsHide: true, env, stdio: ['pipe', 'pipe', 'ignore'], timeout: 30000 + Math.ceil(roots.size / 4) * 120000 });
  child.on('error', () => child.stdout.destroy());
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify([...roots].map(([id, value]) => ({ id, root: path.toNamespacedPath(value.path) }))));
  for await (const line of createInterface({ input: child.stdout })) {
    const { id, disk } = JSON.parse(line);
    if (!roots.has(id) || !disk.folders || !Number.isFinite(disk.bytes)) continue;
    disk.roots = [roots.get(id)];
    disk.status = disk.partial ? 'partial' : 'complete';
    publish(id, disk);
  }
}

async function measure(projects, save) {
  const done = new Set();
  function publish(id, disk) {
    done.add(id);
    projects.find(p => p.id === id).disk = disk;
    parentPort.postMessage({ type: 'scanned', id, disk, completed: done.size });
    if (done.size % 5 === 0) save();
  }
  if (process.platform === 'win32') {
    // Older Windows installations may not load the native reader.
    await measureWindows(projects, publish).catch(() => {});
  }
  for (const p of projects) if (!done.has(p.id)) publish(p.id, await scanProjectFiles(p.roots));
}

async function repositories(projects) {
  const queue = [...projects];
  async function next() {
    while (queue.length) {
      const p = queue.shift();
      parentPort.postMessage({ type: 'git', id: p.id, git: await readGit(p.roots[0]) });
    }
  }
  await Promise.all([next(), next()]);
}

async function history(catalog, save) {
  const threads = new Map(catalog.projects.flatMap(p => p.threads.map(t => [t.id, t])));
  loadMetrics(catalog.historyFile, threads, catalog.warnings);
  for (const p of catalog.projects) {
    for (const thread of p.threads) if (!thread.metrics && thread.rolloutPath) {
      try { thread.metrics = (await scanRollout(thread.rolloutPath, { metricsOnly: true })).metrics; } catch {}
    }
  }
  parentPort.postMessage({ type: 'catalog', ...catalog });
  const worker = new Worker(new URL('./storage-worker.mjs', import.meta.url), {
    workerData: { home: workerData.home, projects: catalog.projects.map(({ id, aliases, roots, threads }) => ({
      id, aliases, roots, threads: threads.map(({ id, rolloutPath }) => ({ id, rolloutPath })),
    })) }, execArgv: [],
  });
  const sizes = await new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => reject(new Error('Storage worker stopped')));
  });
  for (const p of catalog.projects) p.codexStorage = sizes.get(p.id);
  parentPort.postMessage({ type: 'catalog', ...catalog });
  save();
}

try {
  const catalog = await loadProjectCatalog(workerData.home, { metrics: false });
  const cache = workerData.cache;
  if (cache) {
    try {
      const saved = JSON.parse(await fs.readFile(cache, 'utf8'));
      if (saved.home === workerData.home) {
        for (const project of catalog.projects) {
          const entry = saved.sizes[project.id];
          if (entry?.disk) project.disk = { ...entry.disk, cached: true };
          if (entry?.codexStorage) project.codexStorage = { ...entry.codexStorage, cached: true };
        }
      }
    } catch { /* Missing or incomplete cache: rebuild from the local catalog. */ }
  }
  parentPort.postMessage({ type: 'catalog', ...catalog });
  let writing = Promise.resolve();
  function save() {
    if (!cache) return;
    writing = writing.then(async () => {
      const sizes = Object.fromEntries(catalog.projects.map(p => [p.id, { disk: p.disk, codexStorage: p.codexStorage }]));
      await atomicWrite(cache, JSON.stringify({ home: workerData.home, sizes }));
    }).catch(() => {}); // A cache write must never invalidate the live results.
    return writing;
  }
  await Promise.all([measure(catalog.projects, save), repositories(catalog.projects), history(catalog, save)]);
  await save();
  parentPort.postMessage({ type: 'complete' });
} catch { parentPort.postMessage({ type: 'error', message: 'Non \u00e8 stato possibile leggere i progetti locali di Codex.' }); }
