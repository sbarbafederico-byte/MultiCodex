# MultiCodex

Hub locale per Windows per gestire più account ChatGPT usati nell’app Codex. Nessun limite al numero di account configurabili. Interfaccia italiana, senza dipendenze npm.

## Come iniziare

1. Apri **MultiCodex** dal collegamento sul desktop. L’account attualmente salvato in Codex viene importato al primo avvio.
2. Premi **Aggiungi account**. Puoi inserire un’etichetta e una **email GamsGo**: quest’ultima è un promemoria separato dall’email ChatGPT.
3. Nella finestra browser dedicata, effettua personalmente l’accesso con l’account da aggiungere e completa le eventuali verifiche. La finestra usa un profilo separato dal browser abituale. Dopo il successo puoi chiuderla.
4. Torna all’hub: l’account viene aggiunto automaticamente e vengono letti i dati di utilizzo. Ripeti per il terzo account o per quelli futuri.
5. Quando Codex ha terminato le attività, premi **Usa questo account**. L’hub verifica l’accesso, salva la sessione precedente, riavvia Codex e installa quella selezionata. Al primo cambio reale controlla **nome ed email nel profilo dell’app Codex**.

Non occorre modificare script per aggiungere altri account. **Modifica** cambia etichetta ed email GamsGo, **Ricollega** rinnova un accesso, **Rimuovi** elimina solo il riferimento nell’hub. Il nome e l’email ChatGPT sono letti dall’account; quando il nome non è disponibile l’hub lo segnala e puoi scegliere un’etichetta.

## Dati mostrati

- Nome e email ChatGPT, etichetta personale, email GamsGo separata, piano e account attivo rilevato.
- Percentuale rimasta nelle finestre di 5 ore e settimanale, data/ora del ripristino e tempo mancante. Le etichette dipendono dalla durata restituita dal servizio.
- Numero di banked reset e dettaglio delle scadenze disponibile. Un dato mancante non viene mostrato come zero. Il conteggio restituito dal servizio prevale sul numero delle scadenze elencate.
- Ora dell’ultimo aggiornamento riuscito. I dati vengono richiesti all’avvio dell’hub, dopo un accesso e tramite **Aggiorna**; in modalità automatica vengono inoltre applicati gli intervalli salvati nelle Impostazioni. La lettura ordinaria della schermata consulta lo stato locale.

## Impostazioni e nomi

### Continuità dei prompt

**Cambio account** è una preferenza separata dall’aggiornamento dei dati. Il valore iniziale è **Manuale**: «Usa questo account» salva i riferimenti delle attività attive, riavvia Codex e tenta di continuarle nelle conversazioni originali. Selezionare l’account già attivo apre soltanto Codex.

Con **Automatico**, il servizio controlla le attività locali ogni 10 secondi e legge i limiti dell’account attivo secondo l’intervallo configurato (60 secondi iniziali), anche con aggiornamento dati manuale e finestra dell’hub chiusa. Quando una quota verificata delle 5 ore o settimanale raggiunge o scende sotto la soglia impostata (0–99%, inizialmente 0%), aggiorna gli altri account e sceglie fra quelli con entrambe le disponibilità verificate sopra la soglia. Dati mancanti, più vecchi di due minuti, reset già trascorsi e accessi non validi escludono il candidato. Il servizio deve essere in esecuzione tramite il collegamento desktop indipendente.

In Impostazioni puoi scegliere **Più disponibilità nelle 5 ore**, **Più disponibilità settimanale**, **In ordine di aggiunta** o **Ordine personalizzato** tramite frecce su/giù. I due ordini ruotano a partire dall’account attivo, saltano gli account non utilizzabili e ripartono dal primo dopo l’ultimo. In caso di pari quota prevale l’ordine di aggiunta. Gli account nuovi vengono aggiunti in fondo all’ordine personalizzato. Se non ci sono candidati, viene mostrato uno stato di attesa; la selezione viene ritentata al massimo una volta al minuto.

La continuità usa `thread/resume` e un nuovo `turn/start` del motore installato, con lo stesso ID della conversazione e un messaggio di continuazione. Non ricomincia il prompt da zero e non riproduce automaticamente turni completati, annullamenti dell’utente o errori generici. La Home riconosce anche i turni continuati dal servizio. Le richieste di interazione e gli strumenti disponibili soltanto nel client desktop possono richiedere di aprire la conversazione in Codex: vengono segnalati nel banner globale.

Prima dell’invio viene salvato un registro cifrato. Dopo un arresto o una risposta persa, una continuazione dall’esito incerto non viene reinviata automaticamente. Controlla la singola conversazione e seleziona **Ho verificato questa chat** per chiudere il suo avviso senza reinviare prompt. Le altre conversazioni possono proseguire anche se una ripresa richiede verifica. Il recupero dell’account precedente resta disponibile separatamente in caso di cambio fallito.

Il flusso è coperto da test con motore e cambio simulati. La ripresa completa fra due account reali, inclusa la disponibilità degli strumenti del desktop, richiede ancora una verifica nell’installazione reale. Protocollo di riferimento: [Codex App Server](https://learn.chatgpt.com/docs/app-server).

In **Impostazioni → Prossimo account** l’anteprima segue le modifiche a strategia, ordine e soglia anche prima del salvataggio. Mostra le quote residue e la data della lettura. Usa **Aggiorna quote** per ottenere dati recenti. Al cambio effettivo il servizio ricontrolla la disponibilità.

Gli **Avvisi di disponibilità** sono facoltativi e inizialmente disattivati. La soglia di avviso (10% iniziale) è indipendente dalla soglia di cambio. Con gli avvisi attivi, l’hub controlla la quota dell’account in uso all’intervallo impostato anche a finestra chiusa. Quando una quota raggiunge la soglia o scende sotto, compare un avviso nell’hub e viene richiesta una notifica Windows. Ogni quota genera un nuovo avviso dopo il reset o dopo essere risalita sopra la soglia.

La voce **Impostazioni** nel menu permette di scegliere **Manuale** (predefinito) o **Automatico**. In automatico, gli intervalli iniziali sono **60 secondi per l’account attivo** e **5 minuti per ciascun account inattivo**. Entrambi sono modificabili e vengono salvati nell’archivio cifrato. I pulsanti manuali restano disponibili. L’aggiornamento automatico richiede una finestra dell’hub visibile, si sospende durante login e cambio account, non sovrappone le richieste e aumenta l’attesa dopo un errore. Dopo la chiusura anomala di una finestra, la sua presenza scade entro 20 secondi. Un’operazione già in corso può completarsi dopo che la finestra viene nascosta.

Ogni scheda distingue **Nome profilo**, **Username**, **Nome accesso** ed **Email account**. Nome profilo e username sono letti dal servizio di profilo usato dal client Codex installato (`/backend-api/wham/profiles/me`); il nome accesso proviene dalle credenziali OAuth e può essere diverso. Il servizio di profilo è un’interfaccia interna: se cambia o non risponde, la lettura dei limiti continua a funzionare e i nomi precedenti vengono mantenuti. Un aggiornamento manuale rilegge anche il profilo; in automatico il profilo ha una cache di 15 minuti, separata dagli intervalli dei limiti. Etichetta ed email GamsGo rimangono campi indipendenti modificabili dall’utente.

Date e orari sono mostrati nel fuso **Europe/Rome**. I reset non vengono consumati dall’hub. Un reset già trascorso viene segnalato come in attesa di aggiornamento; non si inventano nuove percentuali.

## Progetti e conversazioni

La voce **Progetti** mostra i progetti locali collegati all’app Codex. Puoi cercarli per nome o percorso e ordinarli come in Codex, per nome, ultima attività, dimensione o prompt registrati. **Dettagli** apre le cartelle associate, i percorsi dei dati Codex e delle conversazioni, le attività, la reportistica del disco, lo stato Git e l’elenco delle conversazioni. Ogni conversazione espone i propri percorsi, compresi i database condivisi e gli eventuali file non più presenti. Cliccando una conversazione puoi leggere i prompt e le risposte, comprese le note di avanzamento, e caricare i messaggi precedenti. Non vengono mostrati ragionamenti interni o output degli strumenti.

La lettura usa esclusivamente i cataloghi locali di Codex (`.codex-global-state.json`, `state_5.sqlite`, `thread_history_1.sqlite` e i cataloghi precedenti, quando presenti). I database SQLite sono aperti **in sola lettura**; come ripiego si leggono i file delle conversazioni locali. Non si avviano motori Codex, non si effettuano accessi agli account e non si interrogano servizi remoti per questa sezione. I dati riguardano i progetti e le conversazioni conservati nel profilo locale, indipendentemente dall’account attivo nell’hub; non sono un inventario delle chat cloud di tutti gli account.

I progetti migrati vengono unificati per percorso e le conversazioni assegnate tramite il progetto salvato o la cartella di lavoro più specifica. Le conversazioni dei sottoagenti sono conteggiate separatamente e non aumentano il numero dei tuoi prompt. I conteggi comprendono le conversazioni archiviate. Cronologie assenti o non leggibili sono segnalate: un conteggio parziale non viene presentato come completo. Le modifiche della conversazione in corso compaiono dopo che Codex le ha salvate e dopo **Aggiorna progetti**.

La prima apertura della sezione avvia una scansione in background; i successivi aggiornamenti si richiedono con **Aggiorna progetti**. Le impostazioni di aggiornamento degli account non si applicano ai progetti. Il catalogo e i risultati restano nella memoria dell’hub; nessuna copia delle conversazioni viene scritta nella cartella del repository.

**File progetto** è la dimensione logica dei file: include file nascosti, `.git`, dipendenze e output generati. Il dettaglio separa queste categorie e mostra tipi di file e file più grandi. I percorsi sovrapposti nello stesso progetto vengono deduplicati; lo spazio complessivo è la somma dei progetti e può contare più volte cartelle condivise tra progetti diversi. Non si seguono link simbolici o junction. Ogni scansione è limitata a circa 250.000 file, 2 minuti e 64 livelli di profondità per progetto; accessi negati e limiti producono risultati dichiaratamente parziali. Una cartella non trovata mantiene la propria scheda con spazio non disponibile.

**Prima attività** usa il timestamp del primo messaggio utente disponibile nella cronologia, escludendo i sottoagenti. Se non è disponibile alcun timestamp di prompt, usa la data di aggiunta del progetto a Codex. **Ultima attività** considera i messaggi e gli aggiornamenti delle conversazioni. Le date di creazione della cartella e di aggiunta a Codex non vengono mostrate come campi separati. I token sono il contatore storico locale di Codex, non la percentuale di quota residua. Il tempo di elaborazione è la somma delle durate dei turni registrati, non il tempo totale trascorso a lavorare. Lo stato Git è letto con i lock opzionali disabilitati e confrontato solo con i riferimenti già presenti sul PC: nessun fetch, commit o push. Gli indirizzi dei remoti vengono ripuliti da credenziali e parametri prima di essere mostrati. Il formato dei cataloghi Codex è interno e può cambiare con gli aggiornamenti dell’app.

**Dati Codex** riporta separatamente conversazioni, log e altri dati attribuibili al progetto (inclusi sottoagenti). I file delle sessioni, gli archivi compressi, gli artefatti e le cartelle identificate tramite gli ID delle conversazioni o del progetto vengono pesati senza aprirne il contenuto. Sono inclusi anche `.codex`, `AGENTS.md` e `AGENTS.override.md` nella cartella del progetto, quando presenti; questi file sono già compresi nel peso dei file del progetto, quindi i due totali non vanno sommati.

Per i database di cronologia, log, stato, memorie e cataloghi viene misurato il contenuto logico delle righe associate tramite gli ID del progetto e delle conversazioni. Il totale dei dati Codex è **indicativo**: somma file dedicati e payload logico delle righe, senza pretendere una suddivisione fisica di pagine SQLite, indici, spazio libero o WAL. I percorsi dei database e dei relativi WAL/SHM mostrano anche la dimensione dell’intero archivio condiviso, che non viene attribuita per intero a ciascun progetto. Preferenze globali, cache e log senza un collegamento certo restano riferimenti condivisi o non attribuiti. Tutte le letture rimangono locali e in sola lettura.

## Stato della prima versione

Verificati sull’installazione locale: individuazione del motore Codex, importazione del primo account, lettura reale dei due limiti e dei banked reset, crittografia Windows, avvio del collegamento e apertura della finestra. La lettura ha lasciato invariato il file di autenticazione usato dall’app.

I test automatici coprono cambio e recupero con un motore simulato, compilazione dei componenti Windows e terminazione reale di un processo di prova. **Il cambio manuale tra account reali è stato confermato funzionante dall’utente nella versione 0.5.5.** La ripresa automatica completa dei prompt resta da verificare nell’uso reale. L’indicatore “attivo” è ricavato dalle credenziali locali: dopo il primo cambio va confrontato con il profilo visibile in Codex. La verifica visiva automatica della finestra è stata bloccata dal controllo URL di Computer Use.

La versione 0.1.2 avvia il pacchetto Microsoft Store tramite `IApplicationActivationManager`, anziché eseguire direttamente il file in WindowsApps (che su questa installazione restituisce Accesso negato). L’attivazione Windows è stata provata realmente con esito positivo mentre l’app era aperta. Prima di chiudere Codex, il cambio verifica questa attivazione; dopo l’avvio attende finestra e motore, con un limite di tentativi. In caso di errore distingue il punto di guasto e verifica il recupero prima di dichiararlo riuscito.

L’hub riutilizza la cartella Codex esistente e non modifica il programma installato. La continuità di funzioni cloud e collegamenti ad altri servizi può dipendere dall’account scelto. La chiusura interrompe il turno corrente; la continuità tenta di proseguire con un nuovo turno nella stessa conversazione.

## Installazione e avvio

Richiede Windows, l’app Codex installata, **Node.js 22.13+** (anche quello già fornito dal runtime locale Codex) e Edge o Chrome. Non richiede API key né pacchetti npm.

Per ricreare il collegamento, esegui `Installa-Collegamento.ps1` con Windows PowerShell. Il collegamento avvia `Avvia-MultiCodex.ps1`. Non spostare questa cartella senza ricreare il collegamento.

L’hub è una finestra locale del browser in modalità applicazione. Il processo locale resta disponibile dopo la chiusura della finestra, così il collegamento riapre la stessa istanza. Il collegamento registra una task Windows denominata `MultiCodexHub-<SID utente>` e la avvia su richiesta con l’utente già connesso e privilegi normali: non salva password e non ha trigger periodici né di avvio automatico. Questo avvio separato impedisce alla chiusura di Codex di terminare anche il processo che deve riaprirlo. Dopo un riavvio del computer, il collegamento riavvia anche il processo locale.

La versione 0.1.3 verifica anche l’albero dei processi prima del cambio: se l’hub dipende ancora da Codex, rifiuta di chiuderlo. La chiusura forza soltanto il processo desktop verificato, senza terminare ricorsivamente tutto l’albero. `switch-status.json` conserva la fase raggiunta dal cambio; i file `hub-output.log` e `hub-errors.log` permettono di diagnosticare l’avvio del processo indipendente.

## Dati locali e recupero

La versione 0.5.1 invia la richiesta Windows di chiusura senza attendere una risposta sincrona dalla finestra Codex, limita le interrogazioni dei processi e concede fino a 60 secondi alle operazioni Windows. I timeout indicano la specifica operazione. Anche una chiusura scaduta attiva il tentativo di riapertura dell’account precedente. All’avvio un vecchio errore nella fase di chiusura viene risolto solo se l’identità precedente e il desktop pronto sono confermati.

La versione 0.5.2 verifica l’account prima del cambio con `account/read` senza rinnovo forzato e con una richiesta remota dei limiti. Sull’installazione locale il rinnovo forzato restituiva un account vuoto anche per sessioni che riuscivano ancora a leggere i limiti. La verifica ordinaria è stata provata con successo sui due account inattivi. I rinnovi necessari effettuati dal motore durante le richieste restano salvati nell’archivio. Errori di rete, timeout e salvataggio non vengono più dichiarati accessi non validi; «Ricollega» è richiesto solo per errori di autenticazione riconosciuti. Un errore prima del cambio viene segnalato come cambio non avviato e non propone un recupero inesistente.

La versione 0.5.3 separa la lettura dei turni necessaria al cambio dalla Home: legge soltanto gli ID e gli stati nei tre cataloghi locali, senza scansione di progetti, messaggi e file di sessione. I sottoagenti e i vecchi turni aperti vengono esclusi. Ogni lettura usa un worker dedicato, con scadenza di 30 secondi e richieste simultanee condivise; dopo un errore il tentativo successivo usa un worker nuovo. Le opzioni di avvio del processo principale non vengono ereditate dai lettori. Un catalogo non accessibile rimane un errore esplicito, anziché essere interpretato come assenza di attività.

La versione 0.5.4 corregge una riga di diagnostica PowerShell inserita nel blocco C# di chiusura. I test Windows compilano entrambi i blocchi C# di produzione ed eseguono `StopApp` con un percorso senza processi associati. Il recupero di una chiusura fallita elimina un checkpoint mai inviato soltanto quando una lettura aggiornata conferma che le sue conversazioni sono già attive o terminate normalmente; gli invii dall’esito incerto vengono conservati.

La versione 0.5.5 attende l’uscita effettiva dei processi anziché controllare una sola volta dopo 700 ms. Dopo la richiesta di chiusura aggiorna l’elenco dei processi desktop, gestisce eventuali PID sostitutivi, riconferma il percorso prima della terminazione forzata e richiede un secondo senza processi prima di proseguire. La fase forzata ha una scadenza di 18 secondi. Non termina ricorsivamente l’albero dei processi. I test includono PID sostitutivi, processi che resistono alla chiusura e la terminazione reale di un processo di prova.

La versione 0.5.6 evita di riapplicare i permessi della cartella dati quando sono già esattamente quelli richiesti: la riscrittura delle ACL ereditabili poteva attraversare i profili browser e scadere. Le letture degli account inattivi non riscrivono l’archivio cifrato se le credenziali non sono cambiate; i rinnovi e i salvataggi precedentemente falliti continuano a essere salvati e recuperabili. Gli errori distinguono salvataggio locale, operazioni Windows, avvio/chiusura del motore e timeout delle richieste. Gli ultimi limiti validi restano visibili in caso di errore.

La versione 0.5.7 sostituisce WMI/CIM nelle operazioni di rilevamento, controllo del processo indipendente e chiusura con uno snapshot nativo Windows. Legge PID, parentela e percorso eseguibile senza consultare righe di comando; distingue il processo desktop dai renderer tramite la parentela. Il rilevamento ha un limite di 15 secondi, riprova gli errori transitori durante l’avvio entro 90 secondi complessivi e non annulla il cambio al primo timeout. All’avvio riconosce anche un recupero già avvenuto quando desktop, motore e credenziali dell’account precedente sono nuovamente presenti; mantiene i checkpoint di invio dall’esito incerto. Riferimenti Windows: [snapshot dei processi](https://learn.microsoft.com/en-us/windows/win32/toolhelp/taking-a-snapshot-and-viewing-processes), [percorso eseguibile](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-queryfullprocessimagenamew).

La versione 0.5.8 ritenta una volta il rilevamento anche durante l'avvio dell'hub e prima di cambiare o ripristinare account. Ogni tentativo usa un nuovo processo Windows; due errori consecutivi prima del cambio lasciano desktop e credenziali intatti. Il timeout distingue compilazione del lettore, snapshot dei processi, selezione desktop, ricerca installazione e verifica finestra. Nei controlli locali ripetuti il timeout intermittente non è stato riprodotto: questi dettagli servono a identificare la fase se ricompare, senza aumentare la scadenza di 15 secondi.

La versione 0.5.9 verifica i checkpoint di ripresa all'avvio e prima di un nuovo cambio. Consulta l'ultimo turno delle sole conversazioni coinvolte anche se è terminato da oltre due minuti. Un turno successivo confermato o un turno mai reinviato già concluso sblocca il vecchio checkpoint senza inviare altri prompt. Gli invii dall'esito incerto restano bloccati in assenza di prove successive, così come i checkpoint con cronologia non disponibile o non aggiornata.

Archivio in `%LOCALAPPDATA%\MultiCodex`:

- `accounts.dpapi`: account, sessioni, email GamsGo e ultimi dati, cifrati con **Windows DPAPI CurrentUser**; `accounts.dpapi.bak` conserva la versione precedente cifrata.
- `work`: cartelle temporanee con permessi riservati all’utente. Le credenziali necessarie al motore Codex sono presenti in chiaro solo durante le operazioni; le sessioni aggiornate vengono ricifrate e le cartelle eliminate. In caso di arresto anomalo l’hub recupera eventuali token aggiornati prima della pulizia.
- `browser`: profili browser dedicati agli accessi; `hub-browser`: profilo della finestra dell’hub.
- `runtime.json`: riferimento al server locale e segreto per accedere all’hub, protetti dai permessi della cartella.
- `endpoint.json`: indirizzo e segreto stabili dell’hub, mantenuti anche dopo il riavvio del servizio per non scollegare le finestre già aperte.

Per l’account attivo, la reportistica non usa il refresh token: il rinnovo resta di competenza del Codex aperto. Per quelli inattivi, le credenziali rinnovate dal motore vengono salvate nell’archivio. Non si esegue `codex logout` durante i cambi.

Se un cambio viene interrotto, l’archivio conserva un salvataggio cifrato dell’account precedente e l’hub offre **Ripristina account precedente**. Il pulsante riavvia Codex. Non cancellare la cartella dati per risolvere un errore di accesso: prima prova **Ricollega**.

Il server ascolta solo su `127.0.0.1`, richiede un segreto casuale per le operazioni, verifica Host/Origin e non invia credenziali alla pagina. Nessun servizio di hosting o cloud aggiuntivo. I dati degli account vengono naturalmente richiesti ai servizi Codex/OpenAI.

## Sviluppo

```powershell
node --test
node src/server.mjs
```

L’avvio diretto con Node è utile per lo sviluppo e la reportistica. Per un cambio reale usa il collegamento desktop, che avvia l’host indipendente tramite Windows.

`src/rpc.mjs` implementa il protocollo JSON-RPC del motore installato. `src/hub.mjs` gestisce profili, accessi, limiti e cambio con recupero. `src/vault.mjs` gestisce l’archivio. `scripts/windows.ps1` integra DPAPI, rilevamento installazione, browser e riavvio dell’app. `public` contiene l’interfaccia.

Riferimenti: [Autenticazione Codex](https://learn.chatgpt.com/docs/auth), [App-server e limiti](https://learn.chatgpt.com/docs/app-server).

L’etichetta iniziale segue il nome profilo. Da Modifica puoi impostare un titolo personalizzato; lasciando il campo vuoto si torna al nome profilo automatico. La riga Email GamsGo compare immediatamente dopo Email account, con lo stesso stile, soltanto se compilata. I valori preesistenti del campo personale vengono conservati.

## Home e attività in corso

**Home** mostra i prompt principali in corso confermati dal catalogo dei turni attivi dell’app Codex, con progetto, testo, durata e aggiornamenti pubblici/risposte già salvati da Codex. I contenuti di reasoning interno e gli output degli strumenti non sono esposti. I turni che risultano aperti soltanto nella cronologia sono separati come stato da verificare; non sono dichiarati in esecuzione. Gli ultimi cinque turni terminati comprendono quelli completati, interrotti o con errore, escludendo i sottoagenti.

La lettura della Home è locale e in sola lettura, in un worker separato dal server HTTP. Il browser la richiede ogni due secondi mentre la Home è visibile. La freschezza effettiva dipende dai salvataggi di Codex, dalla lettura degli archivi e dalla durata del turno. La Home non avvia modelli né sessioni Codex per monitorare i prompt. Il riepilogo account mostra soltanto nome, account attivo, quote residue delle cinque ore e settimanali e data dei limiti: segue le impostazioni di aggiornamento degli account, con un pulsante manuale separato.

La percentuale del singolo prompt non è esposta direttamente da Codex. La Home mostra la **variazione osservata in punti percentuali** dei limiti di sessione fra il primo e l’ultimo campione disponibile nello stesso turno: è una misura indicativa che può includere attività parallele dell’account e non comprende la parte anteriore al primo campione. Non vengono convertiti token in percentuali. Un solo campione, un reset, una diminuzione dell’utilizzo o una finestra assente producono «Non misurabile», mai uno zero inventato. Un riavvio rilegge i campioni dal file di sessione, con lettura iniziale limitata a 16 MiB; se l’inizio del turno non è disponibile non viene attribuito un consumo.

## MultiCodex Transfer · 0.9.0

1. Sul PC di origine termina le attività. Apri **Progetti → Esporta** oppure **Transfer**. Seleziona il progetto, i file e le conversazioni principali da includere. **Sfoglia** permette di scegliere un nuovo archivio locale `.mcodex` fuori dalla cartella del progetto.
2. Scegli una password di almeno 10 caratteri. Conservala separatamente. L’archivio usa compressione gzip, scrypt e AES-256-GCM a blocchi autenticati. MultiCodex non salva la password. La dimensione massima dei dati non compressi è 100 GiB con 250.000 elementi.
3. Trasferisci l’archivio sul secondo PC con Codex installato e configurato. Apri **Transfer → Importa**, verifica l’archivio e controlla i contenuti. Scegli una cartella nuova in una directory esistente oppure associa le sole chat a un progetto esistente con lo stesso numero di cartelle. Più radici vengono ricreate in sottocartelle numerate.
4. Chiudi Codex Desktop e lascia attivo MultiCodex. Importa solo archivi fidati. Riapri Codex dopo il messaggio di completamento. Le sessioni archiviate selezionate vengono importate come attive. I duplicati sono identificati dall’ID e vengono saltati anche se sono più recenti.
5. Il registro conserva una copia cifrata dell’archivio completo sotto `%LOCALAPPDATA%\MultiCodex\transfer`. **Annulla importazione** rimuove le chat inserite, il progetto creato e la copia di sicurezza. La cartella nuova viene rinominata per il recupero. Se le chat sono state modificate, l’annullamento si blocca. Conserva l’originale.

Le opzioni Git, dipendenze e file sensibili sono disattivate inizialmente. I filtri per nome non rilevano ogni segreto, in particolare nelle conversazioni, nella cronologia Git e nel codice. I collegamenti simbolici, le cartelle .codex e .ssh, auth.json e gli archivi .mcodex sono esclusi. La cifratura protegge l’archivio, non garantisce l’affidabilità del contenuto. Non vengono migrati gli accessi di MultiCodex.

**Compatibilità.** Per le chat native Transfer adatta i percorsi della sessione e conserva il testo storico, che può contenere percorsi ormai superati. Senza il file di sessione, la modalità **solo testo** ricostruisce messaggi utente e assistente disponibili in SQLite. Non ricostruisce lo stato di strumenti, compattazioni, sottoagenti o allegati esterni. Le sessioni richiedono un profilo e un provider compatibili. All’importazione un secondo processo Codex controlla il progetto, l’elenco visibile all’account, la ripresa per ID e la cronologia. La posizione nella sidebar dipende dall’app desktop.

**Verifica isolata.** Esegui `node --test` per i test automatici e `node scripts/verify-transfer.mjs` per la prova di integrazione Windows con il motore Codex nel PATH o in CODEX_APP_RUNTIME_CLI_PATH. La prova usa profili temporanei, un provider HTTP locale e conversazioni sintetiche. Non avvia Codex Desktop.
