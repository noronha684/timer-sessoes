// Fundação da versão 2027: ajudantes usados por mais de uma frente.
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'base',
  run: async (h) => {
    const { t, sleep } = h;
    h.at('2027-01-13T10:00:00'); // quarta-feira
    const hojeK = dateKey(new Date());
    localStorage.setItem('timerHistory', JSON.stringify({ '2027-01-12': { Trabalho: 3600000 } }));
    localStorage.setItem('timerSessions', JSON.stringify({ '2027-01-12': [{ category: 'Trabalho', durationMs: 3600000, at: new Date(2027, 0, 12, 9, 0).getTime() }] }));
    localStorage.setItem('timerWeekPlan', JSON.stringify({ Trabalho: [8, 8, 8, 8, 8, 0, 0] }));
    statsDirty();

    // --- números derivados não ficam velhos no mesmo minuto ---
    const x0 = computeXp().total, d0 = computeDuel().atual;
    computePaceDelta();
    addManualSession('Trabalho', 30 * 60000, null, hojeK, new Date(2027, 0, 13, 9, 30).getTime());
    t('sessão manual entra no XP e no duelo no mesmo minuto', computeXp().total > x0 && computeDuel().atual === d0 + 30 * 60000);
    const x1 = computeXp().total;
    saveSession('Trabalho', 25 * 60000, null, new Date(2027, 0, 13, 9, 58).getTime());
    t('fim de sessão entra no XP no mesmo minuto', computeXp().total > x1);
    const m0 = computeXp().hoje.alvo;
    saveWeekPlan({ Trabalho: [4, 4, 4, 4, 4, 0, 0] });
    t('mudança na grade entra na meta do dia no mesmo minuto', m0 === 8 * 3600000 && computeXp().hoje.alvo === 4 * 3600000);
    const x2 = computeXp().total;
    applyServerSnapshot({ serverStamp: 1, sessions: { '2027-01-11': [{ category: 'Trabalho', durationMs: 7200000, at: new Date(2027, 0, 11, 11, 0).getTime() }] } });
    t('sessão vinda do servidor entra no XP no mesmo minuto', computeXp().total > x2);

    // --- desfazer: some do teclado quando some da tela, e vale um toque só ---
    let n = 0;
    showUndoToast('teste', () => { n++; });
    const btn = document.querySelector('#undoToast button');
    t('desfazer visível é focável', getComputedStyle(document.querySelector('#undoToast')).visibility === 'visible');
    btn.click(); btn.click();
    t('desfazer vale um toque só', n === 1);
    // sem a transição: o relógio virtual do headless não anda junto com o da animação
    const some = () => { const e = document.querySelector('#undoToast'); e.style.transition = 'none'; const v = getComputedStyle(e).visibility; e.style.transition = ''; return v === 'hidden'; };
    t('desfazer escondido sai do Tab', some());

    // --- versão do código no painel de conta, mesmo sem cache do service worker ---
    await updateAppVersionLine();
    t('painel de conta diz a versão sem depender do cache', new RegExp('App v' + APP_VERSION + '\\b').test(document.querySelector('#appVersionLine').textContent));
    statsDirty();
  },
});
