import { DatabaseSync } from 'node:sqlite';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { loadProjectCatalog } from './projects.mjs';

const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' });
const day = ms => calendar.format(ms);

export function sampleLimits(account, now = Date.now()) {
  const history = account.statistics ??= { days: {}, previous: {} };
  for (const key of ['fiveHour', 'weekly']) {
    const current = account.limits?.[key];
    if (!Number.isFinite(current?.remaining)) continue;
    const row = history.days[day(now)] ??= {};
    const previous = history.previous[key];
    const point = row[key] ??= { used: null };
    point.remaining = current.remaining;
    // Never bridge a reset or treat the first observation as consumption.
    if (Number.isFinite(previous?.resetsAt) && previous.resetsAt * 1000 > now &&
        Number.isFinite(current.resetsAt) && Math.abs(current.resetsAt - previous.resetsAt) <= 120 &&
        previous.remaining >= current.remaining) {
      point.used = (point.used ?? 0) + previous.remaining - current.remaining;
    }
    history.previous[key] = { remaining: current.remaining, resetsAt: current.resetsAt };
  }
}

export function recordSwitch(data, now = Date.now()) {
  const counts = data.switchCounts ??= {};
  const date = day(now);
  counts[date] = (counts[date] || 0) + 1;
}

export function accountReport(data) {
  return {
    today: day(Date.now()),
    switches: data.switchCounts || {},
    accounts: data.accounts.map((a, i) => ({
      id: a.id, name: a.label || a.profileDisplayName || a.profileUsername || a.accountName || a.accountEmail || 'Account ' + (i + 1),
      days: a.statistics?.days || {},
    })),
  };
}

export function summarize(projects, turns) {
  const owners = new Map();
  const result = projects.map(p => {
    const row = { name: p.name, tokens: null, days: {} };
    for (const thread of p.threads) {
      if (thread.isAgent) continue;
      owners.set(thread.id, row);
      if (Number.isFinite(thread.tokens)) row.tokens = (row.tokens ?? 0) + thread.tokens;
    }
    return row;
  });
  for (const turn of turns) {
    const project = owners.get(turn.thread_id);
    if (!project || !turn.started_at) continue;
    const date = day(turn.started_at * 1000);
    const bucket = project.days[date] ??= { prompts: 0, ms: 0 };
    bucket.prompts += turn.prompts;
    if (turn.duration_ms > 0) bucket.ms += turn.duration_ms;
  }
  return result.filter(p => p.tokens !== null || Object.keys(p.days).length);
}

export async function readProjects(home) {
  const { projects, historyFile, warnings } = await loadProjectCatalog(home, { metrics: false });
  let db;
  try {
    db = new DatabaseSync(historyFile, { readOnly: true });
    const turns = db.prepare(`WITH users AS MATERIALIZED (SELECT thread_id, turn_id FROM thread_items WHERE item_type='userMessage'),
      messages AS (
      SELECT thread_id, turn_id, COUNT(*) AS prompts
      FROM users GROUP BY thread_id, turn_id
    ) SELECT t.thread_id, t.started_at, t.duration_ms, COALESCE(m.prompts,0) AS prompts
      FROM thread_turns t LEFT JOIN messages m USING(thread_id,turn_id)`).all();
    return { projects: summarize(projects, turns), partial: warnings.length > 0 };
  } catch {
    return { projects: summarize(projects, []), partial: true };
  } finally { db?.close(); }
}

// Keep SQLite scans off the hub event loop and share concurrent requests.
let pending;
export function projectReport(home) {
  return pending ??= new Promise(resolve => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { home, statisticsWorker: true }, execArgv: [] });
    worker.once('message', resolve);
    worker.once('error', () => resolve({ projects: [], partial: true }));
    worker.once('exit', () => resolve({ projects: [], partial: true }));
  }).finally(() => { pending = null; });
}
if (parentPort && workerData?.statisticsWorker) parentPort.postMessage(await readProjects(workerData.home));
