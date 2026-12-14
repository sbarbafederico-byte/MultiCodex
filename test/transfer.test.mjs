import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { pack, unpack, safeName } from '../src/transfer-archive.mjs';
import { transfer } from '../src/transfer.mjs';
import { transferService } from '../src/transfer-service.mjs';

const password='test-password!';
async function fixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'mc-transfer-unit-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:4}));
  const home=path.join(root,'store'),folder=path.join(root,'project'),file=path.join(root,'safe.mcodex');
  await fs.mkdir(home); await fs.mkdir(folder);
  await fs.writeFile(path.join(home,'.codex-global-state.json'),JSON.stringify({'electron-saved-workspace-roots':[folder]}));
  return {root,home,folder,file};
}
test('Windows traversal, device names, ADS and ambiguous paths fail',()=>{
  for (const name of ['..','.','x\\y','x/y','con.txt','a.','NUL','file:stream','COM1','x ']) assert.throws(()=>safeName(name));
});
test('Transfer worker exports binary files, excludes secrets and refuses overwrites',async t=>{
  const ctx=await fixture(t);
  const service=transferService({desktopHome:ctx.home},ctx.root);
  const [p]=(await service({action:'catalog'})).projects;
  const bytes=randomBytes(1024*1024+57);
  await fs.writeFile(path.join(ctx.folder,'à.dat'),bytes);
  for (const name of ['.env','.env.local','auth.json','key.pem']) await fs.writeFile(path.join(ctx.folder,name),'secret');
  for (const name of ['node_modules','.git','.codex','empty']) await fs.mkdir(path.join(ctx.folder,name));
  const options={action:'export',project:p.id,file:ctx.file,password,files:true};
  const r=await service(options);
  assert.equal(r.files,1);assert.equal(r.skipped,7);
  await assert.rejects(service(options),/presente/);
  const preview=await service({...options,action:'preview'});
  assert.equal(preview.bytes,bytes.length);
  const dir=path.join(ctx.root,'check');
  await unpack(ctx.file,password,dir);
  assert.deepEqual(await fs.readFile(path.join(dir,'files/0/à.dat')),bytes);
  assert((await fs.stat(path.join(dir,'files/0/empty'))).isDirectory());
});
test('Authenticated archive rejects wrong password, edits, truncation and trailing data',async t=>{
  const {root,file}=await fixture(t);
  await pack(file,password,{roots:[root],name:'private-name'},[{meta:{type:'dir',root:0,rel:'private-dir'}}]);
  const data=await fs.readFile(file);
  assert(!data.includes('private-name'));
  await assert.rejects(unpack(file,'wrong-password'));
  const forged=Buffer.from(data); forged[55]^=7;
  for (const value of [forged,data.subarray(0,-1),Buffer.concat([data,Buffer.from('x')])]) {
    await fs.writeFile(file,value);
    await assert.rejects(unpack(file,password));
  }
});
test('malformed paths cannot escape staging even in authenticated archives',async t=>{
  const {root,file}=await fixture(t);
  await pack(file,password,{roots:[root],name:'test'},[{meta:{type:'dir',root:0,rel:'../escape'}}]);
  await assert.rejects(unpack(file,password,path.join(root,'stage')));
});
test('preview is bound to the exact archive and existing folders cannot be replaced',async t=>{
  const ctx=await fixture(t);
  await pack(ctx.file,password,{roots:[ctx.folder],name:'sample',files:true},[{meta:{type:'dir',root:0,rel:'empty'}}]);
  const input={action:'import',file:ctx.file,password,files:true,destination:ctx.folder};
  await assert.rejects(transfer(ctx,input),/cambiato/);
  const {digest}=await transfer(ctx,{...input,action:'preview'});
  await assert.rejects(transfer(ctx,{...input,digest}),/presente/);
  assert.deepEqual(await fs.readdir(ctx.folder),[]);
});
test('an open Desktop blocks writes without stopping it',async t=>{
  const ctx=await fixture(t);
  const service=transferService({desktopHome:ctx.home,exclusive:(_,fn)=>fn(),discover:async()=>({appRunning:true})},ctx.root);
  await assert.rejects(service({action:'import'}),/Chiudi Codex/);
  await assert.rejects(service({action:'undo'}),/Chiudi Codex/);
});
