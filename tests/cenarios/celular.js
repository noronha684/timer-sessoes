// Tela estreita. No smoke comum a janela tem ~500 px (faixa de 520 do CSS); as regras de 480 só
// valem no emulador: node tests/lab.js --device "iPhone 15" --smoke
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'celular',
  run: async (h) => {
    const { t, sleep } = h;
    const tab = (p) => document.querySelector(`.tab[data-panel="${p}"]`);
    const larg = () => document.documentElement.clientWidth;
    const estouro = () => document.documentElement.scrollWidth - larg();
    const dono0 = localStorage.getItem('timerIsOwner');
    localStorage.setItem('timerIsOwner', '1'); h2ApplyPlanConfig();
    h.at('2027-01-13T15:10:00');

    const D = loadH2();
    Object.assign(D, { wkw_1: 'Iniciação longa com nome comprido de propósito ~6h\nLeitura do release ~3h', wkw_2: 'Reunião com o RI 14/01 ~1h\nModelo: receita ~4h\nValuation ~4h\nRevisão semanal' });
    D.earnTracker = [{ id: 'r1', tk: 'ABCD3', date: '2027-01-12' }];
    saveH2(D);
    localStorage.setItem('timerEvents', JSON.stringify({ '2027-01-15': [{ id: 'a', text: 'Reunião com nome bem comprido', time: '10:00' }, { id: 'b', text: 'Outra coisa', recur: 'weekly' }, { id: 'c', text: 'Terceira' }], '2027-01-13': [{ id: 'd', text: 'Dentista' }] }));
    localStorage.setItem('timerHistory', JSON.stringify({ '2027-01-05': { Trabalho: 7200000 }, '2027-01-12': { Trabalho: 25200000 } })); statsDirty();

    const passou = [];
    for (const p of ['timer', 'plano', 'history', 'agenda', 'cal', 'semestre']) { tab(p).click(); await sleep(10); if (estouro() > 0) passou.push(p + ' ' + estouro()); }
    for (let i = 0; i < document.querySelectorAll('#h2Subnav .h2-chip').length; i++) {
      document.querySelectorAll('#h2Subnav .h2-chip')[i].click(); await sleep(10);
      if (estouro() > 0) passou.push('seção ' + (i + 1) + ' ' + estouro());
      const c = document.querySelector('#h2Subnav .h2-chip.active').getBoundingClientRect();
      if (c.left < -1 || c.right > larg() + 1) passou.push('chip ' + (i + 1) + ' fora da tela');
    }
    t('nenhuma aba nem seção do Semestre passa da largura da tela' + (passou.length ? ' (' + passou.join(', ') + ')' : ''), passou.length === 0);

    // calendário do mês: o que aparece aparece inteiro, e o "+N" fecha a conta
    tab('cal').click(); calMonthOffset = 0; renderCalendar(); await sleep(10);
    const cel = document.querySelector('.cal-cell[data-key="2027-01-15"]'), cx = cel.getBoundingClientRect();
    const it = [...cel.querySelectorAll('.cal-events > *')].filter(e => e.getBoundingClientRect().height);
    const mais = it.find(e => /^\+\d/.test(e.textContent.trim())), nMais = mais ? Number(mais.textContent.trim().slice(1).match(/\d+/)[0]) : 0;
    const total = eventsForDay('2027-01-15', loadEvents()).length + (h2PlanCalEntries()['2027-01-15'] || []).length;
    if (larg() <= 480) t('dia cheio do calendário: nada cortado e "+N" certo', it.every(e => e.getBoundingClientRect().bottom <= cx.bottom) && it.length - (mais ? 1 : 0) + nMais === total && it.length <= 3);

    // plano semanal: a coluna Datas vira linha dentro dos tópicos
    [...document.querySelectorAll('.tab')].find(e => e.dataset.panel === 'semestre').click();
    h2Active = 'plano'; renderH2(); await sleep(10);
    const tr = document.querySelector('tr[data-h2wk="2"]');
    t('plano semanal no celular: datas dentro da linha, sem coluna própria', getComputedStyle(tr.children[1]).display === 'none' && /11.*15/.test(tr.querySelector('.wk-dates-inline').textContent) && tr.querySelector('.wk-dates-inline').offsetHeight > 0);

    // mês no gráfico: barra larga o bastante para tocar; 7 dias volta ao espaçamento de sempre
    tab('history').click(); const rt = [...document.querySelectorAll('.range-tab')];
    rt.find(e => /Mês/.test(e.textContent)).click(); await sleep(10);
    const barra = Math.min(...[...document.querySelectorAll('#chart .bar-col')].map(e => e.getBoundingClientRect().width));
    const mes = document.getElementById('chart').classList.contains('month');
    rt.find(e => /7 dias/.test(e.textContent)).click();
    t('barras do mês com 7 px ou mais', barra >= 7 && mes && !document.getElementById('chart').classList.contains('month'));

    // revisão da semana: hoje ainda não acabou, então não "faltou"
    localStorage.setItem('timerWeekPlan', JSON.stringify({ Trabalho: [8, 8, 8, 8, 8, 0, 0] })); statsDirty();
    h.at('2027-01-11T07:00:00'); tab('plano').click(); await sleep(10);
    const seg = document.getElementById('weekReviewCard').textContent;
    h.at('2027-01-12T10:00:00'); renderPlano(); await sleep(10);
    t('"faltou" não acusa o dia de hoje, só o que passou', !/faltou em Seg/.test(seg) && /faltou em Seg/.test(document.getElementById('weekReviewCard').textContent));

    // textos
    h.at('2027-01-13T15:10:00'); renderPlano(); await sleep(10);
    const plano = document.getElementById('plano-panel').textContent;
    t('Plano sem jargão nem marcação crua', !/pool/.test(plano) && !/~1h/.test(document.getElementById('deadlineRadar').textContent) && /Reunião com o RI/.test(document.getElementById('deadlineRadar').textContent));
    h.at('2027-01-05T10:00:00'); h2Active = 'fechamento'; window._h2FechPrev = false;
    t('fechamento: data brasileira e "1 semana"', /Fechamento — 04\/01 a 05\/01\/2027/.test(h2SecFechamento(loadH2())) && /em 1 semana /.test(h2SecFechamento(loadH2())));

    h2Active = 'okrs'; h.clockOff();
    if (dono0 == null) localStorage.removeItem('timerIsOwner'); else localStorage.setItem('timerIsOwner', dono0);
    h2ApplyPlanConfig(); tab('timer').click();
  },
});
