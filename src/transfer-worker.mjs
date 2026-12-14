import { parentPort, workerData } from 'node:worker_threads';
import { transfer } from './transfer.mjs';

try {
  parentPort.postMessage({ result:await transfer(workerData.context,workerData.input) });
} catch (error) {
  const messages = {
    ENOENT:'File o cartella non trovati. Verifica i percorsi e la disponibilità di Codex.',
    EEXIST:'Nome già utilizzato. Scegli una nuova destinazione.',
    ENOSPC:'Spazio su disco insufficiente.',
    EPERM:'Accesso negato. Verifica i permessi della cartella.',
    EACCES:'Accesso negato. Verifica i permessi della cartella.',
  };
  parentPort.postMessage({error:messages[error.code] || (error.rpcCode ? 'Codex non ha accettato il trasferimento. Verifica versione, profilo e modello.' :
    error instanceof SyntaxError ? 'Formato della sessione o dell’archivio non valido.' : error.message)});
}
