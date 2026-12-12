import { parentPort, workerData } from 'node:worker_threads';
import { scanCodexStorage } from './project-storage.mjs';

const { home, projects } = workerData;
await scanCodexStorage(home, projects);
parentPort.postMessage(new Map(projects.map(p => [p.id, p.codexStorage])));
