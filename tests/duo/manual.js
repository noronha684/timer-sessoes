// Sessão manual com dois aparelhos: dois blocos na mesma hora não podem virar um só no servidor.
const { launch } = require('./duo');
const lanca = async (d, o) => { await d.click('#manualSessionBtn'); const r = await d.eval((x) => {
  const g = (i) => document.getElementById(i), pre = g('manualMinutesInput').value; g('manualMinutesInput').value = String(x.min);
  if (x.data) { g('manualDateInput').value = x.data; g('manualDateInput').dispatchEvent(new Event('change')); g('manualTimeInput').value = x.hora; }
  const tags = [...g('manualTagSelect').options].map((p) => p.value); if (x.tag) g('manualTagSelect').value = x.tag;
  let al = null; const oa = window.alert; window.alert = (t) => { al = t; }; g('saveManualBtn').click(); window.alert = oa;
  const aberto = g('manualModal').classList.contains('active'); if (aberto) g('manualModalClose').click(); return { pre, tags, al, aberto };
}, o); await d.settle(120); return r; };
module.exports = [{ nome: 'manual: blocos na mesma hora e etiqueta do plano', async run(ok) {
  const lab = await launch({ start: '2027-01-05T10:00' });
  try {
    const PC = await lab.device('PC'), CEL = await lab.device('CEL');
    await PC.eval(() => { const D = loadH2(); D.planStart = '2027-01-04'; D.planWeeks = 26; D.wkw_1 = 'Modelo ORVR3 ~8h\nLeitura do ITR ~3h'; saveH2(D); h2ApplyPlanConfig(); const D2 = loadH2(); D2[h2TopicKey(1, 'Leitura do ITR ~3h')] = true; saveH2(D2); }); await PC.sync(1700);
    const q = { data: '2027-01-04', hora: '19:10' };
    const a = await lanca(PC, { ...q, min: 50, tag: 'Leitura do ITR' }); await lanca(PC, { ...q, min: 30 }); await lanca(PC, { ...q, min: 50 });
    const t = await lanca(PC, { min: 1500 }); await PC.sync(); await CEL.pull();
    ok('abre com a duração do timer e oferece o bloco já concluído', a.pre === '60' && a.tags.includes('Leitura do ITR'), a);
    ok('1500 min é recusado', !!t.al && t.aberto, t);
    const l = lab.server.sessionRows(); ok('os três blocos no servidor, 130 min', l.length === 3 && lab.server.totalMs() === 130 * 60000 && l.some((x) => x.subcategory === 'Leitura do ITR'), l);
    ok('e no outro aparelho', (await CEL.st()).sessions.reduce((x, y) => x + y.min, 0) === 130);
    ok('sem erro de página', ![...PC.errors, ...CEL.errors].length, [...PC.errors, ...CEL.errors]);
  } finally { await lab.close(); }
} }, { nome: 'folga: encurtar o "até" devolve a meta dos dias a mais', async run(ok) {
  const lab = await launch({ start: '2027-01-05T10:00' });
  try {
    const A = await lab.device('PC');
    const r = await A.eval(() => {
      const at = () => Object.keys(loadH2()).filter((k) => k.startsWith('folga_')).map((k) => k.slice(-2)).sort().join(), out = [];
      const ate = (v) => { const e = document.getElementById('folgaAte'); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); out.push(at()); }, liga = () => { document.getElementById('folgaBtn').click(); out.push(at()); };
      openDayModal('2027-01-06'); liga(); ate('2027-01-15'); ate('2027-01-08'); ate(''); ate('2027-01-07'); liga(); return out;
    });
    ok('dias de folga a cada passo', JSON.stringify(r) === JSON.stringify(['06', '06,07,08,11,12,13,14,15', '06,07,08', '06', '06,07', '']), r);
    ok('sem erro de página', !A.errors.length, A.errors);
  } finally { await lab.close(); }
} }];

