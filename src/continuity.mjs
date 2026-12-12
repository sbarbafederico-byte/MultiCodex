// Quotas are usable only until their reset; an expired sample is never a new allowance.
function freshSample(account, now) {
  return account?.status === 'ok' && Number.isFinite(Date.parse(account.updatedAt)) &&
    now >= Date.parse(account.updatedAt) && now - Date.parse(account.updatedAt) < 120000;
}
export function freshLimits(account, now = Date.now()) {
  return freshSample(account, now) && ['fiveHour', 'weekly'].every(key => {
      const w = account.limits?.[key];
      return Number.isFinite(w?.remaining) && (!w.resetsAt || w.resetsAt * 1000 > now);
    });
}
export function exhausted(account, now = Date.now(), threshold = 0) {
  return freshSample(account, now) && ['fiveHour', 'weekly'].some(key => {
    const w = account.limits?.[key];
    return Number.isFinite(w?.remaining) && w.remaining <= threshold && (!w.resetsAt || w.resetsAt * 1000 > now);
  });
}
export function selectNextAccount(accounts, activeKey, settings, now = Date.now()) {
  let ordered = [...accounts];
  if (settings.switchStrategy === 'custom') {
    const ids = [...settings.accountOrder, ...accounts.map(a => a.id).filter(id => !settings.accountOrder.includes(id))];
    ordered.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }
  if (['ordered', 'custom'].includes(settings.switchStrategy)) {
    const index = ordered.findIndex(a => a.key === activeKey);
    ordered = [...ordered.slice(index + 1), ...ordered.slice(0, index + 1)];
  }
  const candidates = ordered.filter(a => a.key !== activeKey && a.auth && freshLimits(a, now) && !exhausted(a, now, settings.switchThreshold));
  if (['fiveHour', 'weekly'].includes(settings.switchStrategy)) candidates.sort((a, b) => b.limits[settings.switchStrategy].remaining - a.limits[settings.switchStrategy].remaining);
  return candidates[0] || null;
}

export class Continuity {
  constructor(hub, readActivity) {
    this.hub = hub; this.readActivity = readActivity; this.running = false; this.lastCheck = 0;
    this.connections = new Set(); this.owned = new Map(); this.nextSelectionAt = 0;
  }
  status(status, message) { this.hub.continuityStatus = { status, message }; }
  reviews() {
    const job = this.hub.vault.data.continuity;
    return (job?.tasks || []).filter(t => ['pending', 'submitting', 'error'].includes(t.state))
      .map(t => ({ threadId: t.threadId, originalTurnId: t.originalTurnId, title: t.title,
        state: t.state, createdAt: t.createdAt || job.createdAt }));
  }
  async acknowledge({ threadId, originalTurnId, createdAt }) {
    const vault = this.hub.vault;
    const job = vault.data.continuity;
    const task = job?.tasks.find(t => t.threadId === threadId && t.originalTurnId === originalTurnId &&
      (t.createdAt || job.createdAt) === createdAt && ['pending', 'submitting', 'error'].includes(t.state));
    if (!threadId || !originalTurnId || !task) throw new Error('Verifica già conclusa o cambiata. Aggiorna la pagina.');
    const previous = task.state;
    task.state = 'acknowledged';
    try { await vault.save(); }
    catch (error) { task.state = previous; throw error; }
    if (!this.reviews().length && this.hub.continuityStatus?.status === 'error') this.hub.continuityStatus = null;
    return { ok: true };
  }
  async capture() {
    const activity = await this.readActivity();
    if (activity.error || !activity.updatedAt || Date.now() - Date.parse(activity.updatedAt) > 10000) throw new Error('Attività Codex non verificabile: cambio sospeso.');
    const tasks = new Map(activity.active.map(t => [t.threadId, t]));
    for (const t of this.owned.values()) tasks.set(t.threadId, t);
    const seen = new Set(tasks.keys());
    for (const t of activity.recent) {
      if (seen.has(t.threadId)) continue;
      seen.add(t.threadId);
      if (this.hub.vault.data.continuity?.tasks.some(saved => saved.originalTurnId === t.id)) continue;
      if (['failed', 'interrupted'].includes(t.status) && t.limitReached && Date.now() - Date.parse(t.completedAt || t.startedAt) < 120000) tasks.set(t.threadId, t);
    }
    return [...tasks.values()].map(t => ({ threadId: t.threadId, originalTurnId: t.id, title: t.title, state: 'pending' }));
  }
  async prepare(tasks) {
    await this.reconcile();
    const held = this.reviews();
    const eligible = tasks.filter(task => !held.some(t => t.threadId === task.threadId));
    if (tasks.length && !eligible.length) throw new Error('Verifica la ripresa della conversazione attiva prima di cambiare account.');
    // Keep older reviews across switches. Only newly captured tasks may be sent.
    for (const task of held) if (task.state === 'pending') task.state = 'error';
    const vault = this.hub.vault;
    const previous = vault.data.continuity;
    vault.data.continuity = { tasks: [...held, ...eligible], createdAt: new Date().toISOString() };
    try { await vault.save(); }
    catch (error) { vault.data.continuity = previous; throw error; }
    await this.close();
    if (tasks.length) this.status('running', 'Cambio account e ripresa delle attività in corso…');
    else this.hub.continuityStatus = null;
  }
  async reconcile() {
    const job = this.hub.vault.data.continuity;
    const unresolved = job?.tasks.filter(t => ['pending', 'submitting', 'error'].includes(t.state)) || [];
    if (!unresolved.length) return false;
    const activity = await this.readActivity();
    const age = Date.now() - Date.parse(activity.updatedAt);
    if (activity.error || !Number.isFinite(age) || age < 0 || age > 10000) return false;
    let changed = false;
    for (const task of unresolved) {
      const latest = activity.tracked?.find(t => t.threadId === task.threadId);
      if (!latest) continue;
      if (latest.title) task.title = latest.title;
      const terminal = ['completed', 'cancelled', 'failed', 'interrupted'].includes(latest.status);
      const active = activity.active.some(t => t.threadId === latest.threadId && t.id === latest.id);
      // A later observed turn supersedes the old checkpoint. An uncertain send
      // remains fenced unless that later turn started after checkpoint creation.
      const newer = latest.id !== task.originalTurnId &&
        Date.parse(latest.startedAt) >= Date.parse(task.createdAt || job.createdAt);
      const neverSent = task.state !== 'submitting';
      if ((newer && (terminal || active)) || (neverSent && latest.id === task.originalTurnId &&
          (active || ['completed', 'cancelled'].includes(latest.status)))) {
        task.state = 'superseded'; changed = true;
      }
    }
    if (changed) await this.hub.vault.save();
    if (job.tasks.every(t => !['pending', 'submitting', 'error'].includes(t.state))) {
      this.status('success', 'Ripresa precedente verificata nella cronologia. Il cambio account è disponibile.');
    }
    return changed;
  }
  async resume() {
    const job = this.hub.vault.data.continuity;
    if (!job?.tasks.length) return;
    // Desktop shutdown may have raced with a final response. Do not continue finished work.
    try {
      const activity = await this.readActivity();
      if (activity.error || !activity.updatedAt || Date.now() - Date.parse(activity.updatedAt) > 10000) throw new Error();
      for (const task of job.tasks) {
        const latest = activity.tracked?.find(t => t.threadId === task.threadId);
        if (latest?.title) task.title = latest.title;
        if (task.state === 'pending' && activity.recent.some(t => t.id === task.originalTurnId && ['completed', 'cancelled'].includes(t.status))) task.state = 'skipped';
      }
      await this.hub.vault.save();
    } catch {
      this.status('error', 'Account cambiato; verifica finale delle attività non disponibile. Continua dalle conversazioni in Codex.');
      return;
    }
    if (!job.tasks.some(t => t.state === 'pending')) {
      this.hub.continuityStatus = null;
      return;
    }
    const rpc = new this.hub.Rpc(this.hub.runtime.cliPath, this.hub.desktopHome);
    let starting = true;
    let interactionRequired = false;
    const completed = new Map();
    this.connections.add(rpc);
    rpc.on('disconnected', () => {
      this.connections.delete(rpc);
      for (const [id, task] of this.owned) if (task.owner === rpc) {
        this.owned.delete(id);
        this.status('error', 'Collegamento della ripresa interrotto. Controlla la conversazione in Codex.');
      }
    });
    rpc.on('serverRequest', () => {
      interactionRequired = true;
      this.status('error', 'La ripresa richiede un’interazione in Codex. Apri la conversazione per continuare.');
    });
    rpc.on('turn/completed', ({ threadId, turn }) => {
      completed.set(turn.id, /usageLimitExceeded|rateLimitExceeded/.test(JSON.stringify(turn.error || {})));
      if (!/usageLimitExceeded|rateLimitExceeded/.test(JSON.stringify(turn.error || {}))) this.owned.delete(threadId);
      if (turn.status === 'failed' && !/usageLimitExceeded|rateLimitExceeded/.test(JSON.stringify(turn.error || {}))) {
        interactionRequired = true;
        this.status('error', 'La continuazione si è fermata con un errore. Controlla la conversazione in Codex.');
      }
      if (!starting && !this.owned.size) { this.connections.delete(rpc); rpc.close().catch(() => {}); }
    });
    try {
      await rpc.initialize();
      for (const task of job.tasks) {
        if (task.state !== 'pending') continue;
        try {
          const result = await rpc.request('thread/resume', { threadId: task.threadId, excludeTurns: true });
          if (result.thread?.id !== task.threadId) throw new Error('Conversazione non confermata.');
          if (result.thread.status?.type === 'active') { task.state = 'submitted'; await this.hub.vault.save(); continue; }
          // Durable fence: a lost response must never replay a possibly accepted prompt.
          task.state = 'submitting'; await this.hub.vault.save();
          const started = await rpc.request('turn/start', { threadId: task.threadId, rootTurnId: task.originalTurnId, input: [{ type: 'text', text: 'Continua la task precedente dal punto in cui si è interrotta per il cambio account. Usa il contesto della conversazione e verifica il lavoro già svolto prima di riprendere. Mantieni le istruzioni e i vincoli già concordati.' }] });
          if (!started.turn?.id) throw new Error('Ripresa non confermata.');
          task.state = 'submitted'; task.resumedTurnId = started.turn.id;
          if (!completed.has(started.turn.id) || completed.get(started.turn.id)) this.owned.set(task.threadId, { threadId: task.threadId, id: started.turn.id, owner: rpc });
          await this.hub.vault.save();
        } catch {
          if (task.state === 'pending') task.state = 'error';
          await this.hub.vault.save();
          this.status('error', 'Account cambiato; una ripresa non è confermata. Controlla la conversazione in Codex prima di continuare.');
          interactionRequired = true;
        }
      }
      if (!interactionRequired) {
        const message = this.reviews().length ? 'Account cambiato. Controlla le riprese ancora da verificare.' : 'Account cambiato e attività riprese nelle conversazioni originali.';
        this.status('success', message);
      }
    } catch {
      this.status('error', 'Account cambiato, collegamento per la ripresa non disponibile. Continua dalla conversazione in Codex.');
    } finally {
      starting = false;
      if (!this.owned.size) { this.connections.delete(rpc); await rpc.close(); }
    }
  }
  async tick(now = Date.now()) {
    const hub = this.hub;
    if (this.running || hub.busy || hub.settings().switchMode !== 'automatic' || hub.login?.status === 'pending' || hub.switchJob?.status === 'running' || hub.vault.data.switchJournal || now - this.lastCheck < 10000) return;
    this.running = true; this.lastCheck = now;
    try {
      await hub.exclusive('Verifica continuità', async () => {
        const tasks = await this.capture();
        if (hub.settings().switchMode !== 'automatic') return;
        await hub.syncCurrent(false);
        const current = hub.vault.data.accounts.find(a => a.key === hub.activeKey);
        if (!current || (!tasks.length && !this.connections.size)) return;
        if (!current.lastAttemptAt || now - Date.parse(current.lastAttemptAt) >= hub.settings().activeIntervalSeconds * 1000) {
          await hub.refreshAccount(current, { forceProfile: false }); await hub.vault.save();
        }
        if (!exhausted(current, Date.now(), hub.settings().switchThreshold)) return;
        if (now < this.nextSelectionAt) return;
        this.nextSelectionAt = now + 60000;
        for (const a of hub.vault.data.accounts) if (a !== current && a.status !== 'reauth' && now >= (a.retryAfterAt || 0)) await hub.refreshAccount(a, { forceProfile: false });
        await hub.vault.save();
        const next = selectNextAccount(hub.vault.data.accounts, hub.activeKey, hub.settings());
        if (!next) { this.status('waiting', 'Nessun altro account ha entrambe le quote verificate sopra la soglia.'); return; }
        // Capture again after remote reads, so work completed meanwhile is not replayed.
        const latest = await this.capture();
        if (!latest.length) return;
        if (hub.settings().switchMode !== 'automatic') return;
        try {
          const switched = await hub.performSwitch(next.id, { beforeStop: async () => {
            const finalTasks = await this.capture();
            if (!finalTasks.length) return false;
            await this.prepare(finalTasks);
          } });
          if (switched !== false) await this.resume();
        }
        catch (error) { hub.switchJob = { status: 'error', targetId: next.id, message: error.message }; this.status('error', 'Cambio automatico interrotto. Controlla lo stato del cambio account.'); }
      });
    } catch (error) { this.status('error', error.message); }
    finally { this.running = false; }
  }
  async close() { this.owned.clear(); await Promise.all([...this.connections].map(rpc => rpc.close())); this.connections.clear(); }
}
