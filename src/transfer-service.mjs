import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

export function transferService(hub,root) {
  let running = false;
  return async input => {
    if (running) throw Error('Transfer è già in corso.');
    const write = ['import','undo'].includes(input.action);
    if (write && (hub.busy || hub.login?.status === 'pending' || hub.continuity?.owned.size)) throw Error('Attendi il completamento delle attività in corso.');
    running = true;
    const run = async () => {
      if (input.action === 'picker') {
        const exe = path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
        const script = fileURLToPath(new URL('../scripts/TransferDialog.ps1',import.meta.url));
        const args = ['-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',script,'-Mode',input.open?'open':'save'];
        const {stdout} = await promisify(execFile)(exe,args,{windowsHide:true,timeout:300000});
        return {file:stdout.trim()};
      }
      const context = {home:hub.desktopHome,root};
      if (write) {
        const runtime = await hub.discover();
        if (runtime.appRunning !== false) throw Error('Chiudi Codex Desktop prima di modificare il catalogo. MultiCodex resterà aperto.');
        context.cli = hub.runtime?.cliPath || runtime.cliPath;
        if (!context.cli) throw Error('Motore Codex non disponibile.');
      }
      return new Promise((resolve,reject) => {
        const worker = new Worker(new URL('./transfer-worker.mjs',import.meta.url),{workerData:{context,input}});
        worker.once('message',m=>m.error ? reject(Error(m.error)) : resolve(m.result));
        worker.once('error',()=>reject(Error('Transfer interrotto. Verifica il registro delle importazioni.')));
        worker.once('exit',()=>reject(Error('Processo Transfer terminato.')));
      });
    };
    try { return await (write ? hub.exclusive('MultiCodex Transfer',run) : run()); }
    finally { running=false; }
  };
}
