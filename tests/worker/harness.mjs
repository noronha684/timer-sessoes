// Roda o worker.js REAL em Node contra um D1 de mentira (node:sqlite, com o schema.sql do repositório)
// e um KV de mentira. O JWT é assinado com uma chave RSA gerada aqui e a JWKS do Google é respondida
// por um fetch falso: o verifyIdToken do worker roda de verdade. Whoop e Anthropic também são falsos.
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
export const WORKER_PATH = process.env.WORKER_PATH || RAIZ + 'worker.js';

export const schemaSql = () => fs.readFileSync(RAIZ + 'schema.sql', 'utf8');

class Stmt {
  constructor(world, sql, params = []) { this.world = world; this.sql = sql; this.params = params; }
  bind(...params) {
    for (const p of params) if (p === undefined) throw new Error('D1_TYPE_ERROR: Type \'undefined\' not supported for value \'undefined\'');
    return new Stmt(this.world, this.sql, params.map(p => (typeof p === 'boolean' ? (p ? 1 : 0) : p)));
  }
  _returnsRows() { return /^\s*(SELECT|WITH|PRAGMA)/i.test(this.sql) || /\bRETURNING\b/i.test(this.sql); }
  _exec() {
    this.world.stats.queries++;
    const st = this.world.db.prepare(this.sql);
    if (this._returnsRows()) return { rows: st.all(...this.params).map(r => ({ ...r })), changes: 0 };
    const r = st.run(...this.params);
    return { rows: [], changes: Number(r.changes) };
  }
  async first(col) { const { rows } = this._exec(); const r = rows[0] || null; return r && col ? r[col] : r; }
  async all() { const { rows, changes } = this._exec(); return { results: rows, success: true, meta: { changes } }; }
  async run() { const { rows, changes } = this._exec(); return { results: rows, success: true, meta: { changes } }; }
}

export async function makeWorld(opts = {}) {
  const world = { stats: { queries: 0, batches: 0, fetches: [] }, kv: new Map(), logs: [] };
  world.db = new DatabaseSync(':memory:');
  world.db.exec(schemaSql());
  const DB = {
    prepare: (sql) => new Stmt(world, sql),
    batch: async (stmts) => {
      world.stats.batches++;
      world.db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) { const { rows, changes } = s._exec(); out.push({ results: rows, success: true, meta: { changes } }); }
        world.db.exec('COMMIT');
        return out;
      } catch (e) { world.db.exec('ROLLBACK'); throw e; }
    },
  };
  const BACKUP_KV = {
    put: async (k, v) => { if (world.kvFail) throw new Error('KV put failed (simulado)'); world.kv.set(k, v); },
    get: async (k) => world.kv.get(k) ?? null,
    delete: async (k) => { world.kv.delete(k); },
    list: async ({ prefix } = {}) => ({ keys: [...world.kv.keys()].filter(k => !prefix || k.startsWith(prefix)).map(name => ({ name })) }),
  };
  world.env = { DB, BACKUP_KV, WHOOP_CLIENT_ID: 'whoop-id', WHOOP_CLIENT_SECRET: 'whoop-secret', ANTHROPIC_API_KEY: 'sk-test', OWNER_UID: opts.ownerUid ?? 'owner-uid', ALLOWED_UIDS: opts.allowedUids ?? '' };

  // ---- chave RSA + JWKS falsa ----
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  const kid = 'test-kid-1';
  const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  world.token = async (uid, over = {}, hdrOver = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: 'RS256', typ: 'JWT', kid, ...hdrOver };
    const payload = { iss: 'https://securetoken.google.com/timer-sessoes', aud: 'timer-sessoes', sub: uid, iat: now - 5, exp: now + 3600, auth_time: now - 60, ...over };
    const data = b64u(JSON.stringify(header)) + '.' + b64u(JSON.stringify(payload));
    const sig = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, kp.privateKey, new TextEncoder().encode(data));
    return data + '.' + b64u(new Uint8Array(sig));
  };

  // ---- fetch falso (Google JWKS / Whoop / Anthropic) ----
  world.routes = []; // [{ match: (url, init) => bool, reply: async (url, init) => Response }]
  const jres = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  world.jres = jres;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url && url.url ? url.url : url);
    world.stats.fetches.push({ url: u, method: (init && init.method) || 'GET', body: init && init.body });
    for (const r of world.routes) if (r.match(u, init)) return r.reply(u, init);
    if (u.startsWith('https://www.googleapis.com/service_accounts/v1/jwk/')) {
      return jres({ keys: [{ ...jwk, kid, alg: 'RS256', use: 'sig' }] }, 200, { 'cache-control': 'public, max-age=20000' });
    }
    throw new Error('fetch não previsto no harness: ' + u);
  };
  const cacheMap = new Map();
  globalThis.caches = { default: { match: async (req) => { const v = cacheMap.get(req.url); return v ? new Response(v, { headers: { 'Content-Type': 'application/json' } }) : undefined; }, put: async (req, res) => { cacheMap.set(req.url, await res.text()); } } };

  // console do worker: guarda em world.logs (pra não sujar a saída) mas preserva o original
  const orig = { log: console.log, warn: console.warn, error: console.error };
  world.capture = (on) => {
    if (on) { for (const k of ['log', 'warn', 'error']) console[k] = (...a) => world.logs.push({ level: k, msg: a.map(x => (typeof x === 'string' ? x : (x && x.stack) || JSON.stringify(x))).join(' ') }); }
    else { for (const k of ['log', 'warn', 'error']) console[k] = orig[k]; }
  };

  const mod = await import(pathToFileURL(WORKER_PATH).href + '?v=' + Date.now() + Math.random());
  world.worker = mod.default;
  world.call = async (method, pathname, { uid = 'owner-uid', body, headers = {}, raw, token } = {}) => {
    const h = { ...headers };
    if (uid) h.Authorization = 'Bearer ' + (token || await world.token(uid));
    let b;
    if (raw !== undefined) b = raw; else if (body !== undefined) { b = JSON.stringify(body); h['Content-Type'] = 'application/json'; if (!('content-length' in h)) h['content-length'] = String(Buffer.byteLength(b)); }
    const req = new Request('https://timer-sessoes.example.workers.dev' + pathname, { method, headers: h, body: b });
    world.capture(true);
    let res;
    try { res = await world.worker.fetch(req, world.env, { waitUntil: (p) => (world.wait = world.wait || []).push(p) }); } finally { world.capture(false); }
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text, headers: Object.fromEntries(res.headers) };
  };
  world.sql = (q, ...p) => world.db.prepare(q).all(...p).map(r => ({ ...r }));
  return world;
}

export function sleepMs(ms) { return new Promise(r => setTimeout(r, ms)); }
