// Laboratório de DOIS (ou mais) aparelhos: o index.html real em contextos separados do Chromium, cada
// um com relógio simulado, falando com o worker.js real (servidor.js). Precisa do Playwright.
//   const { launch } = require('./duo');
//   const lab = await launch({ start: '2027-01-04T10:00' });
//   const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
// O tempo só anda por lab.advance(ms, { run, jump }): `run` = aparelho acordado (todos os timers
// disparam); `jump` = só pula (cada timer vencido dispara uma vez, como aba escondida); quem não for
// citado está dormindo e só alcança o mundo com dev.wake().
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Servidor, RAIZ } = require('./servidor');

function playwright() {
  for (const t of ['playwright', '/opt/node-tools/node_modules/playwright']) { try { return require(t); } catch {} }
  console.error('duo: Playwright não encontrado. Instale com `npm i -g playwright`.'); process.exit(2);
}
const { chromium, devices } = playwright();
const APP = () => process.env.DUO_APP || path.join(RAIZ, 'public', 'index.html');
// Versão anterior do app, para os testes de versões misturadas (PC atualizado, celular ainda não).
// DUO_VELHO=<index.html>, senão a v178 do histórico do git; sem nenhum dos dois, esses testes são pulados.
let _velho;
function appVelho() {
  if (_velho !== undefined) return _velho;
  if (process.env.DUO_VELHO) return (_velho = process.env.DUO_VELHO);
  try {
    const txt = require('child_process').execFileSync('git', ['show', '4c5c2b7:public/index.html'], { cwd: RAIZ, maxBuffer: 32 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
    _velho = path.join(tmp(), 'v178.html'); fs.writeFileSync(_velho, txt);
  } catch { _velho = null; }
  return _velho;
}
let _tmp; const tmp = () => _tmp || (_tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timer-duo-')));
process.on('exit', () => { if (_tmp) fs.rmSync(_tmp, { recursive: true, force: true }); });

function instante(tz, iso) { // "AAAA-MM-DDTHH:MM" no fuso tz -> epoch
  const base = new Date(iso.length <= 16 ? iso + ':00Z' : iso + 'Z');
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(base).filter((x) => x.type !== 'literal').map((x) => [x.type, +x.value]));
  return base.getTime() - (Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - base.getTime());
}

const STUB = `(function () {
  window.firebaseConfig = null;
  const user = { uid: 'test-uid', email: 'duo@test.local', displayName: 'Duo', getIdToken: async () => 'test-token' }, cbs = [];
  window._fb = { auth: { currentUser: user }, onAuthStateChanged: (a, cb) => { cbs.push(cb); setTimeout(() => cb(user), 0); return () => {}; },
    signOut: async () => { window._fb.auth.currentUser = null; cbs.forEach((cb) => cb(null)); }, GoogleAuthProvider: function () {},
    signInWithPopup: async () => ({ user }), signInWithRedirect: async () => {}, createUserWithEmailAndPassword: async () => ({ user }), signInWithEmailAndPassword: async () => ({ user }), sendPasswordResetEmail: async () => {} };
  const real = window.fetch.bind(window);
  window.fetch = function (url, o) {
    const u = String(url);
    if (!u.includes('/api/')) return real(url, o);
    // limite de verdade do navegador para keepalive: ligado por window.__KA_LIMIT
    if (o && o.keepalive && window.__KA_LIMIT && new Blob([o.body || '']).size > window.__KA_LIMIT) return Promise.reject(new TypeError('Failed to fetch (keepalive acima do limite)'));
    return window.__srv(JSON.stringify({ dev: window.__DEV, url: u, method: (o && o.method) || 'GET', body: (o && o.body) || null, keepalive: !!(o && o.keepalive) })).then((t) => {
      const r = JSON.parse(t);
      if (r.netfail) throw new TypeError('Failed to fetch (simulado)');
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
    });
  };
})();`;
const _fix = new Map();
function fixture(arq) {
  if (_fix.has(arq)) return _fix.get(arq);
  let h = fs.readFileSync(arq, 'utf8').replace(/<script type="module">[\s\S]*?<\/script>/, '')
    .replace(/navigator\.serviceWorker\.register\([^)]*\)/g, 'Promise.resolve()')
    .replace(/<script defer src="https:\/\/static\.cloudflareinsights\.com[^>]*><\/script>/, '')
    .replace('<head>', '<head>\n<script>' + STUB + '</script>');
  const out = path.join(tmp(), 'fx' + _fix.size + '.html');
  fs.writeFileSync(out, h); _fix.set(arq, out);
  return out;
}

class Aparelho {
  constructor(lab, name, opts) { this.lab = lab; this.name = name; this.opts = opts || {}; this.skew = this.opts.skewMs || 0; }
  async open() {
    const lab = this.lab;
    if (!this.ctx) {
      const c = this.opts.device ? { ...devices[this.opts.device] } : { viewport: { width: 460, height: 900 } };
      this.ctx = await lab.browser.newContext({ ...c, timezoneId: lab.tz, locale: 'pt-BR' });
      await this.ctx.exposeFunction('__srv', (t) => lab.server.handle(t));
      await this.ctx.addInitScript(`window.__DEV = ${JSON.stringify(this.name)}; ${this.opts.guest ? "try{localStorage.setItem('timerIsOwner','0');}catch(e){}" : ''} ${this.opts.preJs || ''}`);
      if (this.opts.guest) lab.server.guests.add(this.name);
    }
    this.page = await this.ctx.newPage();
    this.errors = this.errors || [];
    this.page.on('pageerror', (e) => this.errors.push(String((e && e.stack) || e).slice(0, 500)));
    await this.page.clock.install({ time: new Date(lab.simNow() + this.skew) });
    this.devAdv = 0; this.labAdvNaAbertura = lab.adv;
    await this.page.goto('file://' + fixture(this.opts.app || lab.app) + (this.opts.query ? '?' + this.opts.query : ''), { waitUntil: 'load' });
    await this.settle(500);
    return this;
  }
  async close() { if (this.page) { await this.page.close({ runBeforeUnload: false }); this.page = null; } }
  async closeWithPagehide() { if (this.page) { await this.page.evaluate(() => window.dispatchEvent(new Event('pagehide'))).catch(() => {}); await this.settle(80); await this.close(); } }
  eval(fn, arg) { return this.page.evaluate(fn, arg); }
  async run(ms) { await this.page.clock.runFor(ms); this.devAdv += ms; }
  async jump(ms) { await this.page.clock.fastForward(ms); this.devAdv += ms; }
  async wake() { const falta = (this.lab.adv - this.labAdvNaAbertura) - this.devAdv; if (falta > 0) await this.jump(falta); await this.settle(150); return falta; }
  async settle(ms = 250) { await this.page.waitForTimeout(ms); }
  async setVisible(v) {
    await this.page.evaluate((vis) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (vis ? 'visible' : 'hidden') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => !vis });
      document.dispatchEvent(new Event('visibilitychange'));
    }, v);
    await this.settle(120);
  }
  async click(sel) { await this.page.evaluate((s) => document.querySelector(s).click(), sel); await this.settle(60); }
  // tempo para o debounce (300 ms) e a resposta. lab.juntos: o tempo anda igual em todos os abertos.
  async sync(ms = 400) { if (this.lab.juntos) await this.lab.advance(ms, { run: this.lab.devs.filter((d) => d.page) }); else await this.run(ms); await this.settle(150); }
  async pull() { await this.page.evaluate(() => pullFromCloud()); await this.settle(60); }
  async push() { await this.page.evaluate(() => pushToCloud()); await this.settle(60); }
  st() {
    return this.page.evaluate(() => {
      const s = state, flat = [], S = loadSessions();
      for (const d in S) for (const x of S[d]) flat.push({ d, cat: x.category, min: +(x.durationMs / 60000).toFixed(2), at: x.at, hora: new Date(x.at).toTimeString().slice(0, 5), sub: x.subcategory || null });
      return {
        running: s.running, paused: s.paused, remMin: +(s.remainingMs / 60000).toFixed(2), durMin: s.durationMs / 60000, sid: s.sessionId, owner: s.owner,
        sessions: flat.sort((a, b) => a.at - b.at), overlay: document.getElementById('alertOverlay').classList.contains('active'),
        alerta: document.getElementById('alertTime').textContent, inicial: getComputedStyle(document.getElementById('focusIdle')).display !== 'none',
      };
    });
  }
}

let _browser = null;
async function launch(o = {}) {
  _browser = _browser || await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'], executablePath: process.env.CHROME_BIN || undefined });
  const lab = { tz: o.tz || 'America/Sao_Paulo', adv: 0, devs: [], juntos: !!o.juntos, browser: _browser, app: o.app || APP() };
  const base = instante(lab.tz, o.start || '2027-01-04T10:00'), real = Date.now();
  lab.simNow = () => base + (Date.now() - real) + lab.adv; // relógio do mundo (o do servidor)
  lab.server = new Servidor(lab, o.worker);
  lab.device = async (name, d) => { const a = new Aparelho(lab, name, d); lab.devs.push(a); await a.open(); return a; };
  lab.advance = async (ms, q = {}) => {
    lab.adv += ms;
    for (const d of (q.run || [])) if (d.page) await d.run(ms);
    for (const d of (q.jump || [])) if (d.page) await d.jump(ms);
    await new Promise((ok) => setTimeout(ok, 150));
  };
  lab.hora = (ms) => new Date(ms).toLocaleString('pt-BR', { timeZone: lab.tz }).slice(12, 17);
  lab.close = async () => { for (const d of lab.devs) if (d.ctx) await d.ctx.close().catch(() => {}); };
  return lab;
}
async function fim() { if (_browser) { await _browser.close(); _browser = null; } }
module.exports = { launch, fim, appVelho, APP };
