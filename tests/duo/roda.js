// Testes de dois aparelhos: o app real em dois navegadores + o worker.js real num banco em memória.
//   node --no-warnings tests/duo/roda.js [parte do nome,outra] [-v] [--jobs 3]
//   DUO_APP=<index.html>    testa outro app (contraprova: a versão anterior tem de falhar)
//   DUO_WORKER=<worker.js>  testa contra outra API (app novo com a API antiga e vice-versa)
//   DUO_VELHO=<index.html>  versão anterior dos cenários "versões:" (padrão: a v178 do git)
// Precisa do Playwright, por isso fica fora do smoke. Sai com código 1 se algo falhar.
const { fim } = require('./duo');
const cenas = ['./blobs', './sessoes', './manual'].flatMap((m) => { try { return require(m); } catch (e) { if (e.code === 'MODULE_NOT_FOUND' && e.message.includes(m)) return []; throw e; } });
const arg = process.argv.slice(2), v = arg.includes('-v'), i = arg.indexOf('--jobs'), jobs = i >= 0 ? Number(arg[i + 1]) : 3;
const filtro = arg.filter((a, k) => !a.startsWith('-') && k !== (i >= 0 ? i + 1 : -1)).join(' ').split(',').map((s) => s.trim()).filter(Boolean);
const fila = cenas.filter((c) => !filtro.length || filtro.some((f) => c.nome.includes(f)));
let total = 0, falhas = 0;
async function uma(c) {
  const res = [], t0 = Date.now();
  const ok = (q, cond, extra) => { total++; if (!cond) falhas++; res.push((cond ? '    ok    ' : '    FALHA ') + q + (cond && !v ? '' : extra === undefined ? '' : '  ' + JSON.stringify(extra).slice(0, 400))); };
  try { await c.run(ok); } catch (e) { ok('rodou até o fim', false, String((e && e.stack) || e).slice(0, 400)); }
  const ruim = res.some((r) => r.includes('FALHA'));
  console.log(`${ruim ? 'FALHA' : 'ok   '} ${c.nome} (${res.length}, ${((Date.now() - t0) / 1000).toFixed(0)} s)${ruim || v ? '\n' + res.join('\n') : ''}`);
}
(async () => {
  await Promise.all(Array.from({ length: Math.min(jobs, fila.length) }, async () => { while (fila.length) await uma(fila.shift()); }));
  await fim();
  console.log(`\nDOIS APARELHOS: ${total - falhas} de ${total} passam`);
  process.exit(falhas || !total ? 1 : 0);
})();
