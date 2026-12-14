export function initTransfer({api}) {
  const el = key => document.getElementById('tr-'+key);
  let importing = false, preview, selected, busy = false, projects = [], revision = 0;
  const call = (action,args={}) => api('transfer',{action,...args});
  const status = (text,error=false) => {
    el('status').textContent = text;
    el('status').classList.toggle('tr-error',error);
  };
  const bytes = size => size < 10486 ? Math.ceil(size/1024)+' KB' : (size / 1048576).toLocaleString('it-IT',{maximumFractionDigits:2})+' MB';
  const boxes = () => [...el('chats').querySelectorAll('input:not(:disabled)')];
  function counts() {
    const all = boxes(), n = all.filter(t=>t.checked).length;
    el('all').checked = n > 0 && n === all.length;
    el('all').indeterminate = n > 0 && n !== all.length;
    el('all-label').hidden = !all.length;
    el('title').textContent = importing && !preview ? 'Anteprima' : 'Conversazioni · '+n+' selezionate';
  }
  function draw() {
    const project = projects.find(p=>p.id===el('project').value);
    const data = importing ? preview : project;
    el('target').hidden = !preview;
    el('options').hidden = el('mode').value === 'chat';
    el('go').textContent = !importing ? 'Esporta archivio' : preview ? 'Importa in Codex' : 'Verifica archivio';
    el('info').textContent = importing ? (preview ?
      preview.name+' · '+preview.files+' file · '+bytes(preview.bytes)+' · '+preview.roots.length+' cartelle' :
      'Verifica integrità e password per scegliere le chat e la cartella di destinazione.') :
      project?.roots.join(' · ') || 'Nessun progetto disponibile.';
    const chats = !importing && el('mode').value === 'files' ? [] : data?.chats || [];
    el('chats').replaceChildren();
    for (const t of chats) {
      const row=document.createElement('label'), box=document.createElement('input');
      box.type='checkbox'; box.value=t.id; box.disabled=!!t.duplicate; box.checked=!box.disabled;
      const tags=[t.duplicate?'già presente':'', t.archived?'archiviata':'', t.mode==='text'?'solo testo':t.mode==='native'?'nativa':''].filter(Boolean);
      row.append(box,document.createTextNode(t.title+(tags.length?' · '+tags.join(' · '):'')));
      el('chats').append(row);
    }
    el('note').textContent = importing ?
      'Le chat già presenti vengono ignorate. Le archiviate importate tornano visibili. Il recupero testuale non include strumenti e allegati. Per importare chiudi Codex Desktop e riaprilo al termine.' :
      'Le chat principali includono le archiviate. Se manca la sessione originale, Transfer recupera il testo disponibile. Termina i prompt prima di esportare.';
    counts();
  }
  function mode(value) {
    importing=value; preview=null;
    el('source').hidden=value; el('confirm-label').hidden=value;
    el('out').setAttribute('aria-pressed',String(!value));
    el('in').setAttribute('aria-pressed',String(value));
    el('path-label').textContent=value?'Percorso del file .mcodex':'Salva archivio in';
    el('hint').textContent=value?'Incolla il percorso completo del file, senza virgolette.':'Usa un nuovo nome fuori dal progetto. Conserva la password separatamente, non è recuperabile.';
    for(const k of ['pass','confirm','path','dir']) el(k).value='';
    el('trust').checked=false;
    status('');draw();
  }
  async function load() {
    const seq=++revision;
    const data=await call('catalog');
    if(seq!==revision) return;
    projects=data.projects;
    const previous=selected || el('project').value, existing=el('existing').value;
    selected=null;
    const opts=()=>projects.map(p=>new Option(p.name+' · '+p.roots[0],p.id));
    el('project').replaceChildren(...opts());
    if(projects.some(p=>p.id===previous)) el('project').value=previous;
    el('existing').replaceChildren(new Option('Nuova cartella',''),...opts());
    if(projects.some(p=>p.id===existing)) el('existing').value=existing;
    el('log').replaceChildren();
    for(const item of data.imports.sort((a,b)=>b.at.localeCompare(a.at))) {
      const row=document.createElement('div'), button=document.createElement('button');
      button.type='button';button.className='button secondary';button.textContent='Annulla importazione';
      button.onclick=()=> {
        if(busy || !confirm('Rimuovere le chat importate di '+item.name+' e conservare i file in una cartella di recupero?')) return;
        perform(async()=>{
          const result=await call('undo',{id:item.id});
          status('Importazione annullata.'+(result.recovery?' File conservati in '+result.recovery:''));
          await load();
        });
      };
      row.append(document.createTextNode(item.name+' · '+new Date(item.at).toLocaleString('it-IT')+(item.complete?'':' · incompleta')),button);
      const backup=document.createElement('small');
      backup.textContent='Copia cifrata · '+item.backup;
      row.append(backup);
      el('log').append(row);
    }
    if(!data.imports.length) el('log').textContent='Nessuna importazione.';
    draw();
  }
  async function perform(fn) {
    if(busy) return;
    busy=true; el('fields').disabled=true; status('Operazione in corso. Lascia aperta questa finestra.');
    try { await fn(); } catch(e) {status(e.message,true);}
    finally {busy=false;el('fields').disabled=false;}
  }
  el('browse').onclick=()=>perform(async()=>{
    const result=await call('picker',{open:importing});
    if(result.file) {
      el('path').value=result.file;
      el('path').oninput();
    }
    status('');
  });
  el('out').onclick=()=>mode(false);
  el('in').onclick=()=>mode(true);
  el('project').onchange=el('mode').onchange=draw;
  el('all').onchange=()=>{ for(const b of boxes()) b.checked=el('all').checked;counts(); };
  el('chats').onchange=counts;
  el('existing').onchange=()=>{
    el('dir-label').hidden=!!el('existing').value;
    el('files-label').hidden=!!el('existing').value || !preview?.files;
  };
  el('pass').oninput=el('path').oninput=()=>{
    if(preview) {preview=null; el('trust').checked=false;draw();}
  };
  el('form').onsubmit=e=>{
    e.preventDefault();
    const base={file:el('path').value.trim().replace(/^"|"$/g,''),password:el('pass').value};
    const chats=boxes().filter(b=>b.checked).map(b=>b.value);
    perform(async()=>{
      if(!importing) {
        if(base.password!==el('confirm').value) throw Error('Le password non coincidono.');
        const files=el('mode').value!=='chat';
        const r=await call('export',{...base,project:el('project').value,chats,files,git:el('git').checked,
          dependencies:el('deps').checked,secrets:el('secrets').checked});
        status('Archivio salvato in '+r.file+' · '+bytes(r.size)+' · '+r.files+' file · '+r.native+' chat native · '+r.text+' solo testo · '+r.skipped+' elementi esclusi.');
      } else if(!preview) {
        preview=await call('preview',base);
        el('files').checked=!!preview.files;el('existing').value='';el('existing').onchange();
        draw();status('Archivio verificato. Controlla la selezione prima di importare.');
        return;
      } else {
        if(!el('trust').checked) throw Error('Conferma la provenienza dell’archivio.');
        const existing=el('existing').value;
        const r=await call('import',{...base,digest:preview.digest,existing,destination:el('dir').value.trim(),
          files:!existing && el('files').checked,chats});
        preview=null;el('trust').checked=false;
        status('Importazione completata in '+r.folder+'. Chat verificate in Codex: '+r.chats+'. Ora puoi riaprire Codex.');
        await load();
      }
      el('pass').value=el('confirm').value='';
    });
  };
  mode(false);
  return {select(id){if(!busy){mode(false);selected=id;}},show(visible){
    if(!visible && !busy) {
      el('pass').value=el('confirm').value='';
      preview=null;el('trust').checked=false;
    }
    if(visible && !busy) load().catch(e=>status(e.message,true));
  }};
}
