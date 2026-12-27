#!/usr/bin/env node
// Laboratório do site: abre o app (Firebase stubado, API mockada) em data, fuso, aparelho e
// dados escolhidos, e devolve erros de console, o valor de uma expressão e/ou um screenshot.
// Complementa o tests/smoke.js (que roda os cenários na data real e não depende de nada):
// este aqui PRECISA do Playwright (`npm i -g playwright` ou o do ambiente).
//
//   node tests/lab.js --date 2027-01-04T09:30 --device "iPhone 15" --tab plano --shot out.png
//   node tests/lab.js --date 2027-02-09T10:00 --smoke            (cenários numa data simulada)
//   node tests/lab.js --seed realista --eval "computeXp().level" (expressão avaliada na página)
//
// Opções:
//   --date ISO          data/hora LOCAL (fuso --tz) em que o app "acorda". Padrão: agora.
//   --tz ID             fuso do navegador. Padrão: America/Sao_Paulo.
//   --device NOME       aparelho do Playwright ("iPhone 15", "iPhone SE", "Pixel 7"...).
//   --viewport LxA      janela (padrão 460x900 = o do smoke). Ignorado com --device.
//   --seed NOME         realista (padrão) | vazio. `realista` = tests/seed-realista.js.
//   --seed-file ARQ     JS extra injetado depois do seed (roda antes do app, relógio já simulado).
//   --guest             conta de convidado (whoami → owner:false).
//   --tab NOME          timer | plano | history | agenda | cal | semestre.
//   --h2 SECAO          seção da aba Semestre (okrs, cobertura, tiers, scorecard, calendario,
//                       regulatorio, plano, fechamento).
//   PASSOS (rodam NA ORDEM em que aparecem na linha de comando, e podem se repetir):
//   --eval JS           expressão/trecho avaliado na página (pode ser async). O valor de cada
//                       --eval sai em "eval" (um só) ou "evals" (lista, na ordem).
//   --eval-file ARQ     idem, lido de arquivo.
//   --advance DURAÇÃO   avança o relógio simulado ("30:00", "02:00:00"); exige --date.
//   --click SELETOR     clique real (com gesto do usuário) no primeiro elemento que casa.
//   --wait MS           espera real em ms (deixa timers e renders assentarem).
//   --shot ARQ.png      screenshot naquele ponto (use --full para a página inteira).
//   Ex.: --eval "document.querySelector('#startBtn').click()" --advance 12:00 --shot a.png
//   --smoke             injeta tests/scenario.js e imprime o resultado dos cenários.
//   --standalone        simula PWA instalado (display-mode: standalone + navigator.standalone).
//   --keep              não apaga o fixture temporário (imprime o caminho).
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes('--' + n);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] != null ? argv[i + 1] : d; };

function loadPlaywright() {
  const tries = ['playwright', '/opt/node-tools/node_modules/playwright'];
  for (const t of tries) { try { return require(t); } catch {} }
  console.error('lab: Playwright não encontrado. Instale com `npm i -g playwright` (o smoke.js não precisa dele).');
  process.exit(2);
}

function tzOffsetIso(tz, isoLocal) {
  // Converte "AAAA-MM-DDTHH:MM[:SS]" no fuso `tz` para um instante absoluto (Date).
  const base = new Date(isoLocal.length <= 16 ? isoLocal + ':00Z' : isoLocal + 'Z');
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const parts = Object.fromEntries(fmt.formatToParts(base).filter(p => p.type !== 'literal').map(p => [p.type, +p.value]));
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
  return new Date(base.getTime() - (asUtc - base.getTime()));
}

function buildFixture({ seed, seedFile, guest, smoke, standalone }) {
  let html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  html = html.replace(/<script type="module">[\s\S]*?<\/script>/, '');
  html = html.replace(/navigator\.serviceWorker\.register\([^)]*\)/g, 'Promise.resolve()');
  // o beacon do Cloudflare não existe fora do ar (só suja o log de rede)
  html = html.replace(/<script defer src="https:\/\/static\.cloudflareinsights\.com[^>]*><\/script>/, '');
  let head = fs.readFileSync(path.join(__dirname, 'stub.js'), 'utf8');
  if (guest) head += "\n;(function(){const f=window.fetch;window.fetch=function(u,o){if(String(u).includes('/api/whoami'))return Promise.resolve(new Response(JSON.stringify({uid:'test-uid',owner:false}),{status:200,headers:{'Content-Type':'application/json'}}));return f(u,o);};try{localStorage.setItem('timerIsOwner','0');}catch(e){}})();";
  if (standalone) head += "\n;(function(){try{Object.defineProperty(navigator,'standalone',{get:()=>true});}catch(e){}const mm=window.matchMedia.bind(window);window.matchMedia=function(q){const r=mm(q);if(/display-mode:\\s*standalone/.test(q)){return {matches:true,media:q,onchange:null,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){},dispatchEvent(){return false;}};}return r;};})();";
  if (seed === 'realista') head += '\n' + fs.readFileSync(path.join(__dirname, 'seed-realista.js'), 'utf8');
  if (seedFile) head += '\n' + fs.readFileSync(path.resolve(seedFile), 'utf8');
  // <base>: o fixture mora em tests/.lab/, mas ícones, manifest e vendor/ continuam vindo de public/
  const base = '<base href="file://' + path.join(ROOT, 'public').replace(/\\/g, '/') + '/">';
  html = html.replace('<head>', '<head>\n' + base + '\n<script>/* LAB STUB + SEED */\n' + head + '\n</script>');
  if (smoke) {
    const sc = fs.readFileSync(path.join(__dirname, 'scenario.js'), 'utf8');
    // cenários por arquivo (tests/cenarios/*.js), como no smoke.js
    const cdir = path.join(__dirname, 'cenarios');
    const extras = fs.existsSync(cdir) ? fs.readdirSync(cdir).filter((f) => f.endsWith('.js')).sort()
      .map((f) => '<script>/* CENARIO ' + f + ' */\n' + fs.readFileSync(path.join(cdir, f), 'utf8') + '\n</script>\n').join('') : '';
    html = html.replace('</body>', extras + '<script>/* SMOKE SCENARIO */\n' + sc + '\n</script>\n</body>');
  }
  // um fixture por execução (nome único): várias instâncias podem rodar ao mesmo tempo.
  // Fica em tests/.lab/ (ignorado pelo git) — NUNCA em public/, que é o que vai pro ar.
  const dir = path.join(__dirname, '.lab');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `fixture-${process.pid}-${Date.now().toString(36)}.html`);
  fs.writeFileSync(out, html);
  return out;
}

(async () => {
  const { chromium, devices } = loadPlaywright();
  const tz = opt('tz', 'America/Sao_Paulo');
  const seed = opt('seed', 'realista');
  const fixture = buildFixture({ seed, seedFile: opt('seed-file'), guest: flag('guest'), smoke: flag('smoke'), standalone: flag('standalone') });
  const cleanup = () => { if (!flag('keep')) { try { fs.unlinkSync(fixture); } catch {} } else console.error('fixture:', fixture); };
  let browser;
  try {
    const launchOpts = { args: ['--no-sandbox', '--disable-dev-shm-usage'] };
    if (process.env.CHROME_BIN) launchOpts.executablePath = process.env.CHROME_BIN;
    browser = await chromium.launch(launchOpts);
    const devName = opt('device');
    if (devName && !devices[devName]) { console.error('lab: aparelho desconhecido:', devName); process.exit(2); }
    const vp = (opt('viewport', '460x900')).split('x').map(Number);
    const ctxOpts = devName
      ? { ...devices[devName] }
      : { viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: flag('shot') ? 2 : 1 };
    ctxOpts.timezoneId = tz;
    ctxOpts.locale = 'pt-BR';
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    const errors = [], logs = [];
    page.on('pageerror', (e) => errors.push(String(e && e.stack || e).slice(0, 600)));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text().slice(0, 300)); });
    const dateArg = opt('date');
    if (dateArg) await page.clock.install({ time: tzOffsetIso(tz, dateArg) });
    const qs = [];
    if (opt('tab')) qs.push('tab=' + encodeURIComponent(opt('tab')));
    await page.goto('file://' + fixture + (qs.length ? '?' + qs.join('&') : ''), { waitUntil: 'load' });
    await page.waitForTimeout(700); // onAuthStateChanged do stub + 1º render
    const tab = opt('tab');
    if (tab) await page.evaluate((t) => { const el = document.querySelector('.tab[data-panel="' + t + '"]'); if (el && !el.classList.contains('active')) el.click(); }, tab);
    const h2 = opt('h2');
    if (h2) await page.evaluate((s) => { const el = document.querySelector('[data-h2sec="' + s + '"]'); if (el) el.click(); }, h2);
    const runEval = (src) => page.evaluate(async (src) => {
      try {
        const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
        let fn;
        try { fn = new AsyncFn('return (' + src + '\n);'); } catch { fn = new AsyncFn(src); }
        const v = await fn();
        return v === undefined ? null : JSON.parse(JSON.stringify(v));
      } catch (e) { return { __evalError: String(e && e.stack || e).slice(0, 800) }; }
    }, src);
    const evals = [];
    let shots = 0;
    const STEP = new Set(['eval', 'eval-file', 'advance', 'click', 'wait', 'shot']);
    for (let i = 0; i < argv.length; i++) {
      const name = argv[i].startsWith('--') ? argv[i].slice(2) : '';
      if (!STEP.has(name)) continue;
      const val = argv[++i];
      if (name === 'eval') evals.push(await runEval(val));
      else if (name === 'eval-file') evals.push(await runEval(fs.readFileSync(path.resolve(val), 'utf8')));
      else if (name === 'advance') {
        if (!dateArg) { console.error('lab: --advance exige --date'); process.exit(2); }
        await page.clock.fastForward(val);
        await page.waitForTimeout(120);
      }
      else if (name === 'click') await page.click(val, { timeout: 5000 }).catch((e) => errors.push('click ' + val + ': ' + String(e.message).split('\n')[0]));
      else if (name === 'wait') await page.waitForTimeout(+val || 0);
      else if (name === 'shot') {
        if (!shots) await page.waitForTimeout(600);
        const out = path.resolve(val);
        await page.screenshot({ path: out, fullPage: flag('full') });
        console.error('screenshot:', out);
        shots++;
      }
    }
    const code = evals.length > 0;
    const evalResult = evals.length === 1 ? evals[0] : evals;
    let smoke = null;
    if (flag('smoke')) {
      // os cenários usam sleeps reais: com o relógio simulado o tempo corre normalmente
      await page.waitForFunction(() => { const el = document.getElementById('smokeResult'); return el && el.textContent.trim().length > 2; }, null, { timeout: 120000 }).catch(() => {});
      smoke = await page.evaluate(() => { const el = document.getElementById('smokeResult'); try { return el ? JSON.parse(el.textContent) : null; } catch { return { raw: el && el.textContent.slice(0, 400) }; } });
    }
    if (!shots) await page.waitForTimeout(300);
    const metrics = await page.evaluate(() => ({
      now: new Date().toString(),
      url: location.search,
      scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      fontsLoaded: document.fonts ? [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family).filter((v, i, a) => a.indexOf(v) === i) : [],
    }));
    const outObj = { metrics, errors, console: logs.slice(0, 40) };
    if (code) outObj[evals.length === 1 ? 'eval' : 'evals'] = evalResult;
    if (smoke) outObj.smoke = smoke.fail ? { ok: smoke.ok, pass: Array.isArray(smoke.pass) ? smoke.pass.length : smoke.pass, fail: smoke.fail } : smoke;
    console.log(JSON.stringify(outObj, null, 1));
    await browser.close();
    cleanup();
    process.exit(errors.length || (smoke && smoke.fail && smoke.fail.length) ? 1 : 0);
  } catch (e) {
    console.error('lab: falhou —', e && e.stack || e);
    try { if (browser) await browser.close(); } catch {}
    cleanup();
    process.exit(2);
  }
})();
