// Servidor dos testes de dois aparelhos: o worker.js REAL (apiBulkSync / apiSnapshot, com o SQL de
// verdade) sobre node:sqlite, com o schema.sql do repositório e relógio simulado. Nenhuma regra da
// API é reescrita aqui. DUO_WORKER=<arquivo> troca o worker (contraprova com a API antiga).
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const RAIZ = path.resolve(__dirname, '..', '..');

class Stmt {
  constructor(db, sql, args) { this.db = db; this.sql = sql; this.args = args || []; }
  bind(...a) { return new Stmt(this.db, this.sql, a); }
  exec() {
    const st = this.db.prepare(this.sql);
    if (/^\s*(SELECT|WITH)/i.test(this.sql)) return { results: st.all(...this.args).map((r) => ({ ...r })), success: true, meta: { changes: 0 } };
    return { results: [], success: true, meta: { changes: Number(st.run(...this.args).changes) } };
  }
  async run() { return this.exec(); }
  async all() { return this.exec(); }
  async first() { return this.exec().results[0] || null; }
}
class D1 {
  constructor(db) { this.db = db; }
  prepare(sql) { return new Stmt(this.db, sql); }
  async batch(stmts) {
    this.db.exec('BEGIN');
    try { const out = stmts.map((s) => s.exec()); this.db.exec('COMMIT'); return out; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
}
// O worker vira uma função com o relógio de fora: cada laboratório tem o seu, e vários rodam juntos.
function carregaWorker(simNow, arq) {
  const src = fs.readFileSync(arq || process.env.DUO_WORKER || path.join(RAIZ, 'worker.js'), 'utf8')
    .replace(/Date\.now\(\)/g, '__simNow()').replace(/^export default/m, 'const __mod =');
  return new Function('__simNow', src + '\nreturn { apiBulkSync, apiSnapshot };')(simNow);
}

class Servidor {
  constructor(lab, arqWorker) {
    this.lab = lab; this.uid = 'test-uid';
    this.db = new DatabaseSync(':memory:');
    this.db.function('unixepoch', () => Math.floor(lab.simNow() / 1000));
    this.db.exec(fs.readFileSync(path.join(RAIZ, 'schema.sql'), 'utf8'));
    this.env = { DB: new D1(this.db) };
    this.W = carregaWorker(() => lab.simNow(), arqWorker);
    this.log = [];              // { t, dev, kind, bytes, push, ... }
    this.offline = new Set();   // aparelhos sem rede
    this.dropResp = new Set();  // a API grava, mas a resposta do push se perde
    this.fail = new Map();      // aparelho -> status que a API devolve no push
    this.holds = [];
    this.guests = new Set();
    this.settings = { get: (key) => { const r = this.db.prepare('SELECT value, updated_at, stamp FROM settings WHERE uid = ? AND key = ?').get(this.uid, key); return r ? { ...r } : undefined; } };
  }
  async handle(txt) {
    const req = JSON.parse(txt), u = new URL(req.url), kind = u.pathname.replace('/api/', '');
    const e = { t: this.lab.simNow(), dev: req.dev, kind, keepalive: req.keepalive };
    this.log.push(e);
    if (this.offline.has(req.dev)) { e.netfail = true; return JSON.stringify({ netfail: true }); }
    const espera = async (when) => { const h = this.holds.find((x) => x.dev === req.dev && x.kind === kind && x.when === when && !x.solto); if (h) await new Promise((ok) => h.fila.push(ok)); };
    await espera('before');
    let status = 200, body = { ok: true };
    if (kind === 'whoami') body = { uid: this.uid, owner: !this.guests.has(req.dev) };
    else if (kind === 'snapshot') {
      const r = await this.W.apiSnapshot(new Request('http://x/api/snapshot' + u.search), this.env, this.uid);
      status = r.status; const t = await r.text(); e.resp = t.length; body = JSON.parse(t); e.unchanged = !!body.unchanged;
    } else if (kind === 'sync') {
      e.push = JSON.parse(req.body || 'null'); e.bytes = Buffer.byteLength(req.body || '');
      if (this.fail.has(req.dev)) { status = this.fail.get(req.dev); body = { error: 'forçado' }; }
      else {
        const r = await this.W.apiBulkSync(new Request('http://x/api/sync', { method: 'POST', body: req.body, headers: { 'Content-Type': 'application/json' } }), this.env, this.uid);
        status = r.status; const t = await r.text(); e.resp = t.length; body = JSON.parse(t);
      }
    } else if (kind === 'whoop/status') body = { connected: false };
    else if (kind === 'week-note') body = { note: 'stub' };
    else if (kind === 'suggest-week') body = { week: 1, reason: 'stub' };
    e.status = status;
    await espera('after');
    if (kind === 'sync' && this.dropResp.has(req.dev)) { e.dropped = true; return JSON.stringify({ netfail: true }); }
    return JSON.stringify({ status, body });
  }
  // segura as chamadas de um aparelho ('before' = antes de chegar na API; 'after' = resposta a caminho)
  hold(dev, kind, when = 'after') {
    const h = { dev, kind, when, fila: [], solto: false };
    this.holds.push(h);
    return { release: () => { h.solto = true; h.fila.splice(0).forEach((ok) => ok()); } };
  }
  pushes(dev) { return this.log.filter((e) => e.kind === 'sync' && !e.netfail && (!dev || e.dev === dev)); }
  sessionRows() { return this.db.prepare('SELECT date, category, subcategory, duration_ms, started_at FROM sessions WHERE uid = ? ORDER BY started_at, id').all(this.uid).map((r) => ({ ...r })); }
  totalMs(date) { return this.sessionRows().filter((r) => !date || r.date === date).reduce((a, r) => a + r.duration_ms, 0); }
  doc(key = 'h2Plan') { const r = this.settings.get(key); return r ? JSON.parse(r.value) : null; }
  stamp(key = 'h2Plan') { const r = this.settings.get(key); return r ? r.stamp : null; }
  activeTimer() { const r = this.settings.get('activeTimer'); return r ? JSON.parse(r.value) : undefined; }
}
module.exports = { Servidor, RAIZ };
