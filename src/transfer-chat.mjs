import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { canonicalPath } from './projects.mjs';
import { within } from './transfer-archive.mjs';

export async function nativeFile(home, t) {
  if (!t.rolloutPath) return;
  let real;
  try { real = await fs.realpath(t.rolloutPath); }
  catch (e) { if (e.code === 'ENOENT') return; throw e; }
  if (!['sessions','archived_sessions'].some(dir => within(real, path.join(home, dir))) ||
      !real.endsWith(t.id + '.jsonl')) throw Error('Percorso della sessione non valido.');
  return real;
}

export async function reconstruct(history, t, target) {
  const db = new DatabaseSync(history, { readOnly: true });
  const file = await fs.open(target, 'wx', 0o600);
  try {
    db.exec('BEGIN');
    const turns = db.prepare('SELECT * FROM thread_turns WHERE thread_id=? ORDER BY rollout_ordinal').all(t.id);
    if (turns.at(-1)?.status === 'inProgress') throw Error('Chat ancora in corso. Esporta solo conversazioni terminate.');
    const items = db.prepare("SELECT item_json FROM thread_items WHERE thread_id=? AND turn_id=? AND item_type IN ('userMessage','agentMessage') ORDER BY rollout_ordinal");
    let ordinal = 0, count = 0;
    let timestamp = t.createdAt || new Date().toISOString();
    const add = (type,payload) => file.writeFile(JSON.stringify({ timestamp, ordinal: ordinal++, type, payload }) + '\n');
    await add('session_meta', { id:t.id, session_id:t.id, timestamp, cwd:t.cwd, source:'vscode',
      originator:'multicodex', cli_version:'0.177.4', model_provider:t.provider || 'openai', history_mode:'paginated' });
    for (const turn of turns) {
      const { turn_id, started_at, completed_at, duration_ms } = turn;
      const root_turn_id = turn.root_turn_id || turn_id;
      const messages = items.all(t.id,turn_id).map(r => JSON.parse(r.item_json)).map(i => ({
        user:i.type === 'userMessage', id:i.id, text:i.type === 'userMessage' ?
          i.content.filter(c => c.type === 'text').map(c => c.text).join('\n') : i.text,
      })).filter(m => m.text);
      if (!messages.length) continue;
      timestamp = new Date(started_at * 1000).toISOString();
      await add('event_msg',{type:'task_started',turn_id,root_turn_id,started_at});
      let last;
      for (const {user,id,text} of messages) {
        count++;
        if (!user) last = text;
        await add('response_item',{type:'message',role:user?'user':'assistant',content:[{type:user?'input_text':'output_text',text}]});
        const item = user ? {type:'UserMessage',id,content:[{type:'text',text,text_elements:[]}]} :
          {type:'AgentMessage',id,content:[{type:'Text',text}],phase:'final_answer'};
        await add('event_msg',{type:'item_completed',thread_id:t.id,turn_id,item});
      }
      timestamp = new Date((completed_at || started_at)*1000).toISOString();
      await add('event_msg',{type:turn.status === 'completed'?'task_complete':'turn_aborted',
        reason:'interrupted',root_turn_id,turn_id,started_at,completed_at,duration_ms,last_agent_message:last});
    }
    if (!count) throw Error('Nessun testo recuperabile per la chat «' + t.title + '». Deselezionala per proseguire.');
  } finally { db.close(); await file.close(); }
}

function mapped(old, sources, roots) {
  if (!old) return roots[0];
  const i = sources.findIndex(s => within(canonicalPath(old), canonicalPath(s)));
  return i < 0 ? roots[0] : path.resolve(roots[i], path.relative(canonicalPath(sources[i]), canonicalPath(old)));
}

export async function prepareChat(file, meta, sources, roots, out) {
  const handle = await fs.open(out,'wx',0o600);
  let header, pending = false;
  const lines = createInterface({ input:createReadStream(file), crlfDelay:Infinity });
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      const row = JSON.parse(line), p = row.payload;
      if (!header && row.type !== 'session_meta') throw Error('Intestazione della chat assente.');
      if (row.type === 'session_meta') {
        if (header || p.id !== meta.id || (p.session_id && p.session_id !== meta.id)) throw Error('Identità della chat non valida.');
        const cwd = mapped(p.cwd, sources, roots);
        if (!roots.some(root => within(cwd, root))) throw Error('Cartella della chat non valida.');
        header = { cwd, date:new Date(p.timestamp || row.timestamp).toISOString() };
        p.cwd = cwd;
        p.runtime_workspace_roots = roots;
        delete p.dynamic_tools;
      }
      if (row.type === 'turn_context') {
        p.cwd = header.cwd;
        if (p.runtime_workspace_roots) p.runtime_workspace_roots = roots;
      }
      if (row.type === 'event_msg') {
        if (p.type === 'task_started') pending = true;
        if (['task_complete','turn_aborted'].includes(p.type)) pending = false;
      }
      await handle.writeFile(JSON.stringify(row)+'\n');
    }
    if (!header || pending) throw Error('Chat vuota o ancora in corso. Esporta solo conversazioni terminate.');
    return header;
  } finally { lines.close(); await handle.close(); }
}
