// Dois aparelhos mexendo no plano, nos eventos e nas pílulas: nada de um lado pode apagar o outro.
const { launch, appVelho, APP } = require('./duo');
const HOJE = '2027-01-05', INICIO = HOJE + 'T10:00';
const ord = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ord(v[k])])) : Array.isArray(v) ? v.map(ord) : v);
const igual = (a, b) => { const l = (D) => { const o = { ...(D || {}) }; delete o._t; return JSON.stringify(ord(o)); }; return l(a) === l(b); };
const doc = (d) => d.eval(() => loadH2());
const rot = (d, id) => d.eval((i) => toggleRotina(dateKey(new Date()), i), id);
const nPush = (lab, dev) => lab.server.pushes(dev).length;
// 95 s com todos acordados: três polls de 30 s
const sincroniza = async (lab, ...ds) => { for (let i = 0; i < 3; i++) await lab.advance(31000, { run: ds }); for (const d of ds) await d.settle(100); };
const copias = async (lab, A, B) => { const r = [['servidor', lab.server.doc()], ['PC', await doc(A)]]; if (B) r.push(['CEL', await doc(B)]); return r; };
async function plano(lab, A, B) {
  await A.eval(() => {
    const D = loadH2();
    D.planStart = '2027-01-04'; D.planWeeks = 26; D.wkw_1 = 'Modelo ORVR3 ~8h\nLeitura do ITR ~3h'; D.wkw_2 = 'Valuation ~6h';
    D.earnTracker = [{ id: 'e1', tk: 'EGIE3', dt: '2027-02-18', preview: false, call: false, modelo: false, nota: false }];
    D.rewards = [{ id: 'r1', lvl: 5, text: 'jantar', done: false }]; D['parei_2026-11-01'] = 'nota velha'; D['rot_2027-01-04_acordar'] = 1;
    saveH2(D); h2ApplyPlanConfig();
  });
  await A.sync(1800); if (B) await B.pull();
}
const purga = (lab, fn) => { // edição direto no D1, com a regra do CLAUDE.md (stamp maior que o gravado)
  const D = lab.server.doc(); fn(D);
  lab.server.db.prepare("UPDATE settings SET value = ?, stamp = ?, updated_at = ? WHERE key = 'h2Plan'").run(JSON.stringify(D), Math.max(lab.server.stamp() + 1, lab.simNow()), lab.simNow());
};

const T = {
  async 'edição nos dois lados sem pull no meio'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await A.eval(() => { toggleRotina(dateKey(new Date()), 'almoco'); saveParei('receita por aterro'); }); await A.sync(1800);
    const n = lab.server.log.filter((e) => e.dev === 'CEL' && e.kind === 'snapshot').length;
    await rot(B, 'mexer'); await B.sync(1800); // celular com a tela acesa, antes do poll de 30 s
    ok('nenhum pull do celular entre a edição do PC e o push dele', lab.server.log.filter((e) => e.dev === 'CEL' && e.kind === 'snapshot').length === n);
    await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' tem as 3 edições', !!D['rot_' + HOJE + '_almoco'] && !!D['rot_' + HOJE + '_mexer'] && D['parei_' + HOJE] === 'receita por aterro', Object.keys(D).filter((k) => k.includes(HOJE)));
  },
  async 'edição com o pull em voo'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await A.eval(() => { const D = loadH2(); D.wkw_1 += '\nDCF ~6h'; D.earnTracker[0].modelo = true; D.earnTracker[0].modeloAt = 111; saveH2(D); saveParei('falta Jaboatão'); }); await A.sync(1800);
    const h = lab.server.hold('CEL', 'snapshot', 'after');
    await B.eval(() => document.dispatchEvent(new Event('visibilitychange'))); await B.settle(80);
    await B.eval(() => { toggleRotina(dateKey(new Date()), 'mexer'); const D = loadH2(); D.earnTracker[0].preview = true; saveH2(D); });
    h.release(); await B.settle(150); await B.sync(1800); await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) {
      ok(q + ' plano + parei + pílula', /DCF/.test(D.wkw_1) && D['parei_' + HOJE] === 'falta Jaboatão' && !!D['rot_' + HOJE + '_mexer']);
      ok(q + ' tracker com os dois checks na mesma linha', D.earnTracker.length === 1 && D.earnTracker[0].modelo === true && D.earnTracker[0].modeloAt === 111 && D.earnTracker[0].preview === true, D.earnTracker);
    }
  },
  async 'digitando enquanto o outro aparelho grava'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    const digita = (t) => A.eval((x) => { const ta = document.querySelector('#h2Content textarea.h2-ta'); ta.value += x; ta.dispatchEvent(new Event('input', { bubbles: true })); return document.activeElement === ta; }, t);
    await A.click('.tab[data-panel="semestre"]'); await A.eval(() => { const b = document.querySelector('[data-h2sec="plano"]'); if (b) b.click(); });
    await rot(B, 'acordar'); await B.sync(1800);
    await A.eval(() => document.querySelector('#h2Content [data-h2wked="1"]').click());
    ok('editor aberto', await digita('\nTópico no'));
    await A.pull(); await digita('vo ~2h'); await A.sync(1800);
    const h = lab.server.hold('PC', 'sync', 'after'); // push em voo com mais teclas: a resposta não pode comer o texto novo
    await digita('\nmais'); await A.sync(1600); await digita(' um ~1h');
    h.release(); await A.settle(150); await A.sync(1800); await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' pílula + texto final', !!D['rot_' + HOJE + '_acordar'] && D.wkw_1 === 'Modelo ORVR3 ~8h\nLeitura do ITR ~3h\nTópico novo ~2h\nmais um ~1h', D.wkw_1);
  },
  async 'sem sinal de um lado, edição nos dois'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    lab.server.offline.add('CEL');
    await B.eval(() => { toggleRotina(dateKey(new Date()), 'mexer'); setContract('2027-01-06', 7); }); await B.sync(1800);
    await A.eval(() => { toggleRotina(dateKey(new Date()), 'revisao'); addReward(9, 'viagem'); }); await A.sync(1800);
    await B.eval(() => addReward(7, 'livro')); await B.sync(1800);
    lab.server.offline.delete('CEL');
    const n = nPush(lab, 'CEL'); await sincroniza(lab, A, B); // ninguém toca em nada: só o poll
    ok('o celular enviou sozinho quando o sinal voltou', nPush(lab, 'CEL') > n);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' tudo', !!D['rot_' + HOJE + '_mexer'] && !!D['rot_' + HOJE + '_revisao'] && D['contrato_2027-01-06'] === 7 && D.rewards.map((r) => r.text).sort().join() === 'jantar,livro,viagem', D.rewards.map((r) => r.text));
  },
  async 'exclusões propagam e não voltam'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await A.eval(() => { const D = loadH2(); delete D['rot_2027-01-04_acordar']; D.earnTracker = []; saveH2(D); patchReward('r1', () => null); saveParei('x'); }); await A.sync(1800); // saveParei poda a nota de 01/nov
    await rot(B, 'mexer'); await B.sync(1800); await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' excluídos não voltam', !D['rot_2027-01-04_acordar'] && D.earnTracker.length === 0 && D.rewards.length === 0 && !('parei_2026-11-01' in D) && !!D['rot_' + HOJE + '_mexer'], D);
  },
  async 'exclusão depois de resposta perdida não volta'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    lab.server.dropResp.add('PC'); await A.eval(() => addReward(9, 'viagem')); await A.sync(1800); // gravou, mas o PC não soube
    await A.eval(() => { const r = loadH2().rewards.find((x) => x.text === 'viagem'); patchReward(r.id, () => null); });
    lab.server.dropResp.delete('PC'); await A.sync(1800); await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' sem a recompensa apagada', D.rewards.map((r) => r.text).join() === 'jantar', D.rewards.map((r) => r.text));
  },
  async 'purga direto no banco vale para todos'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await B.close(); purga(lab, (D) => { delete D.wkw_1; delete D.wkw_2; delete D.earnTracker; });
    await rot(A, 'telas'); await A.sync(1800);
    lab.server.offline.add('CEL'); await B.open(); await rot(B, 'mexer'); await B.sync(1800); lab.server.offline.delete('CEL');
    await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' purga vale e as pílulas ficam', !('wkw_1' in D) && !('earnTracker' in D) && !!D['rot_' + HOJE + '_telas'] && !!D['rot_' + HOJE + '_mexer'], Object.keys(D));
  },
  async 'aparelho novo: gesto antes da 1ª resposta'(ok, lab) {
    const A = await lab.device('PC'); await plano(lab, A);
    const h = lab.server.hold('CEL', 'snapshot', 'after'); const B = await lab.device('CEL');
    await rot(B, 'mexer'); await B.settle(50); h.release(); await B.settle(200); await B.sync(1800); await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' plano intacto + pílula', D.planStart === '2027-01-04' && /ORVR3/.test(D.wkw_1 || '') && !!D['rot_' + HOJE + '_mexer'], Object.keys(D));
  },
  async 'a mesma nota nos dois: fica a mais recente'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    lab.server.offline.add('CEL'); await B.eval(() => saveParei('17h celular')); await B.sync(1800);
    await lab.advance(3600000, { jump: [A] }); await A.eval(() => saveParei('18h pc')); await A.sync(1800);
    lab.server.offline.delete('CEL'); await B.wake(); await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' fica a nota das 18h', D['parei_' + HOJE] === '18h pc', D['parei_' + HOJE]);
  },
  async 'parado não fica reenviando'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await rot(A, 'almoco'); await rot(B, 'mexer'); await Promise.all([A.sync(1800), B.sync(1800)]); await sincroniza(lab, A, B);
    const n = nPush(lab), s = lab.server.stamp(); await lab.advance(10 * 60000, { run: [A, B] });
    ok('10 min parados: nenhum push e carimbo parado', nPush(lab) === n && lab.server.stamp() === s, nPush(lab) - n);
    const D = lab.server.doc(); ok('as duas pílulas', !!D['rot_' + HOJE + '_almoco'] && !!D['rot_' + HOJE + '_mexer']);
    ok('três cópias iguais', igual(D, await doc(A)) && igual(D, await doc(B)));
  },
  async 'itens do Plano criados nos dois lados'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await A.eval(() => { h2AddWeekItem('ligar para o RI', 1); }); await B.eval(() => { h2AddWeekItem('comprar passagem', 1); });
    await A.sync(1800); await B.sync(1800); await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' os dois itens, ids distintos', (D.h2WkItems || []).map((i) => i.text).sort().join() === 'comprar passagem,ligar para o RI' && new Set(D.h2WkItems.map((i) => i.id)).size === 2, D.h2WkItems);
  },
  async 'eventos do calendário no mesmo dia'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    const poe = (d, x) => d.eval((ev) => { const e = loadEvents(); e['2027-01-08'] = [ev]; saveEvents(e); }, x);
    await poe(A, { id: 'a1', text: 'dentista', done: false }); await poe(B, { id: 'b1', text: 'call Sabesp', done: false });
    await A.sync(600); await B.sync(600); await sincroniza(lab, A, B);
    const ev = lab.server.doc('events'); ok('os dois eventos no servidor', (ev['2027-01-08'] || []).map((x) => x.id).sort().join() === 'a1,b1', ev);
    await A.eval(() => { const e = loadEvents(); e['2027-01-08'] = e['2027-01-08'].filter((x) => x.id !== 'a1'); saveEvents(e); });
    await B.eval(() => { const e = loadEvents(); e['2027-01-08'].find((x) => x.id === 'b1').done = true; saveEvents(e); });
    await A.sync(600); await B.sync(600); await sincroniza(lab, A, B);
    const e2 = lab.server.doc('events')['2027-01-08']; ok('exclusão propaga e o feito fica', e2.length === 1 && e2[0].id === 'b1' && e2[0].done === true, e2);
  },
  async 'duas abas do mesmo navegador'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    const A2 = Object.assign(Object.create(Object.getPrototypeOf(A)), A, { page: null, errors: [] }); await A2.open(); lab.devs.push(A2);
    const passa = (ms) => lab.advance(ms, { run: [A, A2, B] }); await passa(2000);
    await rot(A, 'acordar'); await passa(1800); await rot(A2, 'dormir'); await rot(B, 'mexer'); await passa(1800); await rot(A, 'almoco'); await rot(A2, 'telas'); await passa(1800); await rot(B, 'revisao'); await rot(A, 'acordar'); await passa(1800);
    for (let i = 0; i < 4; i++) await passa(31000);
    const r = (D) => Object.keys(D).filter((k) => k.startsWith('rot_' + HOJE)).map((k) => k.slice(15)).sort().join();
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' com a soma das abas', r(D) === 'almoco,dormir,mexer,revisao,telas', r(D));
    const n = nPush(lab); await passa(120000); ok('e parou de enviar', nPush(lab) === n, nPush(lab) - n);
  },
  // --- envio: fechamento, falta de sinal, recusa, tamanho ---
  async 'fechar a tela com histórico grande'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL', { preJs: 'window.__KA_LIMIT = 65536;' }); await plano(lab, A, B);
    await B.eval(() => { const s = {}; for (let i = 0; i < 1700; i++) { const k = '2026-' + String(6 + Math.floor(i / 280)).padStart(2, '0') + '-' + String(1 + (i % 28)).padStart(2, '0'); (s[k] = s[k] || []).push({ start: 1780000000000 + i * 7e6, end: 1780000000000 + i * 7e6 + 3e6, category: 'Trabalho' }); } localStorage.setItem('timerSegments', JSON.stringify(s)); });
    ok('o envio completo passa de 64 KiB', (await B.eval(() => new Blob([JSON.stringify(buildPushPayload())]).size)) > 65536);
    await B.eval(() => saveParei('parei na página 40')); await B.settle(30);
    await B.setVisible(false); await B.settle(100); // bloqueou a tela 30 ms depois; o relógio não anda (página congelada)
    ok('a nota chegou ao servidor ao esconder', lab.server.doc()['parei_' + HOJE] === 'parei na página 40');
    const ka = lab.server.log.filter((e) => e.dev === 'CEL' && e.keepalive); ok('foi pelo keepalive, abaixo de 60 KB e sem os trechos', ka.length === 1 && ka[0].bytes < 60000 && !('segments' in ka[0].push.settings), ka.map((e) => e.bytes));
    await B.setVisible(true); await sincroniza(lab, A, B);
    ok('ao voltar, os trechos sobem no envio normal', Object.values(lab.server.doc('segments') || {}).flat().length === 1700);
  },
  async 'fechar a tela com um plano que não cabe'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL', { preJs: 'window.__KA_LIMIT = 65536;' }); await plano(lab, A, B);
    await A.eval(() => { const D = loadH2(); for (let i = 0; i < 700; i++) D['wknote_x' + i] = 'á'.repeat(60); saveH2(D); }); await A.sync(1800); await B.pull();
    await B.click('#startBtn'); await B.sync(400);
    await B.eval(() => saveParei('nota')); await B.click('#pauseBtn'); await B.settle(20); await B.setVisible(false); await B.settle(200);
    ok('a pausa subiu', (lab.server.activeTimer() || {}).paused === true, lab.server.activeTimer());
    ok('o plano grande subiu pelo envio normal (página viva)', lab.server.doc()['parei_' + HOJE] === 'nota');
  },
  async 'sessão parada sem sinal sobe sozinha'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await B.click('#startBtn'); await B.sync(400); await lab.advance(20 * 60000, { jump: [B] });
    lab.server.offline.add('CEL'); await B.click('#stopBtn'); await B.sync(1800); ok('nada chegou sem sinal', lab.server.sessionRows().length === 0);
    await lab.advance(65000, { run: [B] }); const tela = await B.eval(() => ({ chip: document.getElementById('accountChip').classList.contains('pend'), txt: document.getElementById('syncBtn').textContent }));
    ok('a tela avisa que ficou pendente', tela.chip && tela.txt === 'Envio pendente', tela);
    lab.server.offline.delete('CEL'); await lab.advance(65000, { run: [B] }); await B.settle(200);
    ok('a sessão subiu sozinha', lab.server.sessionRows().length === 1); ok('o "parei" subiu', (lab.server.activeTimer() || {}).stopped === true);
    ok('e o aviso sumiu', await B.eval(() => !document.getElementById('accountChip').classList.contains('pend') && document.getElementById('syncBtn').textContent === 'Sincronizado'));
    const n = nPush(lab, 'CEL'); await lab.advance(5 * 60000, { run: [B] }); ok('e parou de repetir', nPush(lab, 'CEL') === n, nPush(lab, 'CEL') - n);
  },
  async 'servidor recusando: espera crescente'(ok, lab) {
    const B = await lab.device('CEL'); await plano(lab, B);
    lab.server.fail.set('CEL', 413); await rot(B, 'mexer'); await B.sync(1800);
    // minuto a minuto: a resposta de cada tentativa é E/S real; uma hora simulada de uma vez só acaba antes de a 1ª resposta voltar em máquina rápida (dava 1 tentativa)
    const n = nPush(lab, 'CEL'); for (let i = 0; i < 60; i++) await lab.advance(60000, { run: [B] }); const k = nPush(lab, 'CEL') - n;
    ok('413 por 1 h: 2 a 8 tentativas, não 120', k >= 2 && k <= 8, k);
    await rot(B, 'acordar'); await B.sync(1800); ok('gesto novo tenta na hora', nPush(lab, 'CEL') === n + k + 1);
    lab.server.fail.delete('CEL'); await lab.advance(16 * 60000, { run: [B] }); ok('voltou a aceitar: subiu', !!lab.server.doc()['rot_' + HOJE + '_mexer']);
  },
  async 'envio leva só a novidade'(ok, lab) {
    const A = await lab.device('PC'); await plano(lab, A);
    await A.eval(() => { const s = {}; for (let i = 0; i < 1700; i++) { const k = '2026-' + String(6 + Math.floor(i / 280)).padStart(2, '0') + '-' + String(1 + (i % 28)).padStart(2, '0'); (s[k] = s[k] || []).push({ start: 1780000000000 + i * 7e6, end: 1780000000000 + i * 7e6 + 3e6, category: 'Trabalho' }); } localStorage.setItem('timerSegments', JSON.stringify(s)); pushToCloud(); }); await A.sync(1800); await lab.advance(150000, { run: [A] }); await rot(A, 'almoco'); await A.sync(1800); await lab.advance(90000, { run: [A] }); // a API repete uma vez o que mudou por último
    const mede = async (fn) => { const n = nPush(lab); await A.eval(fn); await A.sync(1800); const l = lab.server.pushes().slice(n); return { n: l.length, bytes: Math.max(...l.map((e) => e.bytes)), resp: Math.max(...l.map((e) => e.resp || 0)), ch: Object.keys(l[0].push.settings) }; };
    const p = await mede(() => toggleRotina(dateKey(new Date()), 'mexer'));
    ok('pílula: um envio, só h2Plan e _stamps, menos de 3 KB', p.n === 1 && p.bytes < 3000 && p.ch.sort().join() === '_stamps,h2Plan', p);
    ok('e a resposta não devolve o que acabou de ir', process.env.DUO_WORKER || p.resp < 3000, p.resp);
    await A.close(); await A.open(); await A.sync(1800);
    const q = await mede(() => toggleRotina(dateKey(new Date()), 'acordar')); ok('depois de reabrir continua enxuto', q.bytes < 3000, q);
    await lab.advance(24 * 3600000, { jump: [A] }); await A.sync(1800); const r = await mede(() => toggleRotina(dateKey(new Date()), 'telas')); ok('uma vez por dia vai completo', r.ch.includes('segments') || lab.server.pushes().slice(-6).some((e) => 'segments' in e.push.settings), r);
    ok('os trechos continuam no servidor', Object.values(lab.server.doc('segments')).flat().length === 1700);
  },
  async 'armazenamento cheio no meio do sync não perde a edição do outro'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await B.eval(() => { const o = Storage.prototype.setItem; window.__o = o; Storage.prototype.setItem = function (k, v) { if (k === 'timerH2Plan' || k === 'timerBase_h2Plan') throw new DOMException('cheio', 'QuotaExceededError'); return o.call(this, k, v); }; });
    await rot(A, 'almoco'); await A.sync(1800); await sincroniza(lab, A, B);
    ok('com o armazenamento cheio, a pílula não entrou', !(await doc(B))['rot_' + HOJE + '_almoco']);
    await B.eval(() => { Storage.prototype.setItem = window.__o; }); await sincroniza(lab, A, B);
    ok('liberou espaço: entrou no pull seguinte', !!(await doc(B))['rot_' + HOJE + '_almoco']);
  },
  async 'sem espaço só para o doc: a base não anda e a edição do outro fica'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B);
    await B.eval(() => { const o = Storage.prototype.setItem; window.__o = o; Storage.prototype.setItem = function (k, v) { if (k === 'timerH2Plan') throw new DOMException('cheio', 'QuotaExceededError'); return o.call(this, k, v); }; });
    await rot(A, 'almoco'); await A.sync(1800); for (let i = 0; i < 3; i++) await sincroniza(lab, A, B);
    await B.eval(() => { Storage.prototype.setItem = window.__o; }); await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' ainda tem a pílula', !!D['rot_' + HOJE + '_almoco']);
  },
  async 'resposta perdida, desfeito e mais 5 gestos sem sinal: continua desfeito'(ok, lab) {
    const A = await lab.device('CEL'), B = await lab.device('PC'); await plano(lab, B, A);
    lab.server.dropResp.add('CEL'); await rot(A, 'mexer'); await A.sync(1800); lab.server.dropResp.clear(); lab.server.offline.add('CEL');
    ok('o servidor gravou sem o app saber', !!lab.server.doc()['rot_' + HOJE + '_mexer']);
    await rot(A, 'mexer'); await A.sync(1800); for (const k of ['sono', 'almoco', 'telas', 'revisao', 'acordar']) { await rot(A, k); await A.sync(1800); }
    lab.server.offline.clear(); for (let i = 0; i < 3; i++) await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' desmarcada', !D['rot_' + HOJE + '_mexer'] && !!D['rot_' + HOJE + '_revisao']);
  },
  async 'fechou antes da resposta, reabriu e desfez antes do pull: continua desfeito'(ok, lab) {
    const A = await lab.device('CEL'), B = await lab.device('PC'); await plano(lab, B, A);
    lab.server.hold('CEL', 'sync', 'after'); await rot(A, 'mexer'); await A.settle(20); await A.closeWithPagehide(); ok('o flush chegou', !!lab.server.doc()['rot_' + HOJE + '_mexer']);
    const h = lab.server.hold('CEL', 'snapshot', 'before'); await A.open(); await rot(A, 'mexer'); h.release(); await A.settle(300);
    for (let i = 0; i < 3; i++) await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' desmarcada', !D['rot_' + HOJE + '_mexer']);
  },
  async 'mover tópico num aparelho e escrever na mesma semana no outro'(ok, lab) {
    const A = await lab.device('PC'), B = await lab.device('CEL'); await plano(lab, A, B); lab.server.offline.add('CEL');
    await A.eval(() => { const D = loadH2(); D.wkw_1 = 'Modelo ORVR3 ~8h'; D.wkw_2 += '\nLeitura do ITR ~3h'; saveH2(D); }); await A.sync(1800);
    await B.eval(() => { const D = loadH2(); D.wkw_1 += '\nNota ~1h'; saveH2(D); }); await B.sync(1800);
    lab.server.offline.clear(); for (let i = 0; i < 3; i++) await sincroniza(lab, A, B);
    for (const [q, D] of await copias(lab, A, B)) ok(q + ' sem tópico repetido e com o novo', D.wkw_1 === 'Modelo ORVR3 ~8h\nNota ~1h' && D.wkw_2 === 'Valuation ~6h\nLeitura do ITR ~3h', [D.wkw_1, D.wkw_2]);
  },
  async 'XP certo no primeiro pull de um aparelho novo'(ok, lab) {
    const A = await lab.device('PC');
    await A.eval(() => { const b = new Date(); b.setHours(8, 0, 0, 0); for (let i = 1; i <= 3; i++) saveSession('CFA', 3600000, null, b.getTime() + i * 3600000 * 1.2); }); await A.sync(1800);
    const h = lab.server.hold('CEL', 'snapshot', 'after'); const B = await lab.device('CEL'); h.release(); await B.settle(200);
    const v = await B.eval(() => ({ tela: document.getElementById('xpHoje').textContent, verdade: dayXpInfo(dateKey(new Date()), { history: loadHistory(), D: loadH2(), plan: loadWeekPlan(), sessions: loadSessions() }, 0, null).xp, toast: (document.querySelector('#recordToast') || {}).textContent || '', lvl: localStorage.getItem('timerLastLevel'), nivel: computeXp().level }));
    ok('XP da tela = XP do histórico', v.verdade > 0 && v.tela.replace(/\D/g, '') === String(v.verdade), v);
    ok('aparelho novo não comemora "subiu de nível"', !/nível/.test(v.toast) && Number(v.lvl) === v.nivel, v);
  },
};

// Convivência com a versão anterior, ainda aberta no outro aparelho
const MISTO = {
  async 'versão anterior no outro aparelho'(ok, lab, velho) {
    const A = await lab.device('NOVO'), B = await lab.device('V178', { app: velho }); ok('B é mesmo a versão anterior', (await B.eval(() => typeof b3Base)) === 'undefined');
    await plano(lab, A, B); ok('ela recebeu o plano do novo', /ORVR3/.test((await doc(B)).wkw_1 || ''));
    await rot(B, 'almoco'); await B.sync(1800); await sincroniza(lab, A, B); ok('o novo recebeu a pílula dela', !!(await doc(A))['rot_' + HOJE + '_almoco']);
    await rot(A, 'mexer'); await A.sync(1800); await sincroniza(lab, A, B); ok('ela recebeu a edição do novo', !!(await doc(B))['rot_' + HOJE + '_mexer']);
    await rot(B, 'telas'); await B.sync(1800); await rot(A, 'revisao'); await A.sync(1800); await sincroniza(lab, A, B);
    const D = lab.server.doc(); ok('o novo não apaga a edição dela', !!D['rot_' + HOJE + '_telas'] && !!D['rot_' + HOJE + '_revisao']);
    const n = nPush(lab), s = lab.server.stamp(); await lab.advance(10 * 60000, { run: [A, B] });
    ok('sem pingue-pongue em 10 min', nPush(lab) === n && lab.server.stamp() === s, nPush(lab) - n); ok('três cópias iguais', igual(D, await doc(A)) && igual(D, await doc(B)));
  },
  async 'atualizar com edição pendente'(ok, lab, velho) {
    const A = await lab.device('PC', { app: velho }), B = await lab.device('CEL', { app: velho }); await plano(lab, A, B);
    lab.server.offline.add('CEL'); await rot(B, 'mexer'); await B.sync(1800); await B.close(); lab.server.offline.delete('CEL');
    B.opts.app = APP(); await B.open(); await B.sync(1800);
    ok('é a versão nova, com base', await B.eval(() => typeof b3Base !== 'undefined' && b3Base('h2Plan').s > 0)); ok('a edição pendente subiu na abertura', !!lab.server.doc()['rot_' + HOJE + '_mexer']);
    await A.close(); purga(lab, (D) => { delete D.wkw_2; }); A.opts.app = APP(); await A.open(); await A.sync(1800); const a = await doc(A);
    ok('aparelho atrasado adota o servidor, não ressuscita', !('wkw_2' in a) && !('wkw_2' in lab.server.doc()) && !!a['rot_' + HOJE + '_mexer']);
  },
  async 'voltar para a versão anterior e retornar'(ok, lab, velho) {
    const A = await lab.device('PC'); await plano(lab, A); await rot(A, 'almoco'); await A.sync(1800);
    A.opts.app = velho; await A.close(); await A.open(); await A.sync(1800); await rot(A, 'mexer'); await A.sync(1800);
    ok('a anterior lê e grava', !!lab.server.doc()['rot_' + HOJE + '_mexer'] && !!lab.server.doc()['rot_' + HOJE + '_almoco']);
    await rot(A, 'almoco'); await A.sync(1800); A.opts.app = APP(); await A.close(); await A.open(); await A.sync(1800); await sincroniza(lab, A);
    const D = lab.server.doc(); ok('de volta à nova: o desmarcado não ressuscita', !D['rot_' + HOJE + '_almoco'] && !!D['rot_' + HOJE + '_mexer']);
  },
};
const cena = (nome, fn, misto) => ({ nome, async run(ok) {
  const velho = misto ? appVelho() : null;
  if (misto && !velho) { ok('pulado: sem a versão anterior (DUO_VELHO ou histórico do git)', true); return; }
  const lab = await launch({ start: INICIO, juntos: true });
  try { await fn(ok, lab, velho); ok('sem erro de página', lab.devs.every((d) => !d.errors.length), lab.devs.flatMap((d) => d.errors)); } finally { await lab.close(); }
} });
module.exports = [...Object.entries(T).map(([n, f]) => cena('plano: ' + n, f)), ...Object.entries(MISTO).map(([n, f]) => cena('versões: ' + n, f, true))];
