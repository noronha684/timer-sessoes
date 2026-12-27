// Contrato com o programa do Windows (casca desktop PUBLICADA na Store, 1.0.10): estes trechos são os
// que ela executa dentro da página, congelados aqui de propósito. Se um cenário ficar vermelho, o site
// quebrou bandeja, atalho Ctrl+Alt+T ou modo flutuante de quem já tem o programa instalado.
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'casca',
  run: async (h) => {
    const { t, sleep } = h;
    const roda = (js) => (0, eval)(js); // escopo global, como o executeJavaScript
    const guardas = ' if (!document.body.classList.contains("authed")) return "sem-login"; const o = document.getElementById("alertOverlay"); if (o && o.classList.contains("active")) { const d = document.getElementById("dismissAlert"); if (d) d.click(); }';
    const inicia = (min) => roda('(() => { try {' + guardas + ' if (state.running) return "ja-rodando";' + (min ? ' const p = document.querySelector(".preset-pill[data-preset=\\"' + min + '\\"]"); if (p) p.click();' : '') + ' const b = document.getElementById("startBtn"); if (b) b.click(); return "ok"; } catch (e) { return String(e); } })()');
    const atalho = () => roda('(() => { try { if (state.running) { const b = document.getElementById("pauseBtn"); if (b) b.click(); return state.paused ? "retomou" : "pausou"; }' + guardas + ' const s = document.getElementById("startBtn"); if (s) s.click(); return "iniciou"; } catch (e) { return String(e); } })()');
    const pausa = (quer) => roda('(() => { try { if (!state.running) return "parado"; if (!!state.paused !== ' + quer + ') { const b = document.getElementById("pauseBtn"); if (b) b.click(); return "ok"; } return "ja-estava"; } catch (e) { return String(e); } })()');
    const clica = (sel) => roda('(() => { const el = document.querySelector(' + JSON.stringify(sel) + '); if (el) el.click(); })()');
    const le = () => roda('(() => { try { return { running: !!state.running, paused: !!state.paused, remainingMs: state.remainingMs|0, durationMs: state.durationMs|0, category: String(state.category||"") }; } catch (e) { return null; } })()');
    const sessoes = () => Object.values(loadSessions()).reduce((a, l) => a + l.length, 0);
    const auth0 = document.body.classList.contains('authed'), dur0 = state.durationMs;
    document.body.classList.add('authed');
    if (state.running) finishSession(false, { suppressAlert: true });

    t('bandeja lê o estado', !!le() && le().running === false && le().durationMs > 0);
    for (const m of [25, 50, 60]) { inicia(m); t('bandeja inicia ' + m + ' min', state.running && state.durationMs === m * 60000); clica('#stopBtn'); await sleep(5); }
    inicia(25);
    t('iniciar com sessão rodando não reinicia', inicia(50) === 'ja-rodando' && state.durationMs === 25 * 60000);
    pausa(true); t('pausar pela bandeja', state.paused);
    pausa(true); t('pausar de novo não retoma', state.paused);
    pausa(false); t('retomar pela bandeja', !state.paused);
    atalho(); t('atalho pausa', state.running && state.paused);
    atalho(); t('atalho retoma', state.running && !state.paused);
    clica('#stopBtn'); await sleep(5);
    t('parar pela bandeja', !state.running);

    // sessão terminou com o aviso na tela: a casca dispensa o aviso e começa a próxima no mesmo passo
    inicia(25);
    const n0 = sessoes();
    finishSession(true);
    await sleep(20);
    t('aviso de conclusão aparece', document.getElementById('alertOverlay').classList.contains('active') && sessoes() === n0 + 1);
    t('iniciar com o aviso aberto dispensa e começa', inicia(0) === 'ok' && !document.getElementById('alertOverlay').classList.contains('active') && state.running);
    await sleep(20);
    t('depois do aviso o app volta a responder', !document.querySelector('.container').hasAttribute('inert'));
    clica('#stopBtn'); await sleep(5);

    // botão do flutuante: a casca intercepta na captura; o mini timer do site não pode abrir junto
    let floats = 0; const td0 = window.timerDesktop;
    window.timerDesktop = { toggleFloat: () => { floats++; }, googleAuth: () => {} };
    const cap = (e) => { const b = e.target && e.target.closest && e.target.closest('#pipBtn'); if (b) { e.stopPropagation(); e.preventDefault(); window.timerDesktop.toggleFloat(); } };
    document.addEventListener('click', cap, true);
    document.getElementById('pipBtn').click(); await sleep(10);
    t('flutuante da casca abre no lugar do mini timer', floats === 1 && document.getElementById('miniTimer').hidden);
    document.removeEventListener('click', cap, true); if (td0) window.timerDesktop = td0; else delete window.timerDesktop;

    // deslogado ninguém inicia nada
    document.body.classList.remove('authed'); await sleep(10);
    t('sem login a casca não inicia sessão', inicia(25) === 'sem-login' && atalho() === 'sem-login' && !state.running);
    document.body.classList.add('authed'); await sleep(10);

    t('login pelo navegador do sistema tem onde entregar', !!document.getElementById('agGoogle') && !!document.getElementById('agMsg'));
    t('a casca consegue pedir sincronização', typeof pullFromCloud === 'function');
    document.body.classList.toggle('authed', auth0);
    state.durationMs = dur0; state.remainingMs = dur0; updateDisplay();
  },
});
