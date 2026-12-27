// Teclado, janelas por cima do app, leitura de tela e toque.
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'interacao',
  run: async (h) => {
    const { t, sleep } = h;
    const cont = document.querySelector('.container');
    const auth0 = document.body.classList.contains('authed');
    document.body.classList.add('authed'); await sleep(10);
    const tecla = (key, el, extra) => (el || document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, extra)));
    const ativo = (id) => document.getElementById(id).classList.contains('active');
    const tab = (p) => document.querySelector(`.tab[data-panel="${p}"]`);
    if (state.running) finishSession(false, { suppressAlert: true });

    // --- abas ---
    tab('plano').focus(); tecla('Enter', tab('plano'));
    t('aba abre com Enter e diz que está escolhida', document.getElementById('plano-panel').classList.contains('active') && tab('plano').getAttribute('aria-selected') === 'true' && tab('timer').getAttribute('aria-selected') === 'false');
    tecla(' ', tab('timer'));
    t('aba abre com Espaço', document.getElementById('timer-panel').classList.contains('active'));

    // --- modal: segura o app, Esc fecha, foco volta ---
    const ab = document.getElementById('categoryChip'); ab.focus(); ab.click(); await sleep(10);
    t('modal aberto deixa o app de trás fora do alcance', ativo('categoryModal') && cont.hasAttribute('inert') && document.getElementById('categoryModal').contains(document.activeElement));
    tecla('Escape'); await sleep(10);
    t('Esc fecha o modal e o foco volta para quem abriu', !ativo('categoryModal') && !cont.hasAttribute('inert') && document.activeElement === ab);

    // --- aviso de conclusão ---
    document.getElementById('startBtn').click(); finishSession(true); await sleep(10);
    tecla('Enter', undefined, { repeat: true });
    const seguiu = ativo('alertOverlay');
    tecla('Enter'); await sleep(10);
    t('Enter dispensa o aviso; tecla presa não', seguiu && !ativo('alertOverlay'));
    const nota = document.getElementById('pareiInput') || document.querySelector('.parei-in');
    nota.focus(); document.getElementById('startBtn').click(); nota.focus(); finishSession(true); await sleep(10);
    const campo = document.activeElement;
    if (campo === nota) {
      tecla('Enter', nota);
      t('aviso no meio da digitação não rouba o foco nem some no Enter', ativo('alertOverlay') && document.activeElement === nota);
    } else t('aviso no meio da digitação não rouba o foco nem some no Enter', !nota.isConnected || nota.offsetParent === null);
    tecla('Escape', document.activeElement || document.body); await sleep(10);
    t('Esc dispensa o aviso', !ativo('alertOverlay') && !cont.hasAttribute('inert'));

    // --- saiu da conta com janela aberta ---
    ab.click(); await sleep(10);
    document.body.classList.remove('authed'); await sleep(10);
    t('sair da conta fecha a janela aberta', !ativo('categoryModal') && cont.hasAttribute('inert'));
    document.body.classList.add('authed'); await sleep(10);

    // --- calendário e dia ---
    h.at('2027-01-13T15:10:00');
    localStorage.setItem('timerEvents', JSON.stringify({ '2027-01-06': [{ id: 'ev1', text: 'Reunião fixa', recur: 'weekly', time: '09:00' }], '2027-01-13': [{ id: 'ev2', text: 'Dentista <b>' }] }));
    calMonthOffset = 0; tab('cal').click(); await sleep(10);
    const cel = () => document.querySelector('.cal-cell[data-key="2027-01-13"]');
    t('dia do mês entra no Tab, dia de outro mês não', cel().tabIndex === 0 && document.querySelector('.cal-cell.other-month').tabIndex === -1);
    cel().focus(); tecla('Enter', cel()); await sleep(80);
    const itens = () => document.querySelectorAll('#dayEventsList .day-event-item').length;
    const tg = document.querySelector('#dayEventsList [data-toggle="ev2"]');
    t('evento é caixa de marcar com nome', tg.tagName === 'BUTTON' && tg.getAttribute('role') === 'checkbox' && tg.getAttribute('aria-label') === 'Concluir: Dentista <b>');
    tg.click();
    t('marcar mantém o foco no item', document.activeElement && document.activeElement.dataset.toggle === 'ev2' && document.activeElement.getAttribute('aria-checked') === 'true');
    const retrato = () => { const e = loadEvents(); return JSON.stringify(Object.keys(e).sort().map(k => [k, e[k]])); };
    const e0 = retrato(), del = document.querySelector('#dayEventsList [data-del="ev1"]');
    if (del) {
      const n = itens(); del.click(); const sumiu = itens() === n - 1;
      document.querySelector('#undoToast button').click();
      t('excluir evento que se repete tem desfazer', sumiu && itens() === n && retrato() === e0);
    } else t('excluir evento que se repete tem desfazer', false);
    tecla('Escape'); await sleep(10);
    t('fechar o dia devolve o foco ao calendário refeito', !ativo('dayModal') && document.activeElement === cel());

    // --- desfazer da agenda-modelo não leva o que chegou no meio ---
    {
      const snap = JSON.stringify(loadEvents()), ev = loadEvents();
      (ev['2027-01-05'] = ev['2027-01-05'] || []).push({ id: 'agsem-x', text: 'bloco' }, { id: 'novo', text: 'criado no meio' }); saveEvents(ev);
      desfazAgendaSemana(snap);
      const l = Object.values(loadEvents()).flat().map(e => e.id);
      t('desfazer da agenda-modelo preserva evento novo', !l.includes('agsem-x') && l.includes('novo') && l.includes('ev1'));
    }

    // --- histórico pelo teclado ---
    localStorage.setItem('timerHistory', JSON.stringify({ '2027-01-13': { Trabalho: 3600000 } })); statsDirty();
    tab('history').click(); await sleep(10);
    const bar = () => document.querySelector('#chart .bar-col[data-date="2027-01-13"]');
    bar().focus(); tecla('Enter', bar());
    t('barra do gráfico abre com Enter e segue em foco', bar().classList.contains('selected') && document.activeElement === bar() && /quarta-feira 13\/1: 1h/.test(bar().getAttribute('aria-label')));
    tecla('Enter', bar());

    // --- o cartão Hoje e o topo dizem o mesmo número com a sessão rodando ---
    tab('timer').click(); renderToday(); await sleep(10);
    const xp = computeXp(); xp.hoje.xp += 7; pintaXpCard(xp); renderXpTop(xp);
    t('XP do topo e do cartão Hoje iguais', document.getElementById('xpHoje').textContent === document.querySelector('#xpTopPts b').textContent);

    // --- contraste mínimo de leitura (WCAG AA, 4,5:1) nos cinzas do tema ---
    const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const cor = (v) => { const e = document.createElement('i'); e.style.color = `var(${v})`; document.body.appendChild(e); const c = getComputedStyle(e).color; e.remove(); return c; };
    const razao = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const fundo = getComputedStyle(document.body).backgroundColor;
    t('cinza das legendas passa em 4,5:1 no fundo', razao(cor('--text-subtle'), fundo) >= 4.5 && razao(cor('--text-muted'), fundo) >= 7);

    // --- nenhum controle visível sem nome nas telas do dia a dia ---
    const semNome = (raiz) => [...document.querySelectorAll(raiz + ' button, ' + raiz + ' select, ' + raiz + ' input')].filter(e => e.offsetParent && e.type !== 'hidden' && !(e.textContent.trim() || e.getAttribute('aria-label') || e.title || e.placeholder || (e.labels && e.labels.length)));
    const falta = [];
    for (const p of ['timer', 'plano', 'history', 'agenda', 'cal']) { tab(p).click(); await sleep(10); for (const e of semNome('#' + p + '-panel')) falta.push(p + ':' + (e.id || e.className)); }
    t('controles das cinco abas têm nome' + (falta.length ? ' (' + falta.slice(0, 4).join(', ') + ')' : ''), falta.length === 0);

    h.clockOff(); tab('timer').click(); document.body.classList.toggle('authed', auth0); await sleep(10);
  },
});
