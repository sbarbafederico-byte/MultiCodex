// Standalone integration test. Only disposable Codex profiles and local SSE.
import { transfer } from '../src/transfer.mjs';
import { CodexRpc } from '../src/rpc.mjs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { zstdDecompressSync } from 'node:zlib';

const lab = await fs.mkdtemp(path.join(os.tmpdir(),'transfer-e2e-'));
const cli = process.env.CODEX_APP_RUNTIME_CLI_PATH || 'codex.exe';
const requests = [];
const server = createServer(async (req,res) => {
  if (!req.url.endsWith('/responses')) return res.writeHead(404).end();
  const parts = [];
  for await (const part of req) parts.push(part);
  let bytes = Buffer.concat(parts);
  if (req.headers['content-encoding'] === 'zstd') bytes = zstdDecompressSync(bytes);
  requests.push(JSON.parse(bytes).input);
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const send = (type,event) => res.write('event: '+type+'\ndata: '+JSON.stringify({type,...event})+'\n\n');
  const id = 'resp_'+crypto.randomUUID();
  const item = {id:'msg_'+crypto.randomUUID(),type:'message',role:'assistant',content:[],phase:'final_answer'};
  const answer = 'reply-'+requests.length;
  send('response.created',{response:{id,status:'in_progress'}});
  send('response.output_item.added',{output_index:0,item});
  send('response.output_text.delta',{output_index:0,content_index:0,delta:answer});
  item.content=[{type:'output_text',text:answer}];
  send('response.output_item.done',{output_index:0,item});
  send('response.completed',{response:{id,status:'completed',output:[item]}});
  res.end();
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
async function profile(name) {
  const dir = path.join(lab,name), home = path.join(dir,'store'), cwd = path.join(dir,'demo');
  const env = {GIT_ALLOW_PROTOCOL:'file',GIT_TERMINAL_PROMPT:'0',HOME:dir,USERPROFILE:dir,APPDATA:dir,LOCALAPPDATA:dir,TEMP:dir,TMP:dir};
  for (const k of ['SystemRoot','WINDIR','PATH','PATHEXT','ComSpec','USERNAME']) env[k]=process.env[k];
  for (const p of [home,cwd]) await fs.mkdir(p,{recursive:true});
  await fs.writeFile(path.join(home,'config.toml'), 'model_provider="lab"\nmodel="gpt-5.4"\n[model_providers.lab]\nname="Lab"\nbase_url="http://127.0.0.1:'+server.address().port+'/v1"\nwire_api="responses"\n');
  return {cli,env,cwd,home,root:path.join(dir,'hub')};
}
async function run(ctx,action) {
  const rpc = new CodexRpc(cli,ctx.home,ctx);
  try {
    await rpc.initialize();
    const turn = async (threadId,text) => {
      const completed = once(rpc,'turn/completed',{signal:AbortSignal.timeout(25000)});
      await rpc.request('turn/start',{threadId,input:[{type:'text',text}]});
      assert.equal((await completed)[0].turn.status,'completed');
    };
    return await action(rpc.request.bind(rpc),turn);
  } finally { await rpc.close(); }
}
async function seed(ctx,name,count) {
  return run(ctx,async (call,turn) => {
    const threads = [];
    for (let i=0;i<count;i++) {
      const {thread} = await call('thread/start',{cwd:ctx.cwd,historyMode:'paginated',approvalPolicy:'never',sandbox:'read-only'});
      await turn(thread.id,name+i);
      await turn(thread.id,'token-'+i);
      await call('thread/name/set',{threadId:thread.id,name:name+i});
      threads.push(thread);
    }
    await call('project/import',{name,roots:[{path:ctx.cwd}],idempotencyKey:name,threads:threads.map(t=>t.id)});
    return threads;
  });
}
try {
  const a=await profile('source'), b=await profile('target');
  const threads=await seed(a,'Demo',2);
  const [unrelated]=await seed(b,'Keep',1);
  await fs.rename(threads[1].path,threads[1].path+'.offline');
  await fs.writeFile(path.join(a.cwd,'test.txt'),'test');
  const catalog=async ctx=>transfer(ctx,{action:'catalog'});
  const [p]=(await catalog(a)).projects;
  const options={file:path.join(lab,'demo.mcodex'),password:'lab-only-123',chats:p.chats.map(t=>t.id),files:true};
  const result=await transfer(a,{...options,action:'export',project:p.id});
  assert.equal(result.native,1); assert.equal(result.text,1);
  const preview=await transfer(b,{...options,action:'preview'});
  const params={...options,action:'import',digest:preview.digest,destination:path.join(lab,'restored')};
  const imported=await transfer(b,params);
  assert.equal(imported.chats,2);
  assert.equal(await fs.readFile(path.join(imported.folder,'test.txt'),'utf8'),'test');
  assert((await transfer(b,{...options,action:'preview'})).chats.every(c=>c.duplicate));
  console.log('Import and duplicates OK');
  await run(b,async(call,turn)=>{
    const list=await call('thread/list',{currentAccountOnly:true});
    assert(list.data.some(t=>t.id===unrelated.id && t.name==='Keep0'));
    for (const [i,t] of threads.entries()) {
      assert(list.data.some(r=>r.id===t.id && r.name==='Demo'+i && r.projectId===imported.project));
      await call('thread/resume',{threadId:t.id,excludeTurns:true});
      await turn(t.id,'continue');
      const texts=requests.at(-1).flatMap(m=>m.content?.map(c=>c.text)??[]);
      assert.deepEqual(texts.slice(-8).filter(t=>t && !t.startsWith('<')),['Demo'+i,'reply-'+(i*2+1),'token-'+i,'reply-'+(i*2+2),'continue']);
    }
  });
  await assert.rejects(transfer(b,{action:'undo',id:imported.id}),/modificata/);
  console.log('Restart, both histories and protection after new turns OK');
  const c=await profile('undo');
  const copy=await transfer(c,{...params,destination:path.join(lab,'undo-demo')});
  await transfer(c,{action:'undo',id:copy.id});
  assert.equal((await catalog(c)).projects.length,0);
  console.log('Undo OK');
  const other=await seed(c,'Other',1);
  const [existing]=(await catalog(c)).projects;
  const chatOnly=await transfer(c,{...params,existing:existing.id,files:false,chats:[threads[0].id]});
  assert.equal(chatOnly.chats,1);
  const matches=(await catalog(c)).projects.find(p=>p.id===existing.id);
  assert(matches.chats.some(t=>t.id===other[0].id));
  assert(matches.chats.some(t=>t.id===threads[0].id));
  assert.deepEqual(await fs.readdir(c.cwd),[]);
  await transfer(c,{action:'undo',id:chatOnly.id});
  assert.equal((await catalog(c)).projects[0].chats.length,1);
  const filesOnly=await transfer(c,{...params,destination:path.join(lab,'files-only'),chats:[]});
  assert.equal(filesOnly.chats,0);
  assert.equal(await fs.readFile(path.join(filesOnly.folder,'test.txt'),'utf8'),'test');
  const moved = filesOnly.folder+'.kept';
  await fs.rename(filesOnly.folder,moved);
  await fs.mkdir(filesOnly.folder);
  await assert.rejects(transfer(c,{action:'undo',id:filesOnly.id}),/sostituita/);
  assert.equal(await fs.readFile(path.join(moved,'test.txt'),'utf8'),'test');
  console.log('Existing project, selected thread, files only, replacement guard OK');
} catch(e) {console.error(e.message,e.upstream,e.stack);process.exitCode=1;}
finally {server.close();server.closeAllConnections();await fs.rm(lab,{recursive:true,force:true,maxRetries:4});}
