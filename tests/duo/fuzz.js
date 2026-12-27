// Teste adversarial: 3 aparelhos com o app REAL, worker REAL. Gestos aleatórios (chave própria de cada
// aparelho, linhas criadas/apagadas por qualquer um), sem sinal, resposta perdida depois de gravada,
// aba escondida, recarga. No fim todos voltam e o resultado é conferido contra o oráculo.
//   node --no-warnings tests/duo/fuzz.js [sementes=6] [passos=70] [perdeResposta=0|1]
const duo = require('./duo');
const N = Number(process.argv[2] || 6), PASSOS = Number(process.argv[3] || 70), PERDE = process.argv[4] === '1';
const limpa = (D) => { const o = { ...D }; delete o._t; return o; };
const ord = (v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ord(v[k])])) : Array.isArray(v) ? v.map(ord) : v;
const J = (D) => JSON.stringify(ord(limpa(D || {})));
(async () => {
  let ruins = 0;
  const INI = Number(process.env.SEMENTE || 1);
  for (let seed = INI; seed < INI + N; seed++) {
    let s = seed * 7919; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; const pick = (a) => a[Math.floor(rnd() * a.length)];
    const lab = await duo.launch({ start: '2027-01-05T10:00' });
    const devs = []; for (const n of ['A', 'B', 'C']) devs.push(await lab.device(n));
    const passa = (ms) => lab.advance(ms, { run: devs.filter((d) => d.page) });
    await devs[0].eval(() => { const D = loadH2(); D.planStart = '2027-01-04'; D.planWeeks = 26; D.earnTracker = []; saveH2(D); }); await passa(1800); for (const d of devs) await d.pull();
    const dono = {}, linhas = new Map(), evs = new Map(); let k = 0; const hist = [];
    for (let i = 0; i < PASSOS; i++) {
      const d = pick(devs), r = rnd();
      if (r < 0.34) { const key = 'te_' + d.name + Math.floor(rnd() * 4); const val = rnd() < 0.3 ? null : i; dono[key] = val; hist.push(d.name + ':' + key + '=' + val); await d.eval(([kk, v]) => { const D = loadH2(); if (v == null) delete D[kk]; else D[kk] = v; saveH2(D); }, [key, val]); }
      else if (r < 0.46) { const id = 'e' + (++k) + d.name; linhas.set(id, true); hist.push(d.name + ':+' + id); await d.eval((id_) => { const D = loadH2(); D.earnTracker = (D.earnTracker || []).concat([{ id: id_, tk: id_, dt: '2027-02-18' }]); saveH2(D); }, id); }
      else if (r < 0.53) { const vis = await d.eval(() => (loadH2().earnTracker || []).map((x) => x.id)); if (vis.length) { const id = pick(vis); linhas.set(id, false); hist.push(d.name + ':-' + id); await d.eval((id_) => { const D = loadH2(); D.earnTracker = D.earnTracker.filter((x) => x.id !== id_); saveH2(D); }, id); } }
      else if (r < 0.62) { const id = 'v' + (++k); evs.set(id, true); await d.eval((id_) => { const e = loadEvents(); (e['2027-01-08'] = e['2027-01-08'] || []).push({ id: id_, text: id_, done: false }); saveEvents(e); }, id); }
      else if (r < 0.70) { if (lab.server.offline.has(d.name)) lab.server.offline.delete(d.name); else lab.server.offline.add(d.name); }
      else if (r < 0.76 && PERDE) { if (lab.server.dropResp.has(d.name)) lab.server.dropResp.delete(d.name); else lab.server.dropResp.add(d.name); }
      else if (r < 0.84) { await d.setVisible(false); await d.setVisible(true); }
      else if (r < 0.88) { await d.closeWithPagehide(); await d.open(); }
      if (rnd() < 0.55) await passa(pick([200, 900, 1700, 5000, 31000]));
    }
    lab.server.offline.clear(); lab.server.dropResp.clear();
    for (let i = 0; i < 5; i++) await passa(31000);
    const n0 = lab.server.pushes().length; for (let i = 0; i < 4; i++) await passa(31000); const extra = lab.server.pushes().length - n0;
    const S = JSON.parse(lab.server.settings.get('h2Plan').value), docs = []; for (const d of devs) docs.push(await d.eval(() => loadH2()));
    const E = JSON.parse(lab.server.settings.get('events').value || '{}');
    const conv = docs.every((D) => J(D) === J(S));
    const perdidas = Object.entries(dono).filter(([key, v]) => (v == null ? key in S : S[key] !== v)).map(([key, v]) => key + ' esperado ' + v + ' veio ' + S[key]);
    const ids = new Set((S.earnTracker || []).map((x) => x.id));
    const sumiram = [...linhas].filter(([id, v]) => v && !ids.has(id)).map((x) => x[0]), voltaram = [...linhas].filter(([id, v]) => !v && ids.has(id)).map((x) => x[0]);
    const evSum = [...evs.keys()].filter((id) => !(E['2027-01-08'] || []).some((x) => x.id === id));
    const errs = devs.flatMap((d) => d.errors);
    const bom = conv && !perdidas.length && !sumiram.length && !evSum.length && !errs.length && !extra && (PERDE || !voltaram.length);
    if (!bom) ruins++;
    console.log(`semente ${seed}: ${bom ? 'ok   ' : 'FALHA'} convergiu=${conv} edições=${hist.length} linhas=${linhas.size} eventos=${evs.size} pushes=${n0} pushesParado=${extra} perdidas=${JSON.stringify(perdidas)} sumiram=${sumiram} voltaram=${voltaram} evSumiram=${evSum} erros=${errs.length ? errs[0] : 0}`);
    await lab.close();
  }
  console.log(ruins ? `FUZZ: FALHOU em ${ruins}/${N}` : `FUZZ: OK em ${N}/${N}`);
  process.exit(ruins ? 1 : 0);
})();
