import fs from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CodexRpc } from './rpc.mjs';
import { canonicalPath, loadProjectCatalog } from './projects.mjs';
import { pack, unpack, walk, localPath, within } from './transfer-archive.mjs';
import { nativeFile, reconstruct, prepareChat } from './transfer-chat.mjs';
import { atomicWrite } from './vault.mjs';

const conflict = () => Error('Destinazione già presente. Scegli un nome nuovo o associa le sole chat a un progetto esistente.');
const digest = async file => {
  const h = createHash('sha256');
  for await (const part of createReadStream(file)) h.update(part);
  return h.digest('hex');
};
async function engine(ctx, operation) {
  const rpc = new CodexRpc(ctx.cli, ctx.home, { cwd:ctx.root, env:ctx.env });
  try {
    await rpc.initialize();
    return await operation((method, params) => rpc.request(method, params));
  } finally { await rpc.close(); }
}

function existingIds(home) {
  const ids = new Set();
  for (const dir of [home,path.join(home,'sqlite')]) {
    const file = path.join(dir,'state_5.sqlite');
    if (!existsSync(file)) continue;
    const db = new DatabaseSync(file,{readOnly:true});
    try { for (const r of db.prepare('SELECT id FROM threads').iterate()) ids.add(r.id); }
    finally { db.close(); }
  }
  return ids;
}

async function exportProject(ctx, input, file, catalog) {
  const p = catalog.projects.find(p => p.id === input.project);
  if (!p) throw Error('Seleziona un progetto.');
  const selected = new Set(input.chats || []);
  const chats = p.threads.filter(t => !t.isAgent && selected.has(t.id));
  if (selected.size !== chats.length || (!input.files && !chats.length)) throw Error('Seleziona file o conversazioni disponibili.');
  const roots = p.roots.map(r => path.resolve(r));
  const stats = { files:0, skipped:0, native:0, text:0 };
  async function* entries() {
    if (input.files) for (const [i,r] of roots.entries()) {
      const root = await fs.realpath(r);
      if (within(file,root) || within(ctx.home,root) || within(ctx.work,root) || within(root,ctx.home)) throw Error('Scegli un progetto separato dai dati Codex e salva l’archivio fuori dal progetto.');
      for await (const f of walk(root,input,stats)) {
        const meta = {type:f.dir?'dir':'file',root:i,rel:f.rel};
        if (!f.dir) stats.files++;
        yield f.dir ? {meta} : {...f,meta};
      }
    }
    for (const t of chats) {
      let source = await nativeFile(ctx.home,t);
      const mode = source ? 'native' : 'text';
      if (!source) {
        source = path.join(ctx.work,randomUUID());
        await reconstruct(catalog.historyFile,t,source);
      }
      const st = await fs.stat(source);
      if (mode === 'native') {
        const checked = path.join(ctx.work,randomUUID());
        await prepareChat(source,{id:t.id},roots,roots,checked);
        await fs.unlink(checked);
      }
      stats[mode]++;
      yield {meta:{type:'chat',id:t.id,title:t.title,archived:t.archived,mode},file:source,size:st.size,modified:st.mtimeMs};
    }
  }
  if (existsSync(file)) throw conflict();
  await pack(file,input.password,{name:p.name,roots,files:!!input.files,created:new Date().toISOString(),
    git:!!input.git,dependencies:!!input.dependencies,secrets:!!input.secrets},entries());
  return {...stats,file,size:(await fs.stat(file)).size};
}

function preview(ctx, data) {
  const ids = existingIds(ctx.home);
  const chats = data.entries.filter(e => e.meta.type === 'chat').map(({meta}) => ({
    id:meta.id,title:meta.title,mode:meta.mode,archived:!!meta.archived,duplicate:ids.has(meta.id),
  }));
  return { name:data.manifest.name, files:data.entries.filter(e => e.meta.type === 'file').length,
    roots:data.manifest.roots, chats, bytes:data.total,digest:data.digest };
}

async function verify(ctx, journal) {
  await engine(ctx, async call => {
    const {project} = await call('project/read',{projectId:journal.project});
    if (project.id !== journal.project) throw Error('Progetto non disponibile in Codex.');
    for (const chat of journal.chats) {
      const params = {projectId:journal.project,includedThreadIds:[chat.id],currentAccountOnly:true};
      const listed = (await call('thread/list',params)).data.find(t => t.id === chat.id);
      if (!listed) throw Error('Chat non visibile nel progetto per questo profilo Codex.');
      const {thread} = await call('thread/resume',{threadId:chat.id,excludeTurns:true});
      if (thread.id !== chat.id || canonicalPath(thread.cwd) !== canonicalPath(chat.cwd) ||
          canonicalPath(thread.path) !== canonicalPath(chat.file)) throw Error('Verifica della ripresa Codex non riuscita.');
      const turns = await call('thread/turns/list',{threadId:chat.id,limit:1});
      if (!turns.data.length) throw Error('La cronologia importata è vuota.');
    }
  });
  for (const chat of journal.chats) chat.hash = await digest(chat.file);
}

async function folderIdentity(folder) {
  const stat = await fs.lstat(folder,{bigint:true});
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw conflict();
  return [stat.dev,stat.ino,stat.birthtimeNs].join('-');
}

async function undo(ctx,journal,save,rollback=false) {
  if (journal.folder && existsSync(journal.folder) && journal.identity !== await folderIdentity(journal.folder))
    throw Error('Cartella sostituita dopo l’importazione. Annullamento bloccato.');
  if (!rollback) {
    for (const chat of journal.chats) {
      if (!chat.hash || chat.hash !== await digest(chat.file)) throw Error('Chat modificata dopo l’importazione. Annullamento bloccato per preservare il lavoro.');
    }
  }
  await engine(ctx,async call => {
    if (journal.created && journal.project) {
      const current = await call('project/read',{projectId:journal.project});
      if (JSON.stringify(current.project.roots.map(r=>canonicalPath(r.path))) !== JSON.stringify(journal.roots))
        throw Error('Cartelle del progetto modificate. Annullamento bloccato.');
      for (const archived of [false,true]) {
        const threads = await call('thread/list',{projectId:journal.project,archived,modelProviders:[],limit:100});
        if (threads.nextCursor || threads.data.some(t => !journal.chats.some(c => c.id === t.id))) throw Error('Il progetto contiene altre chat. Annullamento bloccato.');
      }
    }
    while (journal.chats.length) {
      const chat = journal.chats.at(-1);
      if (existingIds(ctx.home).has(chat.id)) {
        const info = await call('thread/read',{threadId:chat.id,includeTurns:false});
        if (canonicalPath(info.thread.path) !== canonicalPath(chat.file)) throw conflict();
        await call('thread/delete',{threadId:chat.id});
      } else if (existsSync(chat.file)) await fs.unlink(chat.file);
      journal.chats.pop();
      await save();
    }
    if (journal.created && journal.project) {
      await call('project/delete',{projectId:journal.project});
      journal.project = null;
      await save();
    }
  });
  let recovery;
  if (journal.folder && existsSync(journal.folder)) {
    recovery = journal.folder + '.recupero-' + journal.id;
    if (existsSync(recovery)) throw conflict();
    await fs.rename(journal.folder,recovery);
  }
  await fs.unlink(journal.path);
  if (!rollback) await fs.unlink(path.join(ctx.root,journal.id+'.mcodex')).catch(()=>{});
  return {recovery};
}

async function importProject(ctx, input, data, catalog) {
  if (input.digest !== data.digest) throw Error('Archivio cambiato. Controlla di nuovo l’anteprima.');
  const {manifest,entries} = data;
  const ids = existingIds(ctx.home);
  const picked = new Set(input.chats);
  const selected = entries.filter(e => e.meta.type === 'chat' && picked.has(e.meta.id) && !ids.has(e.meta.id));
  const files = input.files && manifest.files;
  const existing = input.existing && catalog.projects.find(p => p.id === input.existing);
  if (!files && !selected.length) throw Error('Nessuna nuova chat o file selezionato.');
  if (input.existing && (!existing || files)) throw conflict();
  const folder = existing ? null : localPath(input.destination);
  if (folder) {
    if (existsSync(folder)) throw conflict();
    const parent = await fs.realpath(path.dirname(folder));
    if (canonicalPath(parent) !== canonicalPath(path.dirname(folder)) || within(folder,ctx.home) || within(folder,ctx.root)) throw conflict();
  }
  const sources = manifest.roots;
  const roots = existing ? existing.roots : sources.map((r,i) => sources.length === 1 ? folder : path.join(folder,'root-'+(i+1)));
  if (roots.length !== sources.length) throw Error('Il numero di cartelle del progetto non corrisponde.');
  const journal = {id:randomUUID(),roots:roots.map(canonicalPath),name:manifest.name,created:false,chats:[],at:new Date().toISOString()};
  journal.path = path.join(ctx.root,journal.id+'.json');
  const save = () => atomicWrite(journal.path,JSON.stringify(journal));
  const prepared = [];
  for (const {meta,name} of selected) {
    const temp = path.join(ctx.work,randomUUID());
    const {cwd,date} = await prepareChat(path.join(ctx.work,name),meta,sources,roots,temp);
    const stamp = date.slice(0,19).replaceAll(':','-');
    const file = path.join(ctx.home,'sessions',...date.slice(0,10).split('-'),'rollout-'+stamp+'-'+meta.id+'.jsonl');
    if (existsSync(file)) throw conflict();
    prepared.push({meta,temp,file,cwd});
  }
  // No existing file is replaced. Keep an encrypted recovery copy for this journal.
  const backup = path.join(ctx.root,journal.id+'.mcodex');
  await fs.copyFile(localPath(input.file),backup,fs.constants.COPYFILE_EXCL);
  if (await digest(backup) !== data.digest) {
    await fs.unlink(backup);
    throw Error('Archivio cambiato durante il trasferimento.');
  }
  await save();
  try {
    if (folder) {
      await fs.mkdir(folder);
      journal.identity = await folderIdentity(folder);
      journal.folder = folder;
      await save();
      for (const root of roots) await fs.mkdir(root,{recursive:true});
      if (files) for (const {meta,name} of entries) {
        if (meta.type === 'chat') continue;
        const dest = path.join(roots[meta.root],meta.rel);
        await fs.mkdir(meta.type === 'dir' ? dest : path.dirname(dest),{recursive:true});
        if (meta.type === 'file') await fs.copyFile(path.join(ctx.work,name),dest,fs.constants.COPYFILE_EXCL);
      }
    }
    await engine(ctx,async call => {
      if (existing) {
        for (const projectId of existing.aliases) {
          try {
            const {project} = await call('project/read',{projectId});
            if (project.roots.some(r => canonicalPath(r.path) === canonicalPath(roots[0]))) {journal.project = project.id;break;}
          } catch (e) { if (!e.rpcCode) throw e; }
        }
      }
      if (!journal.project) {
        const result = await call('project/import',{name:existing?.name || manifest.name,
          roots:roots.map(path => ({path})),idempotencyKey:journal.id,threads:[]});
        journal.project = result.project.id;
        journal.created = !catalog.projects.some(p => p.aliases.includes(journal.project));
      }
      await save();
      for (const {file,temp,meta,cwd} of prepared) {
        if (existingIds(ctx.home).has(meta.id)) throw conflict();
        await fs.mkdir(path.dirname(file),{recursive:true});
        await fs.copyFile(temp,file,fs.constants.COPYFILE_EXCL);
        const chat = {id:meta.id,file,cwd};
        journal.chats.push(chat);
        await save();
        const {thread} = await call('thread/resume',{threadId:meta.id,path:file,cwd,excludeTurns:true});
        if (thread.id !== meta.id) throw conflict();
        await call('thread/metadata/update',{threadId:meta.id,projectId:journal.project});
        await call('thread/name/set',{threadId:meta.id,name:meta.title || 'Chat importata'});
      }
    });
    await verify(ctx,journal);
    journal.complete = true;
    await save();
    return {project:journal.project,chats:journal.chats.length,folder:roots[0],id:journal.id};
  } catch (error) {
    let recovery;
    try {
      ({recovery} = await undo(ctx,journal,save,true));
      await fs.unlink(backup).catch(()=>{});
    } catch { throw Error('Importazione interrotta. Recupero incompleto. Controlla il registro Transfer.'); }
    if (recovery) {
      const reason = error.rpcCode ? 'Codex ha rifiutato la registrazione o la ripresa.' : error.message;
      throw Error(reason+' File recuperabili in '+recovery);
    }
    throw error;
  }
}

export async function transfer(ctx,input) {
  ctx = {...ctx,root:path.join(ctx.root,'transfer')};
  await fs.mkdir(ctx.root,{recursive:true});
  ctx.work = await fs.mkdtemp(path.join(ctx.root,'work-'));
  try {
    if (input.action === 'undo') {
      if (!/^[a-f0-9-]{36}$/.test(input.id)) throw conflict();
      const file = path.join(ctx.root,input.id+'.json');
      const journal = JSON.parse(await fs.readFile(file,'utf8'));
      if (journal.id !== input.id || journal.path !== file) throw conflict();
      return await undo(ctx,journal,() => atomicWrite(file,JSON.stringify(journal)));
    }
    if (input.action === 'catalog') {
      const {projects} = await loadProjectCatalog(ctx.home,{metrics:false});
      const imports = [];
      for (const f of await fs.readdir(ctx.root)) if (f.endsWith('.json')) {
        const {id,name,at,complete} = JSON.parse(await fs.readFile(path.join(ctx.root,f),'utf8'));
        imports.push({id,name,at,complete,backup:path.join(ctx.root,id+'.mcodex')});
      }
      return {imports, projects:projects.map(p => ({id:p.id,name:p.name,roots:p.roots,
        chats:p.threads.filter(t => !t.isAgent).map(t => ({id:t.id,title:t.title,archived:t.archived}))}))};
    }
    const file = localPath(input.file);
    if (!/\.mcodex$/i.test(file) || within(file,ctx.home)) throw Error('Scegli un file .mcodex fuori dalla cartella Codex.');
    if (input.action === 'preview') return preview(ctx,await unpack(file,input.password));
    const catalog = await loadProjectCatalog(ctx.home,{metrics:false});
    if (input.action === 'export') return await exportProject(ctx,input,file,catalog);
    if (input.action === 'import') return await importProject(ctx,input,await unpack(file,input.password,ctx.work),catalog);
    throw Error('Operazione Transfer sconosciuta.');
  } finally { await fs.rm(ctx.work,{recursive:true,force:true,maxRetries:8}); }
}
