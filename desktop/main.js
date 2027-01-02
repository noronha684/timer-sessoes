// Timer de Sessões — casca desktop (Electron) sobre https://timer.gnoronha.app
// O site é a verdade (atualizações chegam sozinhas); aqui só entram os poderes de desktop:
// bandeja com o tempo restante, atalho global Ctrl+Alt+T, fechar→bandeja, modo mini
// always-on-top, modo flutuante nativo e "abrir com o Windows".
const { app, BrowserWindow, Tray, Menu, globalShortcut, shell, nativeImage, session, ipcMain, powerMonitor, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const fg = require('./foreground'); // nome do programa em primeiro plano (sugestão ao usar o Excel)
const { criaMotor, rotuloTempo } = require('./sugestao');

const APP_URL = 'https://timer.gnoronha.app';
const SMOKE = process.argv.includes('--smoke');
const smokeTrace = []; // rastro de diagnóstico impresso no fim do smoke

let win = null;
let tray = null;
let floatWin = null;
let floatAuto = false; // flutuante aberto AUTOMATICAMENTE ao minimizar (fecha sozinho ao restaurar)
let quitting = false;
let miniMode = false;
let savedBounds = null;
let lastState = null;

// Sugestão de sessão ao trabalhar no Excel (1.0.11). O motor (sugestao.js) decide QUANDO;
// aqui ficam a preferência, a amostragem e o cartão (o próprio flutuante, em modo sugestão).
const motor = criaMotor();
const prefs = { sugerirExcel: true }; // gravada em casca-prefs.json no userData
let sug = null;          // cartão à vista: { nome, ativoMs, janela, criouFloat }
let sugTimer = null;     // some sozinho depois de VISIVEL_MS
let sugAbrindo = false;  // entre decidir e mostrar há um await (estado fresco da página)
// trocados no smoke por valores fixos (a sonda de verdade leria a janela do próprio teste)
let lerPrimeiroPlano = () => fg.primeiroPlano();
let lerOcioso = () => powerMonitor.getSystemIdleTime();
// o clique no cartão põe a própria casca em primeiro plano: essa leitura não serve de "onde a pessoa estava"
const EXE_PROPRIO = path.basename(process.execPath).toLowerCase();

// Notificações nativas do Windows precisam do AppUserModelID casando com o instalador
app.setAppUserModelId('app.gnoronha.timer');

// Smoke roda com userData próprio: o nome vem do productName, então dev e app
// INSTALADO compartilham o mesmo lock de instância única — com o app aberto o
// smoke sairia mudo na hora (gotLock false) e pareceria um crash.
if (SMOKE) app.setPath('userData', path.join(require('os').tmpdir(), 'timer-sessoes-smoke'));

// Instância única: segunda abertura só traz a janela existente pra frente
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { win.show(); win.focus(); }
  });
}

function cleanUserAgent(ua) {
  // Google OAuth recusa "browsers embutidos": remove as assinaturas do Electron do UA
  // (o Electron injeta o productName sem espaços, ex.: "TimerdeSessões/1.0.1")
  return ua.replace(/\sElectron\/\S+/i, '').replace(/\sTimerdeSess\S+/i, '');
}

function fmtRemaining(ms) {
  // ceil, igual ao display do site — round divergia 1s metade do tempo
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

// CUIDADO: numa BrowserWindow destruída o próprio getter `webContents` LANÇA
// ("Object has been destroyed") — checar win.isDestroyed() ANTES de tocar nele.
function mainAlive() {
  return !!(win && !win.isDestroyed() && !win.webContents.isDestroyed());
}

// Só hosts exatos (ou sufixo de domínio real) — regex solto era bypassável
// (ex.: accounts.google.com.attacker.com).
function isTrustedUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname;
    return h === 'accounts.google.com'
      || h === 'timer.gnoronha.app'
      || h === 'api.prod.whoop.com'
      || h === 'timer-sessoes.gabriel-noronha-o-p.workers.dev'
      || h === 'timer-sessoes.firebaseapp.com';
  } catch { return false; }
}

// ---- ponte com a página (sem tocar no site): lê o `state` global e clica nos botões ----
// Snippet comum: sem login não mexe; overlay "Sessão concluída" é dispensado antes
// de iniciar (senão a sessão nova começa ATRÁS do overlay, que só fecha no botão).
const JS_GUARDS =
  ' if (!document.body.classList.contains("authed")) return "sem-login";' +
  ' const o = document.getElementById("alertOverlay");' +
  ' if (o && o.classList.contains("active")) { const d = document.getElementById("dismissAlert"); if (d) d.click(); }';

async function readTimerState() {
  try {
    if (!mainAlive()) return null;
    return await win.webContents.executeJavaScript(
      '(() => { try { return { running: !!state.running, paused: !!state.paused, remainingMs: state.remainingMs|0, durationMs: state.durationMs|0, category: String(state.category||""), authed: document.body.classList.contains("authed") }; } catch (e) { return null; } })()',
      true
    );
  } catch { return null; }
}
function pageClick(sel) {
  if (!mainAlive()) return;
  win.webContents.executeJavaScript(
    '(() => { const el = document.querySelector(' + JSON.stringify(sel) + '); if (el) el.click(); })()',
    true
  ).catch(() => {});
}
// Pausar/retomar por INTENÇÃO (não toggle cego): rótulo velho de bandeja/float com
// o #pauseBtn alternante fazia "Pausar" RETOMAR quando o estado já tinha mudado.
function pagePauseIntent(wantPause) {
  if (!mainAlive()) return;
  win.webContents.executeJavaScript(
    '(() => { try { if (!state.running) return "parado";' +
    ' if (!!state.paused !== ' + (wantPause ? 'true' : 'false') + ') { const b = document.getElementById("pauseBtn"); if (b) b.click(); return "ok"; }' +
    ' return "ja-estava"; } catch (e) { return String(e); } })()',
    true
  ).catch(() => {});
}
// Iniciar SEMPRE guardado por state.running: o handler de start do site não tem
// guarda própria (agora tem no v144, mas cinto e suspensório) e um segundo click
// vazava um setInterval que entrava em loop de finishSession no fim da sessão.
function pageStartGuarded(presetMin) {
  if (!mainAlive()) return Promise.resolve(null);
  return win.webContents.executeJavaScript(
    '(() => { try {' + JS_GUARDS +
    ' if (state.running) return "ja-rodando";' +
    (presetMin
      ? ' const p = document.querySelector(".preset-pill[data-preset=\\"' + presetMin + '\\"]"); if (p) p.click();'
      : '') +
    ' const b = document.getElementById("startBtn"); if (b) b.click(); return "ok"; } catch (e) { return String(e); } })()',
    true
  ).catch(() => null);
}
function startPreset(min) {
  if (!mainAlive()) return;
  win.show();
  pageStartGuarded(min);
}
function toggleStartPause() {
  if (!mainAlive()) return;
  win.webContents.executeJavaScript(
    '(() => { try {' +
    ' if (state.running) { const b = document.getElementById("pauseBtn"); if (b) b.click(); return state.paused ? "retomou" : "pausou"; }' +
    JS_GUARDS +
    ' const s = document.getElementById("startBtn"); if (s) s.click(); return "iniciou";' +
    ' } catch (e) { return String(e); } })()',
    true
  ).catch(() => {});
}

// ---- modo flutuante NATIVO da casca ----
// O Document PiP do site NÃO funciona no Electron: o requestWindow resolve mas a
// janela morre no mesmo instante (pagehide imediato — sem controller de PiP no
// browser-side; verificado com sonda em 16/jul/26). O clique no botão do site é
// interceptado (captura + stopPropagation) e vira esta janelinha always-on-top.
function floatOpen() { return !!(floatWin && !floatWin.isDestroyed()); }
function setPipBtnLabel(open) {
  if (!mainAlive()) return;
  win.webContents.executeJavaScript(
    '(() => { const b = document.getElementById("pipBtn"); if (b) b.textContent = ' +
    JSON.stringify(open ? '✕ Fechar flutuante' : '◈ Modo flutuante') + '; })()',
    true
  ).catch(() => {});
}
function pushFloatState() {
  if (!floatOpen()) return;
  // com sugestão à vista o estado leva o campo `sugestao` e o float.html troca de modo
  const st = sug
    ? { ...(lastState || {}), sugestao: { nome: sug.nome, tempo: rotuloTempo(sug.ativoMs), visivelMs: motor.cfg.VISIVEL_MS } }
    : lastState;
  floatWin.webContents.send('float-state', st);
}
// Os botões do flutuante só aparecem com o mouse em cima. No Windows a área de arrastar conta
// como barra de título e a página não recebe :hover nela, então quem olha o cursor é o main.
function vigiaMouse(w) {
  let antes = false;
  const t = setInterval(() => {
    if (w.isDestroyed()) { clearInterval(t); return; }
    if (!w.isVisible()) return;
    const p = screen.getCursorScreenPoint(), b = w.getBounds();
    const em = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    if (em !== antes) { antes = em; w.webContents.send('float-hover', em); }
  }, 120);
  w.on('closed', () => clearInterval(t));
}
function createFloat(opts) {
  const sugestao = !!(opts && opts.sugestao);
  const W = 252, H = 64; // pílula de 236×48 + 8px de respiro pra sombra
  const cfg = {
    // pílula (anel + tempo + categoria; botões no lugar dela com o mouse em cima), janela
    // TRANSPARENTE pros cantos arredondados do cartão aparecerem de verdade
    width: W, height: H, useContentSize: true,
    frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true,
    minimizable: false, maximizable: false, fullscreenable: false,
    transparent: true,
    webPreferences: {
      preload: path.join(__dirname, 'float-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  };
  if (sugestao) {
    // A pessoa está digitando em outro programa: o cartão nasce escondido e aparece SEM
    // pegar o foco (showInactive), no canto de baixo da tela onde está o mouse.
    const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    cfg.show = false;
    cfg.x = Math.round(a.x + a.width - W - 12);
    cfg.y = Math.round(a.y + a.height - H - 12);
  }
  const w = floatWin = new BrowserWindow(cfg);
  vigiaMouse(w);
  if (SMOKE) smokeTrace.push('float criado sugestao=' + sugestao);
  floatWin.setAlwaysOnTop(true, 'floating');
  floatWin.loadFile('float.html');
  floatWin.webContents.once('did-finish-load', () => {
    pushFloatState();
    // um respiro para o estado chegar à página antes de a janela aparecer (sem piscar "--:--")
    if (sugestao) setTimeout(() => { if (!w.isDestroyed()) w.showInactive(); }, 80);
  });
  // no quit as janelas morrem em ordem de criação (principal primeiro) — não
  // tocar em rótulo/bandeja de objetos possivelmente destruídos
  floatWin.on('closed', () => {
    if (floatWin === w) floatWin = null;
    if (SMOKE) smokeTrace.push('float fechado');
    // fechada por fora (bandeja, Alt+F4) com a sugestão à vista: conta como "agora não"
    if (sug && !floatOpen()) { clearTimeout(sugTimer); sugTimer = null; sug = null; if (!quitting) motor.adia('fechou', Date.now()); }
    if (!quitting) { setPipBtnLabel(false); rebuildTray(); }
  });
  setPipBtnLabel(true);
  rebuildTray();
}
function toggleFloat() {
  floatAuto = false; // gesto manual: o flutuante passa a ser do usuário (não some ao restaurar)
  if (floatOpen()) floatWin.close();
  else createFloat();
}

// Auto-PiP: minimizou/escondeu o app com sessão rodando → flutuante aparece sozinho;
// restaurou → o que abriu sozinho fecha sozinho (o aberto manualmente fica).
async function autoShowFloat() {
  if (quitting || floatOpen()) return;
  if (miniMode) return; // modo mini já é a presença flutuante — não empilhar os dois
  // Se o poll ja sabe que ha sessao rodando, abra sem esperar uma ida ao renderer
  // (que pode atrasar quando a janela acabou de minimizar). Para sessoes iniciadas
  // ha menos de um ciclo do poll, consulte o estado fresco como fallback.
  let st = lastState;
  if (!st || !st.running) st = (await readTimerState()) || lastState;
  if (SMOKE) smokeTrace.push('autoShow open=' + floatOpen() + ' running=' + !!(st && st.running) + ' quitting=' + quitting);
  if (quitting || floatOpen() || miniMode) return; // re-checa: houve await no meio
  if (st && st.running) { lastState = st; floatAuto = true; createFloat(); }
}
function autoHideFloat() {
  if (SMOKE) smokeTrace.push('autoHide auto=' + floatAuto + ' open=' + floatOpen());
  // show/restore podem disparar enquanto a janela ainda esta minimizada ou
  // atras de outro app. So retire o flutuante quando a principal ganhou foco.
  if (!mainAlive() || !win.isVisible() || win.isMinimized() || !win.isFocused()) return;
  if (floatAuto && floatOpen()) floatWin.close();
  floatAuto = false;
}

// ---- sugestão de sessão ao trabalhar no Excel (1.0.11) ----
// Pedido do dono: "quero que meu app reconheça quando estou trabalhando no Excel e sugira
// começar uma sessão". O site não enxerga outros programas; a casca lê só o NOME do programa
// em primeiro plano (foreground.js), nunca título nem conteúdo, e nada disso é guardado.
function prefsPath() { return path.join(app.getPath('userData'), 'casca-prefs.json'); }
function carregaPrefs() {
  try {
    const j = JSON.parse(fs.readFileSync(prefsPath(), 'utf8'));
    if (j && typeof j.sugerirExcel === 'boolean') prefs.sugerirExcel = j.sugerirExcel;
  } catch { /* 1ª abertura ou arquivo ilegível: vale o padrão */ }
}
function salvaPrefs() {
  try { fs.writeFileSync(prefsPath(), JSON.stringify(prefs)); } catch { /* disco cheio: vale só nesta abertura */ }
}

// Uma amostra a cada AMOSTRA_MS. `agora` só é passado pelo smoke (relógio simulado).
function amostraSugestao(agora) {
  if (quitting || !prefs.sugerirExcel || !fg.disponivel()) return;
  const st = lastState;
  const p = lerPrimeiroPlano();
  const r = motor.amostra({
    agora: agora || Date.now(),
    exe: p ? p.exe : null,
    ociosoS: lerOcioso(),
    rodando: !!(st && st.running), // pausada também: quem pausou sabe que há sessão
    pronto: !!(st && st.authed) && !sug && !sugAbrindo,
  });
  if (r) mostraSugestao({ nome: r.nome, ativoMs: r.ativoMs, janela: p ? p.janela : null });
}

async function mostraSugestao(r) {
  if (sug || sugAbrindo || quitting) return;
  sugAbrindo = true;
  try {
    // estado fresco: o poll tem até 3 s de atraso e a sessão pode ter acabado de começar
    const st = await readTimerState();
    if (st) lastState = st;
    if (quitting || sug || !prefs.sugerirExcel || !st || !st.authed || st.running) return;
    sug = { nome: r.nome, ativoMs: r.ativoMs, janela: r.janela || null, criouFloat: !floatOpen() };
    if (sug.criouFloat) createFloat({ sugestao: true });
    else pushFloatState(); // flutuante já aberto: a sugestão aparece nele mesmo
    sugTimer = setTimeout(() => encerraSugestao('ignorou'), motor.cfg.VISIVEL_MS);
    if (SMOKE) smokeTrace.push('sugestao criouFloat=' + sug.criouFloat);
  } finally { sugAbrindo = false; }
}

// motivo: 'aceitou' (clicou em Iniciar), 'comecou' (a sessão começou por outro caminho),
// 'fechou' (✕ ou desligou na bandeja) ou 'ignorou' (sumiu sozinho, ou a pessoa abriu o app).
function encerraSugestao(motivo) {
  if (!sug) return;
  clearTimeout(sugTimer); sugTimer = null;
  const s = sug; sug = null;
  motor.adia(motivo === 'comecou' ? 'aceitou' : motivo, Date.now());
  if (SMOKE) smokeTrace.push('sugestao fim=' + motivo);
  if (motivo === 'aceitou' || motivo === 'comecou') {
    // O cartão vira o flutuante da sessão e some sozinho quando a pessoa voltar ao app (como
    // o auto-flutuante). No modo mini a janela principal já faz esse papel: fecha.
    if (s.criouFloat && floatOpen()) { if (miniMode) floatWin.close(); else floatAuto = true; }
    pushFloatState();
    if (motivo === 'aceitou') pageStartGuarded().then(() => confereInicio(s));
    return;
  }
  if (s.criouFloat && floatOpen()) floatWin.close();
  else pushFloatState(); // o flutuante já era da pessoa: só volta ao normal
}

async function confereInicio(s) {
  // quem clicou em Iniciar estava digitando em outro programa: o teclado volta para lá
  fg.devolveFoco(s.janela);
  await new Promise((r) => setTimeout(r, 300));
  let st = await readTimerState();
  if (!(st && st.running)) { await new Promise((r) => setTimeout(r, 900)); st = await readTimerState(); }
  if (quitting) return;
  if (st) { lastState = st; rebuildTray(); pushFloatState(); }
  if (st && st.running) return;
  // Não começou (sessão expirada, página fora do ar): mostrar o app é melhor que um cartão morto.
  if (s.criouFloat && floatAuto && floatOpen()) { floatAuto = false; floatWin.close(); }
  if (mainAlive()) { win.show(); win.focus(); }
}

ipcMain.on('float-action', (_e, a) => {
  if (a === 'toggle') { toggleFloat(); return; }
  if (a === 'close') {
    if (sug) { encerraSugestao('fechou'); return; } // ✕ do cartão da sugestão = "agora não"
    floatAuto = false; // fechamento pelo X e intencional; nao reabrir automaticamente
    if (floatOpen()) floatWin.close();
    return;
  }
  if (a === 'pause') pagePauseIntent(true);
  else if (a === 'resume') pagePauseIntent(false);
  else if (a === 'start') { if (sug) encerraSugestao('aceitou'); else pageStartGuarded(); }
  else if (a === 'stop') pageClick('#stopBtn');
  else return;
  // reflete a ação na janelinha/bandeja sem esperar o próximo poll
  setTimeout(async () => {
    lastState = await readTimerState();
    rebuildTray();
    pushFloatState();
  }, 250);
});

// ---- login Google via navegador do sistema ----
// O Google bloqueia browsers embutidos por heurística (reprovou a certificação da
// Store: "sign in with Google does not work"). Fluxo: intercepta o clique no
// #agGoogle → sobe servidor loopback de uso único → abre auth-bridge.html no
// navegador REAL → a ponte devolve o ID token do Google → signInWithCredential
// dentro do app via window.__timerGoogleCredential.
let authServer = null;
function startGoogleAuth() {
  if (authServer) { try { authServer.close(); } catch {} authServer = null; }
  const nonce = crypto.randomBytes(16).toString('hex');
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/token') { res.writeHead(404); res.end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 65536) req.destroy(); });
    req.on('end', () => {
      res.setHeader('Access-Control-Allow-Origin', 'https://timer.gnoronha.app');
      let ok = false;
      try {
        const j = JSON.parse(body);
        if (j && j.state === nonce && typeof j.idToken === 'string' && j.idToken.length < 8192) {
          ok = true;
          if (mainAlive()) {
            win.webContents.executeJavaScript(
              'window.__timerGoogleCredential ? window.__timerGoogleCredential(' + JSON.stringify(j.idToken) + ') : Promise.resolve("sem-handler")',
              true
            ).then((r) => {
              if (SMOKE) smokeTrace.push('googleCredential:' + r);
              if (r === 'ok') { win.show(); win.focus(); }
            }).catch(() => {});
          }
        }
      } catch {}
      res.writeHead(ok ? 200 : 400); res.end(ok ? 'ok' : 'bad');
      if (ok) { try { server.close(); } catch {} if (authServer === server) authServer = null; }
    });
  });
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    const url = APP_URL + '/auth-bridge?port=' + port + '&state=' + nonce; // sem .html: o Worker de assets 307-redireciona o sufixo
    if (SMOKE) { smokeTrace.push('googleAuthUrl:' + url); }
    else shell.openExternal(url);
  });
  // uso único, com validade: 5 min sem retorno → fecha
  setTimeout(() => { try { server.close(); } catch {} if (authServer === server) authServer = null; }, 300000);
  authServer = server;
}
ipcMain.on('google-auth', () => startGoogleAuth());

// ---- bandeja ----
function trayIcon() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'icon.png'));
  return img.resize({ width: 16, height: 16 });
}
function rebuildTray() {
  if (!tray) return;
  const st = lastState;
  const status = !st ? 'Carregando…'
    : st.running
      ? (st.paused ? '⏸ ' : '● ') + fmtRemaining(st.remainingMs) + ' · ' + (st.category || '')
      : 'Nenhuma sessão rodando';
  const login = app.getLoginItemSettings().openAtLogin;
  const menu = Menu.buildFromTemplate([
    { label: status, enabled: false },
    { type: 'separator' },
    ...(st && st.running
      ? [
          // intenção capturada do rótulo EXIBIDO: menu velho não vira toggle às avessas
          { label: st.paused ? 'Retomar' : 'Pausar', click: () => pagePauseIntent(!st.paused) },
          { label: 'Parar sessão', click: () => pageClick('#stopBtn') },
        ]
      : [
          { label: 'Iniciar 25 min', click: () => startPreset(25) },
          { label: 'Iniciar 50 min', click: () => startPreset(50) },
          { label: 'Iniciar 60 min', click: () => startPreset(60) },
        ]),
    { type: 'separator' },
    { label: 'Mostrar / ocultar', click: () => (win.isVisible() ? win.hide() : (win.show(), win.focus())) },
    { label: 'Modo flutuante', type: 'checkbox', checked: floatOpen(), click: toggleFloat },
    { label: 'Modo mini (sempre visível)', type: 'checkbox', checked: miniMode, click: toggleMini },
    // ler o estado NA HORA do clique (closure do menu fica obsoleta) + rebuild,
    // senão com timer parado o toggle nunca conseguia DESLIGAR o autostart
    { label: 'Abrir com o Windows', type: 'checkbox', checked: login, click: () => {
      const cur = app.getLoginItemSettings().openAtLogin;
      app.setLoginItemSettings({ openAtLogin: !cur });
      rebuildTray();
    } },
    // lê a preferência NA HORA do clique (mesma regra do item acima)
    { label: 'Sugerir sessão ao usar o Excel', type: 'checkbox', enabled: fg.disponivel(),
      checked: prefs.sugerirExcel && fg.disponivel(), click: () => {
        prefs.sugerirExcel = !prefs.sugerirExcel;
        salvaPrefs();
        if (!prefs.sugerirExcel) encerraSugestao('fechou');
        motor.zera(); // ligar de novo começa do zero, sem herdar a espera de um ✕ antigo
        rebuildTray();
      } },
    { type: 'separator' },
    { label: 'Atalho: Ctrl+Alt+T inicia/pausa', enabled: false },
    { label: 'Versão ' + app.getVersion(), enabled: false },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(status === 'Nenhuma sessão rodando' ? 'Timer de Sessões' : 'Timer de Sessões — ' + status.replace(/^([●⏸] )/, ''));
}

function toggleMini() {
  if (!win) return;
  miniMode = !miniMode;
  if (miniMode) {
    savedBounds = win.getBounds();
    win.setAlwaysOnTop(true, 'floating');
    win.setSize(400, 640);
  } else {
    win.setAlwaysOnTop(false);
    if (savedBounds) win.setBounds(savedBounds);
  }
  win.show();
  rebuildTray();
}

// ---- auto-update do SITE dentro da casca ----
// Com o service worker bloqueado, a página carregada fica ETERNA enquanto o app
// vive na bandeja — updates do site nunca chegavam sem reiniciar. Checa a versão
// (CACHE_NAME do service-worker.js) a cada 30min e recarrega quando muda, mas só
// em momento seguro: janela escondida OU sem sessão rodando (o reload preserva
// sessão viva via restoreTimerState, mas não vale o susto no meio do foco).
let siteVer = null;
let siteVerPending = false;
async function checkSiteUpdate() {
  try {
    const r = await fetch(APP_URL + '/service-worker.js?_cb=' + Date.now(), { cache: 'no-store' });
    const m = (await r.text()).match(/timer-sessoes-v(\d+)/);
    if (!m) return;
    const v = Number(m[1]);
    if (siteVer === null) { siteVer = v; return; } // baseline da carga atual
    if (v > siteVer) siteVerPending = true;
    if (!siteVerPending || !mainAlive()) return;
    const st = await readTimerState();
    const seguro = !win.isVisible() || !(st && st.running && !st.paused);
    if (seguro) {
      siteVer = v;
      siteVerPending = false;
      win.webContents.reload();
    }
  } catch { /* offline etc. — tenta na próxima */ }
}
setInterval(checkSiteUpdate, 30 * 60 * 1000);
setTimeout(checkSiteUpdate, 20000); // baseline logo após o boot

// ---- polling do estado (3s; 1s com o flutuante aberto; só re-monta a bandeja quando muda) ----
let lastHiddenPull = 0;
function startPolling() {
  const tick = async () => {
    try {
      const st = await readTimerState();
      const changed = JSON.stringify(st) !== JSON.stringify(lastState);
      lastState = st;
      if (changed) rebuildTray();
      else if (st && st.running && !st.paused) rebuildTray(); // contagem viva no tooltip
      // Cartão à vista (até 30 s): a pessoa pode trocar de pasta ou de programa antes de clicar
      // em Iniciar. O foco tem de voltar para onde ela ESTÁ, não para onde o cartão nasceu
      // (senão o que ela digitar em seguida cai na planilha errada).
      if (sug) {
        const p = lerPrimeiroPlano();
        if (p && p.janela && p.exe !== EXE_PROPRIO) sug.janela = p.janela;
      }
      // a sessão começou por outro caminho (atalho, bandeja, celular) com a sugestão à vista
      if (sug && st && st.running) encerraSugestao('comecou');
      pushFloatState();
      // Se a janela flutuante cair sem comando do usuario enquanto a principal
      // continua fora de foco, recrie-a. O X desliga floatAuto no handler acima.
      if (floatAuto && !floatOpen() && st && st.running && mainAlive()
          && (!win.isVisible() || win.isMinimized() || !win.isFocused())) {
        createFloat();
      }
      // Janela escondida/minimizada: visibilityState='hidden' → o poll de sync do
      // SITE (30s, gateado em visible) nunca roda e a casca não ficava sabendo de
      // pausas feitas noutro device. Cutucamos o pull por fora a cada 30s.
      if (mainAlive() && (!win.isVisible() || win.isMinimized()) && Date.now() - lastHiddenPull > 30000) {
        lastHiddenPull = Date.now();
        win.webContents.executeJavaScript(
          '(() => { try { if (document.body.classList.contains("authed") && typeof pullFromCloud === "function") pullFromCloud(); } catch (e) {} })()',
          true
        ).catch(() => {});
      }
    } catch { /* nunca matar a cadeia do poll */ }
    setTimeout(tick, floatOpen() ? 1000 : 3000);
  };
  tick();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 800,
    backgroundColor: '#0d0d0e',
    autoHideMenuBar: true,
    show: true, // mesmo no smoke: capturePage trava em janela nunca mostrada no Windows
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      partition: 'persist:timer', // login Firebase sobrevive entre aberturas
      preload: path.join(__dirname, 'preload.js'), // expõe timerDesktop.toggleFloat() pro site
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // o tick do timer não pode dormir com a janela escondida
    },
  });

  const ua = cleanUserAgent(win.webContents.getUserAgent());
  win.webContents.setUserAgent(ua);

  // Popups de login (Google/Firebase/Whoop) abrem em janela filha com a MESMA sessão;
  // links externos vão pro navegador do sistema. `about:` (Document PiP do site, se
  // escapar do intercept) morre em silêncio: permitir cria uma janela que fecha
  // sozinha; mandar pro shell.openExternal vira o diálogo da Microsoft Store.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          backgroundColor: '#0d0d0e',
          webPreferences: { partition: 'persist:timer', contextIsolation: true, nodeIntegration: false },
        },
      };
    }
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Navegação do top-frame presa aos hosts confiáveis (um XSS no site não leva a
  // janela logada pra outra origem); externo vai pro navegador do sistema.
  win.webContents.on('will-navigate', (e, url) => {
    if (isTrustedUrl(url)) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });

  // O clique no "Modo flutuante" do site é interceptado em fase de CAPTURA (o
  // stopPropagation impede o handler do site de chamar o Document PiP quebrado)
  // e vira o flutuante nativo. Injetado no dom-ready (did-finish-load espera
  // fontes/beacon e deixava janela pro clique escapar) E no did-finish-load
  // (idempotente via flag, que zera sozinha a cada navegação).
  const injectPipIntercept = () => {
    if (!mainAlive()) return;
    win.webContents.executeJavaScript(
      '(() => { if (window.__timerDesktopPip) return; window.__timerDesktopPip = true;' +
      ' document.addEventListener("click", (e) => {' +
      '   if (!e.target || !e.target.closest || !window.timerDesktop) return;' +
      '   const b = e.target.closest("#pipBtn");' +
      '   if (b) { e.stopPropagation(); e.preventDefault(); window.timerDesktop.toggleFloat(); return; }' +
      '   const g = e.target.closest("#agGoogle");' +
      '   if (g) { e.stopPropagation(); e.preventDefault(); window.timerDesktop.googleAuth();' +
      '     g.disabled = true; setTimeout(() => { g.disabled = false; }, 4000);' +
      '     const m = document.getElementById("agMsg"); if (m) m.textContent = "Conclua o login no navegador que abriu…"; }' +
      ' }, true); })()',
      true
    ).catch(() => {});
    // reload do site redesenha o rótulo default — re-sincroniza com o flutuante
    if (floatOpen()) setPipBtnLabel(true);
  };
  win.webContents.on('dom-ready', injectPipIntercept);
  win.webContents.on('did-finish-load', injectPipIntercept);

  // Falha de load (DNS do roteador de casa é instável): re-tenta a cada 5s a
  // PRÓPRIA URL confiável que falhou (ex.: OAuth do Whoop no meio do fluxo);
  // URL não-confiável volta pro app. -3 = ABORTED (navegação substituída).
  win.webContents.on('did-fail-load', (_e, code, _desc, failedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    const retryUrl = isTrustedUrl(failedUrl) ? failedUrl : APP_URL;
    setTimeout(() => { if (mainAlive()) win.loadURL(retryUrl, { userAgent: ua }); }, 5000);
  });

  // Renderer morto não pode deixar a casca zumbi — mas reload sem freio viraria
  // loop de crash (site quebrado = crash a cada 1s pra sempre): backoff + teto.
  let crashCount = 0;
  let crashResetTimer = null;
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return;
    crashCount++;
    if (crashCount > 5) return; // desiste: usuário recupera pela bandeja (Mostrar/Sair)
    clearTimeout(crashResetTimer);
    crashResetTimer = setTimeout(() => { crashCount = 0; }, 120000); // 2min estável zera
    const delay = Math.min(1000 * Math.pow(2, crashCount - 1), 30000); // 1s→2s→4s→8s→16s
    setTimeout(() => { if (mainAlive()) win.webContents.reload(); }, delay);
  });

  // Fechar esconde (timer segue na bandeja); sair de verdade só pelo menu da bandeja
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });

  // Auto-PiP: sair de vista com sessão rodando mostra o flutuante; voltar, esconde.
  // Vale pra minimizar/esconder E pra simplesmente PERDER O FOCO (Excel maximizado
  // por cima, alt-tab) — com 400ms de respiro pra não piscar em trocas rápidas
  // (menu da bandeja, diálogo) e sem contar o foco indo pro PRÓPRIO flutuante.
  let blurTimer = null;
  win.on('minimize', autoShowFloat);
  win.on('hide', autoShowFloat);
  win.on('blur', () => {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      const floatFocado = floatOpen() && floatWin.isFocused();
      if (!win.isDestroyed() && !win.isFocused() && !floatFocado) autoShowFloat();
    }, 400);
  });
  // show/restore chegam antes de isFocused() estabilizar em alguns caminhos do
  // Windows. Revalidar depois evita tanto o sumico precoce quanto o flutuante orfao.
  const hideFloatWhenForeground = () => {
    autoHideFloat();
    setTimeout(autoHideFloat, 180);
  };
  win.on('restore', hideFloatWhenForeground);
  win.on('show', hideFloatWhenForeground);
  win.on('focus', () => {
    clearTimeout(blurTimer);
    autoHideFloat();
    encerraSugestao('ignorou'); // abriu o app: a sugestão já cumpriu o papel
  });

  win.loadURL(APP_URL, { userAgent: ua });

  if (SMOKE) {
    // failsafe: nunca deixar o smoke pendurado
    setTimeout(() => { console.log('SMOKE {"erro":"timeout 120s"}'); quitting = true; app.quit(); }, 120000);
    win.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 4000));
      const info = await win.webContents.executeJavaScript(
        '({ title: document.title, temGate: !!document.getElementById("authGate"), temTimer: !!document.getElementById("startBtn"), ua: navigator.userAgent })',
        true
      ).catch((e) => ({ erro: String(e) }));
      info.hotkeyRegistrado = globalShortcut.isRegistered('Control+Alt+T');
      // Login Google via navegador do sistema: clica o botão REAL do portão (ainda
      // visível), pega a URL/porta do trace, entrega um token FAKE no loopback e
      // confere que a página recebeu (erro de auth esperado — o cano é o que importa)
      const gRect = await win.webContents.executeJavaScript(
        '(() => { const b = document.getElementById("agGoogle"); if (!b) return null;' +
        ' b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect();' +
        ' if (!r.width) return null; return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()',
        true
      ).catch(() => null);
      if (gRect) {
        win.webContents.sendInputEvent({ type: 'mouseDown', x: gRect.x, y: gRect.y, button: 'left', clickCount: 1 });
        win.webContents.sendInputEvent({ type: 'mouseUp', x: gRect.x, y: gRect.y, button: 'left', clickCount: 1 });
        await new Promise((r) => setTimeout(r, 1200));
        const urlLine = smokeTrace.filter((t) => t.startsWith('googleAuthUrl:')).pop();
        info.googleAuthUrl = urlLine ? urlLine.slice(14, 90) + '…' : null;
        if (urlLine) {
          const u = new URL(urlLine.slice(14));
          const port = u.searchParams.get('port'), st = u.searchParams.get('state');
          const resp = await new Promise((resolve) => {
            const rq = http.request({ host: '127.0.0.1', port, path: '/token', method: 'POST', headers: { 'Content-Type': 'text/plain' } },
              (rs) => resolve(rs.statusCode));
            rq.on('error', () => resolve('erro'));
            rq.end(JSON.stringify({ state: st, idToken: 'token-fake-do-smoke' }));
          });
          info.loopbackStatus = resp;
          await new Promise((r) => setTimeout(r, 1500));
          info.googleCredential = (smokeTrace.filter((t) => t.startsWith('googleCredential:')).pop() || 'sem-retorno').slice(0, 80);
        }
      } else info.googleAuthUrl = 'botao-nao-encontrado';
      info.versao = app.getVersion();
      // Clique REAL (sendInputEvent; dispatchEvent sintético não carrega user
      // activation e não representa o gesto do usuário). O portão de login é
      // escondido só nesta sessão de smoke (userData isolado) pro clique chegar,
      // e o #pipBtn só existe na vista de sessão RODANDO — inicia uma antes.
      const clicaReal = async (sel) => {
        // Dois tempos: primeiro abre o portão e rola até o alvo, depois mede. Medir no mesmo
        // instante pegava a página ainda se acomodando: no ponto medido não havia botão
        // (elementFromPoint devolvia o BODY) e, com a máquina em uso, o clique às vezes caía fora.
        const achou = await win.webContents.executeJavaScript(
          '(() => { document.body.classList.add("authed");' +
          ' const g = document.getElementById("authGate"); if (g) g.style.display = "none";' +
          ' document.querySelectorAll("[inert]").forEach((el) => el.removeAttribute("inert"));' +
          ' const b = document.querySelector(' + JSON.stringify(sel) + '); if (!b) return false;' +
          ' b.scrollIntoView({ block: "center" }); return true; })()',
          true
        ).catch(() => false);
        if (!achou) return false;
        await new Promise((r) => setTimeout(r, 300));
        const rect = await win.webContents.executeJavaScript(
          '(() => { const b = document.querySelector(' + JSON.stringify(sel) + '); if (!b) return null;' +
          ' const r = b.getBoundingClientRect(); if (!r.width && !r.height) return null;' +
          ' const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);' +
          // quem recebe o clique de verdade naquele ponto (algo por cima = o clique real não chega)
          ' const h = document.elementFromPoint(x, y);' +
          ' return { x, y, acerta: !!h && b.contains(h), porCima: h && !b.contains(h) ? (h.tagName + "#" + h.id + "." + String(h.className).slice(0, 60)) : null,' +
          '   vh: innerHeight, inerte: !!b.closest("[inert]") }; })()',
          true
        ).catch(() => null);
        smokeTrace.push('clique ' + sel + ' ' + JSON.stringify(rect));
        if (!rect) return false;
        win.webContents.sendInputEvent({ type: 'mouseDown', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
        win.webContents.sendInputEvent({ type: 'mouseUp', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
        return true;
      };
      info.iniciouSessao = await clicaReal('#startBtn');
      await new Promise((r) => setTimeout(r, 1200));
      info.sessaoRodando = await win.webContents.executeJavaScript('!!state.running', true).catch(() => 'erro');
      info.cliques = smokeTrace.filter((t) => t.startsWith('clique '));
      info.cliqueBtn = await clicaReal('#pipBtn');
      await new Promise((r) => setTimeout(r, 2000));
      info.float = floatOpen()
        ? {
            abriu: true,
            alwaysOnTop: floatWin.isAlwaysOnTop(),
            tempo: await floatWin.webContents.executeJavaScript(
              'document.getElementById("time").textContent', true
            ).catch((e) => 'erro: ' + String(e)),
            categoria: await floatWin.webContents.executeJavaScript(
              'document.getElementById("cat").textContent', true
            ).catch(() => null),
            print: await floatWin.webContents.capturePage().then((img) => {
              const p = path.join(app.getPath('temp'), 'timer-float-smoke.png');
              fs.writeFileSync(p, img.toPNG());
              return p;
            }).catch((e) => 'falhou: ' + e.message),
            rotuloBtnSite: await win.webContents.executeJavaScript(
              '(document.getElementById("pipBtn")||{}).textContent || null', true
            ).catch(() => null),
          }
        : { abriu: false };
      // pausar pela JANELINHA tem que refletir no site
      if (floatOpen()) {
        await floatWin.webContents.executeJavaScript('document.getElementById("pauseBtn").click()', true).catch(() => {});
        await new Promise((r) => setTimeout(r, 800));
        info.pausouPelaJanelinha = await win.webContents.executeJavaScript('!!state.paused', true).catch(() => 'erro');
      }
      // segundo clique no botão do site deve FECHAR (toggle)
      await clicaReal('#pipBtn');
      await new Promise((r) => setTimeout(r, 800));
      info.floatFechouNoToggle = !floatOpen();
      // auto-PiP: minimizar com sessão rodando abre o flutuante sozinho; restaurar fecha
      lastState = await readTimerState();
      smokeTrace.push('minimiza ' + JSON.stringify(lastState));
      win.minimize();
      await new Promise((r) => setTimeout(r, 1500)); // 1ª janela transparente compila shader — 800ms flakeava
      info.autoAbriuAoMinimizar = { open: floatOpen(), visivel: floatOpen() && floatWin.isVisible(), minimizada: win.isMinimized() };
      // Regressao: show pode disparar sem restaurar de fato (bandeja/Windows).
      // O flutuante nao pode sumir enquanto a principal segue minimizada.
      win.emit('show');
      await new Promise((r) => setTimeout(r, 250));
      info.autoSobreviveShowMinimizado = floatOpen() && floatWin.isVisible() && win.isMinimized();
      win.restore();
      await new Promise((r) => setTimeout(r, 1000));
      info.autoFechouAoRestaurar = !floatOpen();
      // flutuante MANUAL sobrevive ao minimizar (só o automático fecha ao restaurar)
      toggleFloat();
      await new Promise((r) => setTimeout(r, 600));
      win.minimize();
      await new Promise((r) => setTimeout(r, 400));
      const sobreviveuMin = floatOpen() && floatWin.isVisible();
      win.restore();
      await new Promise((r) => setTimeout(r, 600));
      info.manualSobrevive = sobreviveuMin && floatOpen();
      if (floatOpen()) floatWin.close();
      await new Promise((r) => setTimeout(r, 400));
      // auto-PiP por PERDA DE FOCO (sem minimizar): outra janela rouba o foco (cenário
      // Excel-por-cima real — win.blur() sem destino é no-op, o SO devolve o foco)
      win.focus();
      await new Promise((r) => setTimeout(r, 400));
      const isca = new BrowserWindow({ width: 200, height: 120, show: true });
      isca.focus();
      await new Promise((r) => setTimeout(r, 1100)); // 400ms de respiro + criação da janela
      info.autoAbriuNoBlur = floatOpen() && floatWin.isVisible();
      isca.destroy();
      win.focus();
      await new Promise((r) => setTimeout(r, 800));
      info.autoFechouNoFocus = !floatOpen();

      // ---- sugestão ao usar o Excel (1.0.11) ----
      // O motor e a cola são os de verdade; só a sonda é trocada por "Excel em primeiro
      // plano, pessoa mexendo" e o relógio anda de 5 em 5 s (3 min em 37 amostras).
      const espera = (ms) => new Promise((r) => setTimeout(r, ms));
      const noFloat = (js) => (floatOpen()
        ? floatWin.webContents.executeJavaScript(js, true).catch((e) => 'erro: ' + String(e))
        : Promise.resolve(null));
      const real = fg.primeiroPlano(); // a sonda de verdade, só para registrar que carrega e lê
      info.sonda = { disponivel: fg.disponivel(), exe: real ? real.exe : null, ociosoS: powerMonitor.getSystemIdleTime() };
      lerPrimeiroPlano = () => ({ exe: 'excel.exe', janela: null });
      lerOcioso = () => 0;
      let relogio = Date.now();
      const paraSessao = async () => {
        pageClick('#stopBtn');
        await espera(700);
        await win.webContents.executeJavaScript(
          '(() => { const o = document.getElementById("alertOverlay"); if (o && o.classList.contains("active")) { const d = document.getElementById("dismissAlert"); if (d) d.click(); } })()', true
        ).catch(() => {});
        if (floatOpen()) { floatAuto = false; floatWin.close(); }
        await espera(500);
        lastState = await readTimerState();
        motor.zera();
      };
      const trabalhaNoExcel = async () => { // devolve quantas amostras até o cartão ser pedido
        let n = 0;
        for (; n < 60 && !sug && !sugAbrindo; n++) { relogio += 5000; amostraSugestao(relogio); }
        await espera(1700); // janela transparente + showInactive
        return n;
      };
      await paraSessao();
      info.sugSemSessao = { rodando: !!(lastState && lastState.running), logado: !!(lastState && lastState.authed) };
      // 1) aparece sozinha, sem pegar o foco, no canto de baixo
      const amostras = await trabalhaNoExcel();
      info.sugestao = floatOpen()
        ? {
            abriu: true, amostras,
            visivel: floatWin.isVisible(), semFoco: !floatWin.isFocused(), principalComFoco: win.isFocused(),
            modo: await noFloat('document.querySelector(".card").classList.contains("sug")'),
            rotulo: await noFloat('document.getElementById("sugPorque").textContent'),
            pergunta: await noFloat('document.getElementById("sugPerg").textContent'),
            detalhe: await noFloat('document.getElementById("sugDet").textContent'),
            botao: await noFloat('(() => { const b = document.getElementById("startBtn"); const r = b.getBoundingClientRect(); return b.textContent.trim() + " " + Math.round(r.width) + "x" + Math.round(r.height) + " " + getComputedStyle(b).display; })()'),
            cabe: await noFloat('(() => { const c = document.querySelector(".card").getBoundingClientRect(); return [...document.querySelectorAll("#sugPorque,#sugPerg,#sugDet,#startBtn,#closeBtn")].every((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= c.left && r.right <= c.right + 0.5 && e.scrollWidth <= e.clientWidth + 1; }); })()'),
            canto: (() => { const b = floatWin.getBounds(), a = screen.getDisplayMatching(b).workArea; return { direita: a.x + a.width - (b.x + b.width), baixo: a.y + a.height - (b.y + b.height) }; })(),
            print: await floatWin.webContents.capturePage().then((img) => {
              const p = path.join(app.getPath('temp'), 'timer-sugestao-smoke.png');
              fs.writeFileSync(p, img.toPNG());
              return p;
            }).catch((e) => 'falhou: ' + e.message),
          }
        : { abriu: false, amostras };
      // 2) ✕ = agora não: fecha o cartão e só volta em 1 h
      await noFloat('document.getElementById("closeBtn").click()');
      await espera(600);
      info.sugFechou = { fechou: !floatOpen(), semCartao: !sug, esperaMin: Math.round((motor.estado().naoAntes - Date.now()) / 60000) };
      info.sugNaoInsiste = (await trabalhaNoExcel()) === 60 && !floatOpen();
      // 3) Iniciar: a sessão começa e o cartão vira o flutuante da sessão
      motor.zera();
      await trabalhaNoExcel();
      await noFloat('document.getElementById("startBtn").click()');
      await espera(1800);
      info.sugIniciou = {
        rodando: await win.webContents.executeJavaScript('!!state.running', true).catch(() => 'erro'),
        floatAberto: floatOpen(), floatAuto, semCartao: !sug,
        modoSessao: await noFloat('!document.querySelector(".card").classList.contains("sug") && document.getElementById("pauseBtn").title'),
      };
      // 4) com sessão rodando não sugere
      lastState = await readTimerState();
      const antes = smokeTrace.length;
      for (let n = 0; n < 60; n++) { relogio += 5000; amostraSugestao(relogio); }
      await espera(400);
      info.sugNaoComSessao = !sug && smokeTrace.slice(antes).every((t) => !t.startsWith('sugestao'));
      // 5) a sessão começa por outro caminho com o cartão à vista: o cartão vira o flutuante
      await paraSessao();
      await trabalhaNoExcel();
      const tinhaCartao = !!sug;
      await pageStartGuarded();
      await espera(2600); // o poll (1 s com o flutuante aberto) percebe
      info.sugViraSessao = { tinhaCartao, semCartao: !sug, floatAberto: floatOpen(), floatAuto,
        modoSessao: await noFloat('!document.querySelector(".card").classList.contains("sug") && document.getElementById("pauseBtn").title') };
      // 6) ninguém clica: some sozinha (30 s encurtados para 1,2 s) e volta em 20 min
      await paraSessao();
      motor.cfg.VISIVEL_MS = 1200;
      await trabalhaNoExcel();
      await espera(900);
      info.sugSomeSozinha = { fechou: !floatOpen(), semCartao: !sug, esperaMin: Math.round((motor.estado().naoAntes - Date.now()) / 60000) };
      // 7) desligada na bandeja: não amostra
      motor.zera();
      prefs.sugerirExcel = false;
      info.sugDesligada = (await trabalhaNoExcel()) === 60 && !floatOpen() && motor.estado().ativoMs === 0;
      prefs.sugerirExcel = true;
      // 8) Iniciar devolve o teclado para a janela onde a pessoa estava. Aqui a troca de foco é
      //    DE VERDADE (SetForegroundWindow pela thread de trabalho do koffi, com uma janela-isca
      //    no papel do Excel): é o único cenário que exercita esse caminho dentro do Electron.
      motor.zera();
      motor.cfg.VISIVEL_MS = 30000;
      const isca2 = new BrowserWindow({ width: 220, height: 120, show: true });
      isca2.focus();
      await espera(500);
      const alvo = isca2.getNativeWindowHandle().readBigUInt64LE(0);
      lerPrimeiroPlano = () => ({ exe: 'excel.exe', janela: alvo });
      await trabalhaNoExcel();
      const tinhaCartao8 = !!sug;
      if (floatOpen()) floatWin.focus(); // o clique de verdade põe o cartão em primeiro plano
      await espera(300);
      const cartaoFocado = floatOpen() && floatWin.isFocused();
      await noFloat('document.getElementById("startBtn").click()');
      await espera(1800);
      info.sugFocoVolta = {
        tinhaCartao: tinhaCartao8, cartaoFocado,
        iscaFocada: !isca2.isDestroyed() && isca2.isFocused(),
        cartaoSemFoco: floatOpen() ? !floatWin.isFocused() : null,
        rodando: await win.webContents.executeJavaScript('!!state.running', true).catch(() => 'erro'),
      };
      lerPrimeiroPlano = () => ({ exe: 'excel.exe', janela: null });
      isca2.destroy();
      await paraSessao();

      info.trace = smokeTrace.filter((t) => !t.startsWith('googleAuthUrl:')).slice(-60);
      try {
        const img = await win.webContents.capturePage();
        const out = path.join(app.getPath('temp'), 'timer-smoke.png');
        fs.writeFileSync(out, img.toPNG());
        info.screenshot = out + ' (' + img.getSize().width + 'x' + img.getSize().height + ')';
      } catch (e) { info.screenshot = 'falhou: ' + e.message; }
      console.log('SMOKE ' + JSON.stringify(info));
      quitting = true;
      app.quit();
    });
  }
}

app.whenReady().then(async () => {
  // O service worker do PWA derruba o renderer no Electron 43 (IPC inválida do
  // CacheStorage) e nem faz falta aqui: o site carrega ao vivo e o HTTP cache cobre.
  const ses = session.fromPartition('persist:timer');
  ses.webRequest.onBeforeRequest({ urls: ['https://timer.gnoronha.app/service-worker.js*'] },
    (details, cb) => cb({ cancel: true }));
  await ses.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }).catch(() => {});
  createWindow();
  tray = new Tray(trayIcon());
  tray.on('click', () => (win.isVisible() ? win.hide() : (win.show(), win.focus())));
  carregaPrefs();
  rebuildTray();
  if (!SMOKE) setInterval(() => amostraSugestao(), motor.cfg.AMOSTRA_MS);
  // debounce: apertar 2x rápido "pra garantir" alternava pausa→retomada
  let lastHotkey = 0;
  globalShortcut.register('Control+Alt+T', () => {
    const t = Date.now();
    if (t - lastHotkey < 400) return;
    lastHotkey = t;
    toggleStartPause();
  });
  startPolling();
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => { /* vive na bandeja */ });
