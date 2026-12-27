// Testes da API com o worker.js real (Node 22.5 ou mais novo, sem rede e sem Cloudflare):
//   node --no-warnings tests/worker/worker.test.mjs [filtro]
// WORKER_PATH=<outro worker.js> compara versões. [guarda] = comportamento antigo que não pode mudar.
import { makeWorld, WORKER_PATH, sleepMs } from './harness.mjs';
import { dumpParaSql } from '../../migrations/restaurar.mjs';
const H = 3600000, DAY = 86400000, U = 'owner-uid';
const out = (x) => process.stdout.write(x + '\n'); // console fica mudo dentro do harness
const res = []; const only = process.argv[2];
async function t(nome, fn) { if (only && !nome.includes(only)) return; let ok = false, info = ''; try { const r = await fn(); ok = r === true || (r && r.ok); info = r && r.info ? JSON.stringify(r.info) : ''; } catch (e) { info = 'EXC ' + String(e && e.message).slice(0, 160); } res.push(ok); out((ok ? 'ok    ' : 'FALHA ') + nome + (info ? '  ' + info : '')); }
const brt = (s) => Date.parse(s + '-03:00');
const tok = (w, o = {}) => { const r = { a: 'acc', r: 'r1', e: Date.now() - 1000, u: Date.now() - 4e6, ...o }; w.db.prepare('INSERT INTO whoop_tokens (uid,access_token,refresh_token,expires_at,updated_at) VALUES (?,?,?,?,?)').run(U, r.a, r.r, r.e, r.u); };
const row = (w) => w.sql('SELECT * FROM whoop_tokens')[0];
const route = (w, sub, reply) => w.routes.unshift({ match: (u) => u.includes(sub), reply });
const whoop = (w, sleeps, recs = []) => { route(w, '/v2/activity/sleep', async () => w.jres({ records: sleeps })); route(w, '/v2/recovery', async () => w.jres({ records: recs })); };
const setS = (w, key, val, at = Date.now() - 1e5, stamp = 0) => w.db.prepare('INSERT OR REPLACE INTO settings (uid,key,value,updated_at,stamp) VALUES (?,?,?,?,?)').run(U, key, JSON.stringify(val), at, stamp);
const getS = (w, key) => { const r = w.sql('SELECT value v FROM settings WHERE key = ?', key)[0]; return r ? JSON.parse(r.v) : undefined; };
const sync = (w) => w.call('POST', '/api/whoop/sync', { body: {} });
const push = (w, settings = {}, o = {}) => w.call('POST', '/api/sync', { body: { sessions: {}, sinceSessions: 1, ...o, settings } });
const night = (st, h = 7, x = {}) => ({ durationMin: h * 60, source: 'whoop', at: 1, start: st, end: st + h * H, ...x });
const rec = (id, st, h = 7) => ({ id, nap: false, start: new Date(st).toISOString(), end: new Date(st + h * H).toISOString() });

// ---- api-1
for (const st of [500, 502, 503, 429, 403]) await t(`api-1 refresh ${st} não derruba a conexão`, async () => {
  const w = await makeWorld(); tok(w); whoop(w, []); let down = true;
  route(w, '/oauth2/token', async () => down ? new Response('x', { status: st }) : w.jres({ access_token: 'n', refresh_token: 'r2', expires_in: 3600 }));
  const a = await sync(w); down = false; if (row(w)) w.db.prepare('UPDATE whoop_tokens SET updated_at = updated_at - 30000').run();
  const b = await sync(w); return { ok: a.status === 503 && b.status === 200 && row(w).refresh_token === 'r2', info: [a.status, b.status] };
});
await t('api-1 rede caída na renovação não derruba', async () => { const w = await makeWorld(); tok(w); route(w, '/oauth2/token', async () => { throw new TypeError('rede'); }); const a = await sync(w); return { ok: a.status === 503 && row(w).refresh_token === 'r1', info: [a.status] }; });
await t('api-1 dois aparelhos juntos: UMA chamada ao Whoop, 200/200', async () => {
  const w = await makeWorld(); tok(w); whoop(w, []); const used = new Set(); let n = 0;
  route(w, '/oauth2/token', async (u, i) => { n++; const rt = new URLSearchParams(String(i.body)).get('refresh_token'); if (used.has(rt)) return w.jres({ error: 'invalid_grant' }, 400); used.add(rt); await sleepMs(700); return w.jres({ access_token: 'n', refresh_token: 'r2', expires_in: 3600 }); });
  const p1 = sync(w); await sleepMs(100); const p2 = sync(w); const [a, b] = await Promise.all([p1, p2]);
  return { ok: a.status === 200 && b.status === 200 && n === 1 && row(w).refresh_token === 'r2', info: { st: [a.status, b.status], chamadas: n } };
});
await t('api-1 revogado: whoop_reauth, linha e refresh token ficam', async () => { const w = await makeWorld(); tok(w); route(w, '/oauth2/token', async () => w.jres({ error: 'invalid_grant' }, 400)); const a = await sync(w); return { ok: a.status === 401 && a.json.error === 'whoop_reauth' && row(w).refresh_token === 'r1', info: a.json }; });
await t('api-1 app fecha no meio: o trabalho está no waitUntil', async () => { const w = await makeWorld(); tok(w, { e: Date.now() + H }); whoop(w, []); await sync(w); return (w.wait || []).length === 1; });
await t('api-1 [guarda] nunca conectou: not_connected', async () => { const w = await makeWorld(); const a = await sync(w); return a.status === 401 && a.json.error === 'not_connected'; });
// ---- api-2
const mundo90 = async () => {
  const w = await makeWorld(); tok(w, { e: Date.now() + H }); const base = brt('2027-01-04T23:00:00'); const b = {};
  for (let i = 0; i < 90; i++) { const st = base - i * DAY; b[new Date(st - 3 * H).toISOString().slice(0, 10)] = night(st); }
  b['2026-06-01'] = { durationMin: 400, source: 'manual' }; setS(w, 'sleep', b); return { w, base, b };
};
await t('api-2 90 noites seguem 90 depois de 2 syncs', async () => { const { w, base } = await mundo90(); whoop(w, Array.from({ length: 22 }, (_, i) => rec('s' + i, base - i * DAY))); await sync(w); await sync(w); const s = getS(w, 'sleep'); const k = Object.keys(s).filter(x => s[x].source === 'whoop'); return { ok: k.length === 90 && s['2026-06-01'].durationMin === 400, info: k.length }; });
await t('api-2 página vazia não apaga nada', async () => { const { w } = await mundo90(); whoop(w, []); await sync(w); const n = Object.keys(getS(w, 'sleep')).length; return { ok: n === 91, info: n }; });
await t('api-2 noite apagada/corrigida no Whoop some dentro da janela, antigas ficam', async () => { const { w, base } = await mundo90(); whoop(w, Array.from({ length: 22 }, (_, i) => rec('s' + i, base - i * DAY)).filter((_, i) => i !== 3)); await sync(w); const n = Object.keys(getS(w, 'sleep')).length; return { ok: n === 90, info: n }; });
await t('api-2 push do v178 com blob podado ou chave velha não mexe no servidor', async () => { const { w } = await mundo90(); await push(w, { sleep: { '2027-01-04': night(1) } }); const n = Object.keys(getS(w, 'sleep')).length; return { ok: n === 91, info: n }; });
await t('api-2 [guarda] conta sem Whoop: push de sono manual entra', async () => { const w = await makeWorld(); setS(w, 'sleep', { '2026-06-01': { durationMin: 1 } }); await push(w, { sleep: { '2026-06-01': { durationMin: 1 }, '2026-06-02': { durationMin: 2 } } }); return Object.keys(getS(w, 'sleep')).length === 2; });
// ---- api-3
await t('api-3 deitou 23h40, 00h20 e 23h30: três noites, recovery certo', async () => {
  const w = await makeWorld(); tok(w, { e: Date.now() + H }); setS(w, 'sleep', { '2026-12-20': night(brt('2026-12-20T01:10:00')) });
  whoop(w, [rec('n3', brt('2027-01-06T23:30:00')), rec('n2', brt('2027-01-06T00:20:00')), rec('n1', brt('2027-01-04T23:40:00'))], [['n3', 80], ['n2', 35], ['n1', 66]].map(([i, v]) => ({ sleep_id: i, score: { recovery_score: v } })));
  await sync(w); const s = getS(w, 'sleep'); const r = Object.fromEntries(Object.keys(s).sort().map(k => [k, s[k].recovery || 0]));
  return { ok: JSON.stringify(r) === JSON.stringify({ '2026-12-19': 0, '2027-01-04': 66, '2027-01-05': 35, '2027-01-06': 80 }), info: r };
});
await t('api-3 dois sonos na mesma noite: fica o mais longo, com o recovery dele', async () => { const w = await makeWorld(); tok(w, { e: Date.now() + H }); whoop(w, [rec('b', brt('2027-01-06T04:00:00'), 2), rec('a', brt('2027-01-05T22:00:00'), 5)], [{ sleep_id: 'a', score: { recovery_score: 50 } }, { sleep_id: 'b', score: { recovery_score: 10 } }]); await sync(w); const s = getS(w, 'sleep'); return { ok: Object.keys(s).length === 1 && s['2027-01-05'].durationMin === 300 && s['2027-01-05'].recovery === 50, info: s }; });
// ---- api-4
const at = (o) => ({ paused: false, sessionId: 9, seq: 1, updatedAt: Date.now(), device: 'cel', by: 'cel', durationMs: H, startedAt: Date.now(), ...o });
for (const [n, f] of [['tombstone', { stopped: true, sessionId: 1, seq: 1500, updatedAt: 1 }], ['rodando', at({ sessionId: 2, seq: 1500 })]]) await t(`api-4 fóssil ${n}: início com seq 1 entra e sai com seq maior`, async () => { const w = await makeWorld(); setS(w, 'activeTimer', f, Date.now() - 3 * DAY); const r = await push(w, { activeTimer: at() }); const v = getS(w, 'activeTimer'); return { ok: v.sessionId === 9 && v.seq === 1501 && v.paused === false && r.json.settings.activeTimer.seq === 1501, info: { sid: v.sessionId, seq: v.seq } }; });
await t('api-4 tombstone com mais de 24 h aparece no snapshot; rodando velho não', async () => { const w = await makeWorld(); setS(w, 'activeTimer', { stopped: true, sessionId: 1, seq: 7 }, Date.now() - 3 * DAY); const a = await w.call('GET', '/api/snapshot'); setS(w, 'activeTimer', at(), Date.now() - 3 * DAY); const b = await w.call('GET', '/api/snapshot'); return !!a.json.settings.activeTimer && !b.json.settings.activeTimer; });
await t('api-4 [guarda] linha recente com seq maior barra estado atrasado', async () => { const w = await makeWorld(); setS(w, 'activeTimer', at({ paused: true, seq: 9 }), Date.now() - 23 * H); await push(w, { activeTimer: at({ seq: 8 }) }); return getS(w, 'activeTimer').seq === 9; });
await t('api-4 [guarda] seq igual desempata por updatedAt; seq maior entra sem mexer no seq', async () => { const w = await makeWorld(); const T = Date.now(); setS(w, 'activeTimer', at({ seq: 5, updatedAt: T - 5000 })); await push(w, { activeTimer: at({ seq: 5, updatedAt: T - 9000, sessionId: 77 }) }); const a = getS(w, 'activeTimer').sessionId; await push(w, { activeTimer: at({ seq: 6, sessionId: 78 }) }); const b = getS(w, 'activeTimer'); return a === 9 && b.sessionId === 78 && b.seq === 6; });
// ---- api-5
const S1 = { '2027-01-04': [{ category: 'Trabalho', durationMs: H, at: brt('2027-01-04T10:00:00') }] };
await t('api-5 push só de sessão acorda o outro aparelho; reenvio não', async () => { const w = await makeWorld(); setS(w, 'target', null, Date.now() - H); const g0 = await w.call('GET', '/api/snapshot'); const since = g0.json.serverStamp; await push(w, {}, { sessions: S1, sinceSessions: since }); const g = await w.call('GET', '/api/snapshot?since=' + since); w.db.prepare('UPDATE sessions SET created_at = created_at - 60000').run(); const r2 = await push(w, {}, { sessions: S1, sinceSessions: since }); return { ok: !g.json.unchanged && !!g.json.sessions['2027-01-04'] && r2.json.serverStamp === g.json.serverStamp && !('_sess' in g.json.settings), info: Object.keys(g.json.settings || {}) }; });
// ---- api-8
const blobs = (w) => { const T = Date.now() - 600000; setS(w, 'segments', { a: 'x'.repeat(110000) }, T); setS(w, 'h2Plan', { p: 1 }, T, 10); setS(w, 'tasks', [1], T, 4); };
await t('api-8 push sem novidade responde < 2 KB, com _stamps inteiro', async () => { const w = await makeWorld(); blobs(w); const r = await push(w, { _stamps: { h2Plan: 10, tasks: 4 }, tasks: [1], h2Plan: { p: 1 } }, { sinceSessions: Date.now() - 5000 }); return { ok: r.text.length < 2000 && r.json.settings._stamps.h2Plan === 10 && r.json.settings._stamps.tasks === 4, info: r.text.length }; });
await t('api-8 [guarda] cliente atrás no carimbo recebe o blob mesmo antigo', async () => { const w = await makeWorld(); blobs(w); const r = await push(w, { _stamps: { h2Plan: 9, tasks: 4 }, h2Plan: { velho: 1 } }, { sinceSessions: Date.now() - 5000 }); return !!(r.json.settings.h2Plan && r.json.settings.h2Plan.p === 1); });
await t('api-8 [guarda] aparelho novo recebe tudo', async () => { const w = await makeWorld(); blobs(w); const r = await w.call('GET', '/api/snapshot'); return r.json.settings.segments.a.length === 110000 && r.json.settings.h2Plan.p === 1; });
await t('api-8 [guarda] pull com mudança traz o que mudou', async () => { const w = await makeWorld(); blobs(w); const since = Date.now() - 5000; setS(w, 'h2Plan', { p: 2 }, Date.now(), 11); const r = await w.call('GET', '/api/snapshot?since=' + since); return r.json.settings.h2Plan.p === 2; });
await t('sync: carimbo igual ao do servidor é recusado e o doc do servidor volta, mesmo antigo', async () => { const w = await makeWorld(); blobs(w); const r = await push(w, { _stamps: { h2Plan: 10 }, h2Plan: { meu: 1 } }, { sinceSessions: Date.now() - 5000 }); return getS(w, 'h2Plan').p === 1 && !!r.json.settings.h2Plan && r.json.settings.h2Plan.p === 1 && !r.json.iguais.length; });
await t('sync: aceito não volta, só o nome dele em iguais', async () => { const w = await makeWorld(); blobs(w); const r = await push(w, { _stamps: { h2Plan: 11 }, h2Plan: { meu: 1 }, segments: { b: 1 } }, { sinceSessions: Date.now() - 5000 }); return getS(w, 'h2Plan').meu === 1 && r.json.settings._stamps.h2Plan === 11 && !('h2Plan' in r.json.settings) && r.json.iguais.sort().join() === 'h2Plan,segments'; });
await t('sync: gravação de outro aparelho no meio da leitura não vira carimbo sem o dado', async () => {
  const w = await makeWorld(); blobs(w); const T = Date.now(), prep = w.env.DB.prepare; let entrou = false;
  w.env.DB.prepare = (sql) => { if (/MAX\(updated_at\)/.test(sql) && !entrou) { entrou = true; setS(w, 'h2Plan', { p: 2 }, T, 11); } return prep(sql); };
  const r = await w.call('GET', '/api/snapshot'); const j = r.json; w.env.DB.prepare = prep; setS(w, 'h2Plan', { p: 2 }, T, 11);
  const b = await w.call('GET', '/api/snapshot?since=' + j.serverStamp);
  return j.settings.h2Plan.p === 2 || (!b.json.unchanged && b.json.settings.h2Plan.p === 2);
});
// ---- api-6
const ask = (w) => w.call('POST', '/api/suggest-week', { body: { task: 'x', today: '2027-01-04', weeks: Array.from({ length: 52 }, (_, i) => ({ n: i + 1, s: '2027-01-04', e: '2027-01-08', w: 'a' })) } });
const okAI = (w, week) => w.jres({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ week, reason: 'r' }) }] });
await t('api-6 IA muda: 504 claude_timeout com frase', async () => { const w = await makeWorld(); w.env.AI_TIMEOUT_MS = '300'; route(w, 'anthropic.com', (u, i) => new Promise((_, rej) => { if (i.signal) i.signal.addEventListener('abort', () => rej(i.signal.reason)); })); const r = await Promise.race([ask(w), sleepMs(2500).then(() => ({ status: 'pendurado' }))]); return { ok: r.status === 504 && !!r.json.detail, info: r.json || r.status }; });
await t('api-6 529 uma vez: tenta de novo e responde', async () => { const w = await makeWorld(); let n = 0; route(w, 'anthropic.com', async () => ++n === 1 ? w.jres({}, 529) : okAI(w, 3)); const r = await ask(w); return { ok: r.status === 200 && r.json.week === 3 && n === 2, info: [r.status, n] }; });
await t('api-6 404 de modelo: 1 chamada e frase legível', async () => { const w = await makeWorld(); let n = 0; route(w, 'anthropic.com', async () => { n++; return w.jres({ error: { message: 'segredo' } }, 404); }); const r = await ask(w); return { ok: r.status === 502 && n === 1 && /modelo/.test(r.json.detail || '') && !/segredo/.test(r.text), info: r.json }; });
await t('api-6 [guarda] modelo e parâmetros iguais', async () => { const w = await makeWorld(); let b; route(w, 'anthropic.com', async (u, i) => { b = JSON.parse(i.body); return okAI(w, 2); }); await ask(w); return b.model === 'claude-opus-4-8' && b.max_tokens === 1024 && b.output_config.effort === 'low' && b.system.startsWith('Você aloca'); });
await t('plano-14 plano de 52: semana 36 volta 36', async () => { const w = await makeWorld(); route(w, 'anthropic.com', async () => okAI(w, 36)); const r = await ask(w); return { ok: r.json.week === 36, info: r.json }; });
// ---- api-7
const cron = async (w) => { let p; w.capture(true); try { await w.worker.scheduled({}, w.env, { waitUntil: (x) => { p = x; } }); return await p.then(() => 'ok', () => 'falha'); } finally { w.capture(false); } };
await t('api-7 backup leva o DDL, deixa marcador fora da retenção e o whoami mostra ao dono', async () => { const w = await makeWorld({ allowedUids: 'g' }); for (let i = 0; i < 35; i++) w.kv.set('backup/2026-01-' + String(i).padStart(2, '0') + '.json', '{}'); await cron(w); const ks = [...w.kv.keys()].filter(k => k.startsWith('backup/')).sort(); const d = JSON.parse(w.kv.get(ks.at(-1))); const me = await w.call('GET', '/api/whoami'), g = await w.call('GET', '/api/whoami', { uid: 'g' }); return { ok: ks.length === 30 && (d.schema || []).some(x => x.name === 'idx_sessions_unique') && !!me.json.backup && !g.json.backup, info: { dumps: ks.length, ddl: (d.schema || []).length, whoami: me.json } }; });
await t('api-7 KV falhando: o disparo do cron é marcado como falha', async () => { const w = await makeWorld(); w.kvFail = true; const r = await cron(w); return { ok: r === 'falha', info: r }; });
await t('api-7 o backup volta inteiro para um banco vazio, em comandos que o D1 aceita', async () => {
  const w = await makeWorld(); w.db.prepare("INSERT INTO sessions (uid,date,category,subcategory,duration_ms,started_at) VALUES ('g','2027-01-04','Trabalho','it''s \u00e9 bloco',60000,1)").run();
  w.db.prepare("INSERT INTO categories VALUES (?,?,?)").run(U, "D'\u00c1gua", 2); setS(w, 'segments', { a: "a\u00e7\u00e3o '; DROP TABLE sessions; -- \u23f1\ufe0f ".repeat(4000) }, 5, 0); setS(w, 'h2Plan', { p: 'x\ny' }, 6, 77);
  await cron(w); const d = JSON.parse(w.kv.get([...w.kv.keys()].find(k => k.startsWith('backup/')))); const sql = dumpParaSql(d, 999), n = await makeWorld(); for (const c of sql) n.db.exec(c);
  const foto = (x) => JSON.stringify([x.sql('SELECT uid,date,category,subcategory,duration_ms,started_at FROM sessions'), x.sql('SELECT * FROM categories'), x.sql('SELECT uid,key,value,stamp FROM settings ORDER BY key')]);
  const maior = Math.max(...sql.map(c => Buffer.byteLength(c)));
  return { ok: foto(w) === foto(n) && maior < 100000 && n.sql('SELECT MIN(updated_at) m FROM settings')[0].m === 999, info: { comandos: sql.length, maior } };
});
await t('whoop: noite em dois sonos não encolhe quando o longo sai da página', async () => {
  const w = await makeWorld(); tok(w, { e: Date.now() + 90 * DAY }); const n = Array.from({ length: 24 }, (_, i) => rec('p' + i, brt('2026-12-02T23:00:00') + i * DAY)).reverse();
  const curto = rec('x2', brt('2026-12-02T04:30:00'), 2), longo = rec('x1', brt('2026-12-01T22:30:00'), 5), v = async (l) => { whoop(w, l); return (await w.call('POST', '/api/whoop/sync')).json.sleep['2026-12-01'].durationMin; };
  const r = [await v([curto, longo]), await v([...n, curto]), await v(n)]; return { ok: r.every((x) => x === 300), info: r };
});
await t('whoop: depois de conectar, a janela do app volta sozinha para o app', async () => {
  const w = await makeWorld(); const c = await w.call('POST', '/api/whoop/connect', { body: {} }); const st = new URL(c.json.url).searchParams.get('state');
  route(w, '/oauth2/token', async () => w.jres({ access_token: 'n', refresh_token: 'r2', expires_in: 3600 })); route(w, '/user/profile', async () => w.jres({ user_id: 1 }));
  const r = await w.call('GET', '/oauth/whoop/callback?code=abc&state=' + encodeURIComponent(st), { uid: null });
  return { ok: r.status === 200 && r.text.includes('https://timer.gnoronha.app') && row(w).refresh_token === 'r2', info: r.status };
});
out(`\n${WORKER_PATH}\n${res.filter(Boolean).length} de ${res.length} passam`);
process.exit(res.every(Boolean) ? 0 : 1);
