// Plano semanal, tracker e OKRs: o que o plano sabe não pode sumir nem mudar de sentido.
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'plano',
  run: async (h) => {
    const { t, sleep } = h;
    const fetch0 = window.fetch, api0 = window.API_BASE, code0 = syncCode, h2a0 = h2Active;
    const abre = async (sec) => { document.querySelector('.tab[data-panel="semestre"]').click(); h2Active = sec; renderH2(); await sleep(40); };
    const grava = (D) => { saveH2(D); h2ApplyPlanConfig(); };
    h.at('2027-01-11T09:00:00'); // segunda da semana 2
    localStorage.setItem('timerIsOwner', '1');
    localStorage.setItem('timerWeekPlan', JSON.stringify({ Trabalho: [8, 8, 8, 8, 8, 0, 0] }));
    localStorage.setItem('timerHistory', '{}'); localStorage.setItem('timerSessions', '{}'); localStorage.setItem('timerEvents', '{}');
    grava({
      wkw_1: 'Fechar planilha de tarifas ~3h',
      wkw_2: 'Valuation ORVR3 (DCF) ~8h\nReunião com RI 14/01 ~1h',
      wkw_3: 'Ler a Res. ANEEL 1.000/2021 ~2h',
      h2WkItems: [
        { id: 'i50', text: 'Mandar contrato assinado', rec: 'one', wk: '1' },
        { id: 'i51', text: 'Update semanal', rec: 'weekly' },
        { id: 'i52', text: 'Rascunho sem dono', rec: 'one', wk: '1', draft: true },
      ],
    });

    // --- plano-1: tarefa de semana única que ficou aberta continua aparecendo ---
    const late = h2DayPlanEntries().late.map(e => e.text);
    t('tarefa aberta da semana passada vai para Atrasados', late.includes('Mandar contrato assinado'));
    t('recorrente e rascunho da semana passada ficam de fora', !late.includes('Update semanal') && !late.includes('Rascunho sem dono'));
    { const D = loadH2(); D.wkit_i50_1 = true; saveH2(D); }
    t('tarefa feita sai de Atrasados', !h2DayPlanEntries().late.some(e => e.text === 'Mandar contrato assinado'));

    // --- plano-5: uma linha é um tópico, com ponto e tudo ---
    t('linha com ponto continua sendo um tópico', h2WkTopics(loadH2().wkw_3).length === 1);
    h2MoveTopic(2, 'Reunião com RI 14/01 ~1h', 3);
    t('arrastar outro tópico não corta o texto da semana', loadH2().wkw_3 === 'Ler a Res. ANEEL 1.000/2021 ~2h\nReunião com RI 14/01 ~1h');
    h2MoveTopic(3, 'Reunião com RI 14/01 ~1h', 2);

    // --- plano-3 e plano-6: âncora acende no 1º toque e anda com o tópico ---
    await abre('plano');
    const C = document.getElementById('h2Content');
    const btnA = () => [...C.querySelectorAll('tr[data-h2wk="2"] .wk-topic')].find(r => /Valuation/.test(r.textContent)).querySelector('.wk-anchor-btn');
    btnA().click();
    t('âncora acende no primeiro toque', !!loadH2().wkanchor_2 && btnA().classList.contains('on') && btnA().closest('.wk-topic').classList.contains('anchor'));
    h2MoveTopic(2, 'Valuation ORVR3 (DCF) ~8h', 3);
    t('âncora acompanha o tópico arrastado', !loadH2().wkanchor_2 && /Valuation/.test(loadH2().wkanchor_3 || ''));
    h2MoveTopic(3, 'Valuation ORVR3 (DCF) ~8h', 2);
    { const D = loadH2(); D.wkanchor_1 = 'Tópico que não existe mais ~2h'; saveH2(D); }
    t('âncora sem tópico não é citada', h2AnchorOf(1) === '' && /Valuation/.test(h2AnchorOf(2)));

    // --- plano-9: corrigir o texto não zera horas, dia, feito nem âncora ---
    {
      const tp = h2WkTopics(loadH2().wkw_2).find(x => /Valuation/.test(x)), k = h2TopicKey(2, tp), D = loadH2();
      D['wkday_2_t' + k.slice(k.lastIndexOf('_') + 1)] = '2027-01-12'; D[k] = true; D.wkanchor_2 = tp; saveH2(D);
      localStorage.setItem('timerSessions', JSON.stringify({ '2027-01-11': [{ category: 'Trabalho', subcategory: h2TopicTag(tp), durationMs: 5 * 3600000, at: new Date(2027, 0, 11, 8, 0).getTime() }] }));
    }
    const sess0 = localStorage.getItem('timerSessions');
    const edita = (fn) => { const a = loadH2().wkw_2, b = fn(a), D = loadH2(); D.wkw_2 = b; saveH2(D); h2TopicRenamed(2, a, b); };
    const ve = () => { const D = loadH2(), tp = h2WkTopics(D.wkw_2).find(x => /Valuation/.test(x)), k = h2TopicKey(2, tp), r = h2EstRows().find(x => x.n === 2 && x.tag === h2TopicTag(tp)); return { real: r.real, feito: !!D[k], dia: D['wkday_2_t' + k.slice(k.lastIndexOf('_') + 1)], anc: h2AnchorOf(2) === tp }; };
    edita(v => v.replace('(DCF)', '(DCF e múltiplos)'));
    let v = ve();
    t('texto corrigido mantém horas, feito, dia e âncora', v.real === 5 && v.feito && v.dia === '2027-01-12' && v.anc);
    edita(x => x.replace('ORVR3', 'SBSP3'));
    v = ve();
    t('trocar a empresa é outra entrega: começa do zero', v.real === 0 && !v.feito);
    edita(x => x.replace('SBSP3', 'ORVR3'));
    t('voltar ao texto devolve as horas', ve().real === 5);
    t('as sessões gravadas não foram tocadas', localStorage.getItem('timerSessions') === sess0);

    // --- plano-15: item em semana que não existe não some ---
    {
      const D = loadH2(); D.h2WkItems = h2WkItemsArr(D).concat([{ id: 'i99', text: 'Item da semana quarenta', rec: 'one', wk: '40' }]); D.wk_1 = true; saveH2(D);
    }
    renderH2(); await sleep(40);
    t('item fora do plano aparece para corrigir ou excluir', !!C.querySelector('[data-h2itext="i99"]'));

    // --- plano-10: início do plano é sempre segunda ---
    { const D = loadH2(); D.planStart = '2027-01-06'; saveH2(D); h2ApplyPlanConfig(); }
    t('início numa quarta vira a segunda daquela semana', H2_WEEKPLAN[0].s === '2027-01-04');
    { const D = loadH2(); delete D.planStart; saveH2(D); h2ApplyPlanConfig(); }

    // --- plano-3: a nota pode ser reescrita quantas vezes quiser, e a falha traz o botão ---
    renderH2(); await sleep(40);
    let calls = 0; const horas = [];
    window.API_BASE = 'https://api.teste'; syncCode = syncCode || 'teste';
    localStorage.setItem('timerHistory', JSON.stringify({ '2027-01-05': { Trabalho: 5 * 3600000 }, '2027-01-10': { Trabalho: 2 * 3600000 } }));
    window.fetch = (u, o) => {
      if (!String(u).includes('week-note')) return fetch0(u, o);
      calls++; try { horas.push(JSON.parse(o.body).hours); } catch {}
      return Promise.resolve(calls === 1 ? new Response('{"detail":"falha"}', { status: 500 }) : new Response(JSON.stringify({ note: 'nota ' + calls }), { status: 200 }));
    };
    await h2GenWeekNote(1, true);
    const nota = () => C.querySelector('tr[data-h2wk="1"] .wk-ai-note'), clicaNota = async () => { nota().querySelector('[data-wknote]').click(); await sleep(60); };
    t('falha da nota traz o botão de tentar de novo', !!nota().querySelector('[data-wknote]'));
    await clicaNota(); await clicaNota();
    t('reescrever a nota funciona mais de uma vez', calls === 3 && /nota 3/.test(nota().textContent));
    t('a nota conta a semana inteira, domingo incluído', horas[0] && horas[0].Trabalho === 7);
    window.fetch = fetch0; window.API_BASE = api0; syncCode = code0;

    // --- plano-4: score de OKR com milhar, percentual e fração ---
    const sc = (b, m, a) => h2AutoScore({ okr_X_baseline: b, okr_X_meta: m, okr_X_atual: a }, { code: 'X' });
    const perto = (a, b) => a != null && Math.abs(a - b) < 0.011;
    t('OKR: 1.200 é mil e duzentos', perto(sc('800', '1.200', '1.000'), 0.5) && perto(sc('900', '1200', '1.050'), 0.5));
    t('OKR: 7/10 vale 70% quando a meta fala em %', perto(sc('50%', '80%', '7/10'), 0.67) && perto(sc('0', '100%', '3/4'), 0.75));
    t('OKR: decimal e "menor é melhor" seguem iguais', perto(sc('1.5', '2.5', '2'), 0.5) && perto(sc('12%', '≤8%', '10%'), 0.5) && perto(sc('0.125', '0.5', '0.25'), 0.33));

    // --- plano-11: só é data o que é data ---
    const dt = (s) => h2ParseDateInText(s, '2027');
    t('radar não inventa prazo', dt('ligar para 25 janelas') === null && dt('as 5 maiores posições') === null && dt('entregar 31/02') === null);
    t('radar lê data por extenso', dt('assembleia em 14 de janeiro') === '2027-01-14' && dt('até 05/mai') === '2027-05-05' && dt('call 14/01') === '2027-01-14');

    // --- plano-8 e plano-12: tracker de balanço ---
    h.at('2027-02-20T18:20:00');
    { const D = loadH2(); D.earnTracker = [{ id: 'e1', tk: 'EGIE3', dt: '2027-02-18', nt: false, md: true, mdAt: new Date(2027, 1, 19, 9).getTime() }, { id: 'e2', tk: 'CPFE3', dt: '2027-03-01' }]; saveH2(D); }
    document.querySelector('.tab[data-panel="plano"]').click(); renderEarnTracker(); await sleep(40);
    const trk = document.getElementById('earnTrackerCard');
    t('nunca diz "vence em 0h"', !/vence em 0h/.test(trk.textContent) && !/estourou 0d/.test(trk.textContent));
    const e0 = JSON.stringify(loadH2().earnTracker);
    trk.querySelector('[data-earndel="e1"]').click(); await sleep(20);
    const saiu = loadH2().earnTracker.length === 1;
    document.querySelector('#undoToast button').click(); await sleep(20);
    t('excluir do tracker tem desfazer, com as horas', saiu && JSON.stringify(loadH2().earnTracker) === e0);

    // --- plano-13: valor estranho no documento não vira HTML ---
    { const D = loadH2(), m = h2Months()[0]; D['var_0_' + m.id] = '<img src=x data-sonda>'; saveH2(D); }
    await abre('scorecard');
    t('valor do documento não entra como HTML', !document.querySelector('#h2Content [data-sonda]'));

    h2Active = h2a0; h.clockOff();
    document.querySelector('.tab[data-panel="timer"]').click();
  },
});
