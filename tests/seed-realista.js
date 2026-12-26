// Seed do laboratório (tests/lab.js): dados FICTÍCIOS com a forma do uso real — ~6 meses de
// sessões, grade de 8h nos dias úteis, plano H1/2027 com tópicos e estimativas, tracker de
// balanços, eventos e rotina. Roda ANTES do app, com o relógio já simulado; é determinístico
// (PRNG com semente fixa) para que dois screenshots da mesma data saiam iguais.
(function () {
  if (localStorage.getItem('timerLabSeeded')) return;
  let s = 20270104;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const pad = (n) => String(n).padStart(2, '0');
  const dk = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const now = new Date();
  const today0 = new Date(now); today0.setHours(0, 0, 0, 0);

  // ---- Sessões e histórico: 06/jul/2026 até ontem (+ a manhã de hoje, se já passou) ----
  const history = {}, sessions = {};
  const TAGS = ['Modelo ORVR3', 'Iniciação Orizon', 'Prévia 3T26', 'Modelo MOTV3', 'Nota ECOR3', 'Leitura setorial', ''];
  const addSession = (key, cat, dur, endMs, tag) => {
    const rec = { category: cat, durationMs: dur, at: endMs };
    if (tag) rec.subcategory = tag;
    (sessions[key] = sessions[key] || []).push(rec);
    history[key] = history[key] || {};
    history[key][cat] = (history[key][cat] || 0) + dur;
  };
  for (let d = new Date(2026, 6, 6); d <= today0; d.setDate(d.getDate() + 1)) {
    const dow = d.getDay(), key = dk(d), weekend = dow === 0 || dow === 6;
    const isToday = d.getTime() === today0.getTime();
    if (!weekend && rnd() < 0.06) continue;      // dia zerado
    if (weekend && rnd() < 0.7) continue;        // a maioria dos fins de semana é folga
    let t = new Date(d); t.setHours(8, 20 + Math.floor(rnd() * 25), 0, 0);
    const n = weekend ? 1 + Math.floor(rnd() * 2) : 4 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      const dur = pick([25, 50, 50, 60, 60, 60]) * 60000;
      const cat = weekend || (i === n - 1 && rnd() < 0.25) ? 'CFA' : 'Trabalho';
      const end = new Date(t.getTime() + dur);
      if (end.getHours() >= 21) break;
      if (isToday && end.getTime() > now.getTime() - 5 * 60000) break; // hoje: só o que já acabou
      addSession(key, cat, dur, end.getTime(), cat === 'Trabalho' ? pick(TAGS) : '');
      t = new Date(end.getTime() + (5 + Math.floor(rnd() * 40)) * 60000);
      if (t.getHours() === 12) t.setHours(13, 10, 0, 0); // almoço
    }
  }
  localStorage.setItem('timerHistory', JSON.stringify(history));
  localStorage.setItem('timerSessions', JSON.stringify(sessions));
  localStorage.setItem('timerCategories', JSON.stringify(['CFA', 'Trabalho']));
  localStorage.setItem('timerSelectedCategory', 'Trabalho');
  localStorage.setItem('timerWeekPlan', JSON.stringify({ Trabalho: [8, 8, 8, 8, 8, 0, 0] }));

  // ---- Plano H1/2027 (26 semanas a partir de 04/jan/2027) ----
  const D = { planStart: '2027-01-04', planWeeks: 26 };
  const W = {
    1: ['Iniciação Orizon: tese e drivers ~6h', 'Modelo ORVR3: receita por aterro ~8h', 'Leitura do ITR 3T26 da Orizon ~3h', 'Revisão semanal'],
    2: ['Modelo ORVR3: custos e capex ~10h', 'Valuation ORVR3 (DCF) ~6h', 'Reunião com o RI da Orizon 14/01 ~1h'],
    3: ['Relatório de iniciação ORVR3: rascunho ~12h', 'Checagem do modelo com o sênior ~2h'],
    4: ['Relatório de iniciação ORVR3: versão final ~8h', 'Prévia 4T26: SAPR11, CPLE3, AXIA3 ~6h'],
    5: ['Prévias 4T26: ISAE4, EGIE3, MOTV3 ~9h', 'Modelo MOTV3: tráfego por concessão ~8h'],
    6: ['Carnaval (09 e 10/fev): semana curta', 'Modelo MOTV3: capex e dívida ~10h'],
    7: ['Resultado EGIE3 18/02 ~4h', 'Resultado MOTV3 24/02 ~5h', 'Nota MOTV3 ~3h'],
    8: ['Resultados SAPR11, ISAE4, CPLE3, AXIA3 25/02 ~14h', 'Atualizar comps de saneamento ~3h'],
  };
  const TYPES = { 1: 'Empresa nova', 2: 'Empresa nova', 3: 'Empresa nova', 4: 'Empresa nova', 5: 'Balanços', 6: 'Deep work', 7: 'Balanços', 8: 'Balanços' };
  Object.keys(W).forEach((n) => { D['wkw_' + n] = W[n].join('\n'); D['wkt_' + n] = TYPES[n]; });
  D.wkanchor_1 = 'Modelo ORVR3: receita por aterro ~8h';
  D.earnTracker = [
    { id: 'lab1', tk: 'EGIE3', dt: '2027-02-18', preview: false, call: false, modelo: false, nota: false },
    { id: 'lab2', tk: 'MOTV3', dt: '2027-02-24', preview: false, call: false, modelo: false, nota: false },
    { id: 'lab3', tk: 'SAPR11', dt: '2027-02-25', preview: false, call: false, modelo: false, nota: false },
    { id: 'lab4', tk: 'ORVR3', dt: '2027-03-24', preview: false, call: false, modelo: false, nota: false },
  ];
  D.waiting = [{ id: 'labw1', text: 'RI da Orizon: abertura de receita por aterro', who: 'RI Orizon', since: dk(new Date(today0.getTime() - 4 * 86400000)) }];
  D.rewards = [{ id: 'labr1', lvl: 12, text: 'Jantar fora', done: false }];
  // rotina e contratos dos últimos 10 dias úteis
  for (let i = 1, marked = 0; marked < 10 && i < 30; i++) {
    const d = new Date(today0.getTime() - i * 86400000);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const k = dk(d);
    ['acordar', 'sono', 'mexer', 'almoco'].forEach((id) => { if (rnd() < 0.75) D['rot_' + k + '_' + id] = 1; });
    if (rnd() < 0.5) D['contrato_' + k] = 6;
    marked++;
  }
  const yest = new Date(today0.getTime() - 86400000);
  D['parei_' + dk(yest)] = 'Receita por aterro até Paulínia; falta o contrato de Jaboatão e a curva de biometano.';
  localStorage.setItem('timerH2Plan', JSON.stringify(D));

  // ---- Eventos do calendário ----
  const ev = {};
  const addEv = (key, rec) => { (ev[key] = ev[key] || []).push(rec); };
  addEv('2027-01-14', { id: 'labe1', text: 'Reunião com o RI da Orizon', time: '10:00', cat: 'trabalho', done: false });
  addEv('2027-01-22', { id: 'labe2', text: 'Sessão pública ANEEL: revisão da Light', time: '14:00', cat: 'trabalho', done: false });
  addEv(dk(today0), { id: 'labe3', text: 'Academia', time: '19:30', cat: 'saude', done: false });
  localStorage.setItem('timerEvents', JSON.stringify(ev));

  // ---- Sono (Whoop) dos últimos 14 dias ----
  const sl = {};
  for (let i = 1; i <= 14; i++) {
    const d = new Date(today0.getTime() - i * 86400000);
    sl[dk(d)] = { durationMin: 380 + Math.floor(rnd() * 90), source: 'whoop', at: d.getTime() + 7 * 3600000, recovery: 35 + Math.floor(rnd() * 60) };
  }
  localStorage.setItem('timerSleep', JSON.stringify(sl));

  localStorage.setItem('timerLabSeeded', '1');
})();
