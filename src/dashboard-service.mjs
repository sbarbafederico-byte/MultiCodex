import { Worker } from 'node:worker_threads';
export class DashboardService {
  constructor(home) { this.home = home; this.value = { active: [], recent: [], uncertain: [], updatedAt: null, error: null, warnings: [] }; this.lastRead = 0; this.loading = false; }
  async snapshot() {
    if (!this.loading && Date.now() - this.lastRead >= 500) {
      if (!this.worker) {
        const worker = this.worker = new Worker(new URL('./dashboard-worker.mjs', import.meta.url), { workerData: { home: this.home }, execArgv: [] });
        worker.on('message', value => {
          if (value.error && this.value.updatedAt) this.value.error = value.error;
          else this.value = value;
          this.finish();
        });
        worker.on('error', () => { this.value.error = 'Lettura Home interrotta. Nuovo tentativo automatico.'; });
        worker.on('exit', () => { if (this.worker === worker) this.worker = null; this.finish(); });
      }
      this.loading = true;
      this.pending = new Promise(resolve => { this.resolve = resolve; });
      this.worker.postMessage('read');
    }
    if (this.loading) await this.pending;
    return { ...this.value, loading: this.loading };
  }
  finish() {
    this.lastRead = Date.now();
    this.loading = false;
    this.resolve?.();
  }
  async close() { await this.worker?.terminate(); }
}
