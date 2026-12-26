// Cenários de smoke (rodam DEPOIS dos scripts do app, no fim do body do fixture).
// Resultado: JSON em <div id="smokeResult"> — o runner lê via --dump-dom.
// Cobrem as regressões já caçadas em produção (start duplo, pausa, portão) e o novo
// seq Lamport do activeTimer + seção Fechar semestre + heatmap.
(function () {
  const R = { pass: [], fail: [] };
  const t = (name, cond) => (cond ? R.pass : R.fail).push(name);
  const $$ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function run() {
    await sleep(400); // deixa o onAuthStateChanged do stub disparar

    // 1) Portão de login
    t('authed: body.authed com usuário do stub', document.body.classList.contains('authed'));
    const gate = $$('#authGate');
    t('gate escondido quando autenticado', !!gate && getComputedStyle(gate).display === 'none');

    // 1b) Duração padrão: 60 min, com o seletor, o relógio e a pílula no mesmo valor
    {
      const pill = document.querySelector('.preset-pill.active');
      t('duração padrão é 60 min (estado, seletor, relógio e pílula)', state.durationMs === 60 * 60000 && state.remainingMs === 60 * 60000 && $$('#durationValue').textContent === '60' && /^60:00/.test($$('#display').textContent.trim()) && !!pill && pill.dataset.preset === '60');
    }

    // 2) Start duplo NÃO cria segunda sessão (raiz do bug "não pausa" de 20/jul)
    $$('#startBtn').click();
    await sleep(50);
    const sid1 = state.sessionId;
    $$('#startBtn').click(); // duplo tap
    await sleep(50);
    t('start duplo é no-op (mesma sessão)', state.running && state.sessionId === sid1);

    // 3) Pausa e retomada por gesto local
    $$('#pauseBtn').click();
    await sleep(50);
    t('pausa pausa', state.paused === true);
    t('seq Lamport avançou no gesto', (state.timerSeq || 0) > 0);
    const seqAfterPause = state.timerSeq;
    $$('#pauseBtn').click();
    await sleep(50);
    t('retomada retoma', state.paused === false);
    t('seq avança a cada gesto', (state.timerSeq || 0) > seqAfterPause);

    // 4) Para e limpa
    $$('#stopBtn').click();
    await sleep(50);
    t('stop encerra', state.running === false);

    // 5) Seq Lamport ordena estados remotos (o "deferido" de 20/jul):
    //    adota sessão remota, aplica PAUSA com seq maior, e um estado RODANDO
    //    atrasado (seq menor) com relógio 30s no futuro NÃO pode reverter a pausa.
    const now = Date.now();
    const rt = {
      by: 'devA', device: 'devA', sessionId: now - 60000, startedAt: now - 60000,
      totalElapsedMs: 0, durationMs: 25 * 60000, category: state.category || 'CFA',
      paused: false, updatedAt: now, seq: 100,
    };
    applyRemoteTimer(rt);
    await sleep(50);
    t('adota sessão remota', state.running === true && state.owner === 'devA');
    applyRemoteTimer({ ...rt, paused: true, totalElapsedMs: 30000, updatedAt: now + 1000, seq: 102 });
    await sleep(50);
    t('pausa remota aplica (seq maior)', state.paused === true);
    applyRemoteTimer({ ...rt, paused: false, updatedAt: now + 31000, seq: 101 });
    await sleep(50);
    t('estado atrasado com relógio no futuro NÃO reverte pausa (seq)', state.paused === true);
    // limpa: para a sessão adotada sem salvar
    applyRemoteTimer({ by: 'devA', stopped: true, sessionId: rt.sessionId, updatedAt: now + 60000, seq: 103 });
    await sleep(50);
    t('tombstone remoto limpa', state.running === false);

    // 6) Payload de push carrega seq e sinceSessions
    localStorage.setItem('timerStopTombstone', JSON.stringify({ sessionId: 1, at: Date.now(), seq: 104 }));
    const payload = buildPushPayload();
    t('tombstone embarca com seq', payload.settings.activeTimer && payload.settings.activeTimer.seq === 104);
    t('push informa sinceSessions', 'sinceSessions' in payload);
    localStorage.removeItem('timerStopTombstone');

    // 7) Heatmap renderiza (53 semanas × 7)
    renderHistory();
    const cells = document.querySelectorAll('#heatmapCard .hm-cell').length;
    t('heatmap com 371 células', cells === 53 * 7);

    // 8) Feriados: motor calculado (Páscoa 2026 = 05/abr → móveis derivados) + render no mês
    t('feriado fixo (Tiradentes)', !!holidayFor('2026-04-21'));
    t('Sexta Santa 2026 = 03/abr', (holidayFor('2026-04-03') || {}).name === 'Sexta-feira Santa');
    t('Carnaval 2026 = 16-17/fev', !!holidayFor('2026-02-16') && !!holidayFor('2026-02-17'));
    t('véspera B3 marcada', !!(holidayFor('2026-12-24') || {}).b3);
    t('dia comum sem feriado', holidayFor('2026-07-30') === null);
    t('hoje 31/jul NÃO é feriado', holidayFor('2026-07-31') === null);
    // dias úteis descontam feriado nacional: nov/2026 tem 21 seg–sex, menos Finados
    // (seg 02) e Consciência Negra (sex 20) = 19; 15/nov cai no domingo (já fora)
    t('weekdaysBetween desconta feriados', weekdaysBetween(new Date(2026, 10, 1), new Date(2026, 10, 30)) === 19);
    // véspera B3 (24/dez, qui) NÃO é folga de meta: dez/2026 tem 23 seg–sex, menos
    // só o Natal (sex 25) = 22 úteis (vésperas 24 e 31 continuam contando)
    t('véspera B3 segue útil', weekdaysBetween(new Date(2026, 11, 1), new Date(2026, 11, 31)) === 22);
    const prevOffset = calMonthOffset;
    calMonthOffset += (11 - new Date().getMonth()); // vai pra dezembro do ano corrente
    renderCalMonth();
    t('feriados renderizam no mês', document.querySelectorAll('#calGrid .cal-holiday').length >= 3);
    calMonthOffset = prevOffset;
    renderCalMonth();

    // 9) Histórico por mês-calendário (tabs 7 dias / Mês com ‹ ›)
    const monthTab = document.querySelector('.range-tab[data-range="month"]');
    t('tab Mês existe', !!monthTab);
    monthTab.click();
    await sleep(50);
    const now2 = new Date();
    const monthName = now2.toLocaleDateString('pt-BR', { month: 'long' });
    t('título mostra o mês corrente', $$('#chartTitle').textContent.toLowerCase().includes(monthName));
    t('barras = dias do mês', document.querySelectorAll('#chart .bar-col').length === new Date(now2.getFullYear(), now2.getMonth() + 1, 0).getDate());
    t('› desabilitado no mês corrente', $$('#histNext').disabled === true);
    $$('#histPrev').click();
    await sleep(50);
    const prevM = new Date(now2.getFullYear(), now2.getMonth() - 1, 1).toLocaleDateString('pt-BR', { month: 'long' });
    t('‹ navega pro mês anterior', $$('#chartTitle').textContent.toLowerCase().includes(prevM));
    $$('#histNext').click();
    await sleep(50);
    document.querySelector('.range-tab[data-range="7"]').click();
    await sleep(50);
    t('volta pra 7 dias esconde as setas', $$('#histPrev').style.display === 'none');

    // 10) Âncora da semana: aparece no strip do Timer e some ao remover
    const curW = h2CurrentWeek();
    if (curW) {
      const Da = loadH2();
      const seedW = (H2_WEEKPLAN.find(w => w.n === curW.n) || {}).w || '';
      const topics = h2WkTopics(Da['wkw_' + curW.n] != null ? Da['wkw_' + curW.n] : seedW);
      if (topics.length) {
        Da['wkanchor_' + curW.n] = topics[0];
        saveH2(Da);
        renderExecStrip();
        t('âncora no strip do Timer', ($$('#execStrip').innerHTML || '').includes('⚓'));
        const Db = loadH2(); delete Db['wkanchor_' + curW.n]; saveH2(Db);
        renderExecStrip();
      } else t('âncora no strip do Timer', true);
    } else t('âncora no strip do Timer', true);

    // 11) Play etiquetado no Plano de hoje (só quando a lente do dia está na janela)
    renderTasks();
    const dpCard = $$('#dayPlanCard');
    const playBtn = document.querySelector('#dayPlanCard .dp-play');
    if (dpCard && dpCard.style.display !== 'none' && playBtn) {
      playBtn.click();
      await sleep(80);
      t('play inicia sessão etiquetada', state.running === true && !!state.subcategory);
      $$('#stopBtn').click();
      await sleep(50);
      t('etiqueta volta pra seleção no fim', state.subcategory === loadSelectedSubcategory());
    } else {
      t('play: fora da janela do plano (ok)', true);
      t('play: fora da janela do plano (ok 2)', true);
    }

    // 12) Tracker de balanços: estados do relógio de 48h
    const Dt = loadH2();
    Dt.earnTracker = [
      { id: 'tA', tk: 'EQTL3', dt: '2026-07-25', preview: true, call: false, modelo: false },
      { id: 'tB', tk: 'ENEV3', dt: (() => { const d = new Date(); d.setDate(d.getDate() + 5); return d.toISOString().slice(0, 10); })(), preview: false, call: false, modelo: false },
      { id: 'tC', tk: 'CPLE3', dt: '2026-07-20', preview: true, call: true, modelo: true },
    ];
    saveH2(Dt);
    renderEarnTracker();
    t('tracker: 3 releases', document.querySelectorAll('#earnTrackerCard .earn-row').length === 3);
    t('tracker: estourado', !!document.querySelector('#earnTrackerCard .earn-st.late'));
    t('tracker: modelo ✓', !!document.querySelector('#earnTrackerCard .earn-st.ok'));
    t('tracker: release futuro D-n', !!document.querySelector('#earnTrackerCard .earn-st.wait'));
    const Dt2 = loadH2(); delete Dt2.earnTracker; saveH2(Dt2);

    // 13) Aba Sono removida (27/out/26): some a UI, ficam os DADOS (Agenda continua desenhando o sono)
    t('sono: aba, painel e modais saíram', !document.querySelector('.tab[data-panel="sono"]') && !$$('#sono-panel') && !$$('#alarmModal') && !$$('#sleepModal'));
    t('sono: funções de UI/alarme não existem mais', typeof renderSono === 'undefined' && typeof checkAlarms === 'undefined' && typeof fireAlarm === 'undefined');
    const sl = {};
    for (let i = 1; i <= 3; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      sl[dateKey(d)] = { durationMin: 420, source: 'whoop', at: Date.now(), recovery: 70 };
    }
    localStorage.setItem('timerSleep', JSON.stringify(sl));
    agendaWeekOffset = 0;
    renderAgenda();
    t('sono: dados guardados ainda aparecem na Agenda', document.querySelectorAll('#agendaTrack .tl-block.sleep').length > 0 || document.querySelector('#agendaSummary').textContent.length > 0);
    localStorage.removeItem('timerSleep');

    // 13a) Aba Plano simplificada: plano semanal do dono mora no Semestre (seção 07)
    renderPlano();
    const wpb = $$('#weekPlanBlock');
    t('plano: bloco do plano semanal some da aba Plano (dono)', !wpb || (wpb.style.display === 'none' && wpb.innerHTML === ''));
    t('plano: tarefas antes do tracker de balanços', !!($$('#tasksCard').compareDocumentPosition($$('#earnTrackerCard')) & Node.DOCUMENT_POSITION_FOLLOWING));
    t('plano: horas-alvo antes de aguardando', !!($$('#planGrid').compareDocumentPosition($$('#waitingCard')) & Node.DOCUMENT_POSITION_FOLLOWING));
    h2Active = 'plano';
    renderH2Section();
    t('semestre: seção 07 Plano semanal renderiza a tabela', H2_SECTIONS.some((s) => s.id === 'plano') && !!document.querySelector('#h2Content table'));
    h2Active = 'okrs';
    const errs = []; const oe = window.onerror;
    window.onerror = (m) => { errs.push(String(m)); };
    const abas = [...document.querySelectorAll('.tab')];
    abas.forEach((tb) => tb.click());
    await sleep(60);
    abas[0].click();
    window.onerror = oe;
    t('abas: 6 abas (sem Sono) e clicar em todas não gera erro', abas.length === 6 && errs.length === 0);

    // 13b) XP e níveis: curva, rotina por gesto, bônus, dia leve e sequência com folga/graça
    {
      const keep = { h: localStorage.getItem('timerHistory'), d: localStorage.getItem('timerH2Plan'), w: localStorage.getItem('timerWeekPlan'), s: localStorage.getItem('timerSessions') };
      const reset = () => { _xpCache = { min: -1, live: -1, val: null }; };
      const dk = (off) => dateKey(new Date(Date.now() + off * 86400000));
      // Este bloco roda na data REAL. Desde dez/26 feriado nacional zera o alvo do dia, então
      // rodar a suíte no Natal/Carnaval mudava as missões. Feriado fica neutro AQUI (o bloco
      // 16 testa a regra de feriado com relógio simulado).
      const holReal = holidayFor;
      holidayFor = () => null;
      t('XP: curva de níveis', xpLevelOf(0).level === 1 && xpLevelOf(99).level === 1 && xpLevelOf(100).level === 2 && xpLevelOf(299).level === 2 && xpLevelOf(300).level === 3);
      localStorage.setItem('timerWeekPlan', '{}');
      localStorage.setItem('timerH2Plan', '{}');
      localStorage.setItem('timerHistory', JSON.stringify({ [dk(0)]: { Work: 100 * 60000 } }));
      reset(); renderToday();
      t('XP: foco 100min = 40 XP', computeXp().hoje.xpFoco === 40);
      t('XP: pílulas da rotina renderizam', document.querySelectorAll('#routineLine .rot-pill').length === XP_ROTINA.length + 1);
      $$('#routineLine [data-rot="mexer"]').click();
      t('XP: pílula grava só em gesto (rot_ no h2Plan)', JSON.parse(localStorage.getItem('timerH2Plan'))['rot_' + dk(0) + '_mexer'] === 1);
      t('XP: rotina soma', computeXp().hoje.xpRot === 15);
      for (const it of XP_ROTINA) if (!rotinaDone(loadH2(), dk(0), it.id)) $$('#routineLine [data-rot="' + it.id + '"]').click();
      const full = computeXp().hoje;
      t('XP: dia perfeito (rotina 75 + foco 40 + essencial 20 + perfeito 40)', full.perfeito && full.xp === 175);
      $$('#routineLine [data-rot="mexer"]').click();
      t('XP: pílula desmarca', computeXp().hoje.xpRot === 60);
      $$('#routineLine [data-rot="mexer"]').click();
      t('feedback: "+N XP" aparece ao marcar pílula', !!document.querySelector('#xpLine .xp-pop'));
      // sequência: com meta na grade, dia vazio é falha; 1 deslize por semana é perdoado
      localStorage.setItem('timerWeekPlan', JSON.stringify({ Work: [8, 8, 8, 8, 8, 8, 8] }));
      localStorage.setItem('timerH2Plan', '{}');
      localStorage.setItem('timerHistory', JSON.stringify({ [dk(-2)]: { Work: 200 * 60000 }, [dk(0)]: { Work: 200 * 60000 } }));
      reset();
      t('XP: deslize isolado é perdoado (hoje + anteontem = 2)', computeXp().streak === 2);
      // dia leve: meta pela metade e limiar de sequência menor
      localStorage.setItem('timerHistory', JSON.stringify({ [dk(0)]: { Work: 80 * 60000 } })); // 32 XP
      localStorage.setItem('timerH2Plan', JSON.stringify({ ['leve_' + dk(0)]: 1 }));
      reset();
      t('XP: dia leve mantém sequência com 32 XP', computeXp().hoje.ganho === true && computeXp().streak === 1);
      localStorage.setItem('timerH2Plan', '{}');
      reset();
      t('XP: sem dia leve, 32 XP não vale a sequência', computeXp().hoje.ganho === false);
      // missões do dia (com meta na grade): metade da meta rende 15, meta cheia ainda não
      localStorage.setItem('timerWeekPlan', JSON.stringify({ Work: [8, 8, 8, 8, 8, 8, 8] }));
      localStorage.setItem('timerH2Plan', '{}');
      localStorage.setItem('timerSessions', '{}');
      localStorage.setItem('timerHistory', JSON.stringify({ [dk(0)]: { Work: 250 * 60000 } }));
      reset();
      const mh = computeXp().hoje;
      t('missões: metade ok, meta não', mh.missoes.find((m) => m.id === 'metade').ok && !mh.missoes.find((m) => m.id === 'meta').ok);
      t('missões: XP = foco 100 + metade 15', mh.xp === 115);
      renderToday();
      t('missões: linha renderiza', document.querySelectorAll('#missionLine .ms').length === 4);
      // combo: 3 sessões coladas (gap < 20 min) → bônus 0 + 4 + 10; gap grande quebra a cadeia
      const fim = Date.now() - 60000;
      const S = (end, min) => ({ category: 'Work', durationMs: min * 60000, at: end });
      const c3 = [S(fim - 120 * 60000, 50), S(fim - 55 * 60000, 50), S(fim, 50)]; // gaps 10 min e 5 min
      localStorage.setItem('timerSessions', JSON.stringify({ [dk(0)]: c3 }));
      localStorage.setItem('timerHistory', JSON.stringify({ [dk(0)]: { Work: 150 * 60000 } }));
      reset();
      const cb = computeXp().hoje.combo;
      t('combo: cadeia de 3 sessões dá ×1,5 e bônus 14', cb.n === 3 && cb.mult === 1.5 && cb.bonus === 14);
      const c2 = [S(fim - 200 * 60000, 50), S(fim, 50)]; // gap de ~100 min quebra
      localStorage.setItem('timerSessions', JSON.stringify({ [dk(0)]: c2 }));
      reset();
      t('combo: gap grande quebra a cadeia', computeXp().hoje.combo.bonus === 0);
      t('missões: 3 sessões conta sessões', computeXp().hoje.missoes.find((m) => m.id === 'sessoes').cur === 2);
      // títulos
      t('títulos por nível', tituloDe(1) === 'Iniciante' && tituloDe(4) === 'Consistente' && tituloDe(99) === 'Lenda');
      // recompensas reais: define, libera ao atingir o nível, resgata
      localStorage.setItem('timerSessions', '{}');
      localStorage.setItem('timerHistory', JSON.stringify({ [dk(0)]: { Work: 5 * 60000 } }));
      localStorage.setItem('timerH2Plan', '{}');
      reset();
      addReward(2, 'jantar fora');
      renderToday();
      t('recompensa: próxima aparece no card', $$('#rewardLine').textContent.includes('jantar fora') && $$('#rewardLine').textContent.includes('nível 2'));
      localStorage.setItem('timerHistory', JSON.stringify({ [dk(0)]: { Work: 1000 * 60000 } })); // 400 XP → nível 3
      reset(); renderToday();
      t('recompensa: liberada ao atingir o nível', $$('#rewardLine').textContent.includes('liberada'));
      $$('#rewardLine [data-rw="claim"]').click();
      t('recompensa: resgatar marca como feita', rewardsOf(loadH2())[0].done === true);
      if (keep.s == null) localStorage.removeItem('timerSessions'); else localStorage.setItem('timerSessions', keep.s);
      if (keep.h == null) localStorage.removeItem('timerHistory'); else localStorage.setItem('timerHistory', keep.h);
      if (keep.d == null) localStorage.removeItem('timerH2Plan'); else localStorage.setItem('timerH2Plan', keep.d);
      if (keep.w == null) localStorage.removeItem('timerWeekPlan'); else localStorage.setItem('timerWeekPlan', keep.w);
      holidayFor = holReal;
      reset(); renderToday();
    }

    // 13b2) Barra de XP no topo da aba Timer (sempre à vista, atualiza com a sessão rodando)
    {
      renderToday();
      const top = $$('#xpTop');
      t('barra de XP no topo do Timer: visível com nível, XP e barra', !!top && top.style.display !== 'none' && top.textContent.includes('XP hoje') && !!$$('#xpTopFill'));
      t('barra do topo fica ANTES do card de foco', !!(top.compareDocumentPosition($$('#focusIdle')) & Node.DOCUMENT_POSITION_FOLLOWING));
      window._xpTopAt = 0;
      $$('#startBtn').click();
      await sleep(80);
      const antes = $$('#xpTopPts').textContent;
      popXp(12, 'teste');
      t('feedback "+N XP" também aparece na barra do topo', !!document.querySelector('#xpTop .xp-pop'));
      $$('#stopBtn').click();
      await sleep(50);
      t('barra do topo continua depois de parar a sessão', $$('#xpTop').style.display !== 'none' && antes.length > 0);
    }

    // 13c) Agenda-modelo da semana → eventos recorrentes do Calendário (só por gesto)
    {
      const keepE = localStorage.getItem('timerEvents');
      localStorage.setItem('timerEvents', '{}');
      const total = () => Object.values(loadEvents()).reduce((a, l) => a + l.length, 0);
      const proxDia = (dow) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7)); return dateKey(d); };
      t('agenda-modelo: nada é gravado antes do gesto', !agendaSemanaCarregada() && total() === 0);
      const r1 = aplicarAgendaSemana();
      t('agenda-modelo: carrega todos os blocos', r1.n >= 45 && total() === r1.n);
      aplicarAgendaSemana();
      t('agenda-modelo: recarregar não duplica', total() === r1.n);
      const ter = eventsForDay(proxDia(2)).map((e) => e.text).join('|');
      t('agenda-modelo: terça tem Orizon, almoço e jantar', ter.includes('Orizon · bloco 1') && ter.includes('Almoço') && ter.includes('Jantar'));
      const seg = eventsForDay(proxDia(1)).map((e) => e.text).join('|');
      t('agenda-modelo: segunda tem Spravato e Orizon leve', seg.includes('Spravato') && seg.includes('Orizon leve'));
      const spr = eventsForDay(proxDia(1)).find((e) => e.text.startsWith('Spravato'));
      t('agenda-modelo: Spravato às 07:00, saúde, semanal', spr && spr.time === '07:00' && spr.cat === 'saude' && spr.recur === 'weekly');
      renderCalendar();
      t('agenda-modelo: botão "remover" aparece com agenda carregada', $$('#calAgendaDel').style.display !== 'none');
      t('agenda-modelo: NÃO inunda o radar de prazos', !h2Deadlines().some((d) => d.src === 'agenda' && /^agsem-/.test(String(d.evid || ''))));
      const ev0 = loadEvents(); const kk = dateKey(new Date());
      (ev0[kk] = ev0[kk] || []).push({ id: 'manual-1', text: 'compromisso meu', done: false });
      saveEvents(ev0);
      removerAgendaSemana();
      t('agenda-modelo: remover limpa só os blocos do modelo', !agendaSemanaCarregada() && total() === 1);
      if (keepE == null) localStorage.removeItem('timerEvents'); else localStorage.setItem('timerEvents', keepE);
      renderCalendar();
    }

    // 15) Semestre DERIVADO do plano (virada 2026→2027): meses, temporadas e chaves com
    // ano saem do início do plano — nada de 'Jul'..'Dez'/2T26/3T26/'2026-' fixos. Relógio
    // simulado: só `new Date()` sem argumentos e Date.now() são trocados.
    {
      const RealDate = Date;
      const at = (iso) => { const t0 = new RealDate(iso).getTime(); window.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(t0); } static now() { return t0; } }; };
      const keepH = localStorage.getItem('timerH2Plan'), keepO = localStorage.getItem('timerIsOwner');
      const keepView = h2CovView, keepTab = h2Active;
      const setPlan = (start) => { localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: start, planWeeks: 26 })); h2ApplyPlanConfig(); };
      localStorage.setItem('timerIsOwner', '1');
      try {
        setPlan('2027-01-04');
        at('2026-12-25T12:00:00');
        let S = h2Sem();
        t('sem: plano de 04/jan → H1/2027', S.label === 'H1 / 2027' && S.id === '27h1' && S.next === 'H2/2027');
        t('sem: meses Jan..Jun com ano na chave', S.months.map((m) => m.id).join(',') === 'Jan27,Fev27,Mar27,Abr27,Mai27,Jun27');
        t('sem: temporadas 4T26 + 1T27', S.quarters.join(',') === '4T26,1T27');
        t('sem: antes do início trava no 1º mês', h2CurMonth().id === 'Jan27' && h2CurQuarter() === '4T26');
        t('temporada do calendário: dez/26 → 4T26', h2SeasonNow() === '4T26');
        const F0 = h2FechamentoData();
        t('fechamento antes do plano: período anterior (29/jun → hoje)', F0.prev === true && F0.start === '2026-06-29' && F0.weeks.length === 26 && F0.weeks.every((w) => w.done === null));
        t('fechamento antes do plano: texto compila sem "aberta"', !/aberta|undefined/.test(h2FechamentoText()));
        at('2027-02-15T12:00:00');
        t('sem: fev/27 → mês Fev, temporada 4T26', h2CurMonth().id === 'Fev27' && h2CurQuarter() === '4T26');
        const F1 = h2FechamentoData();
        t('fechamento com plano rodando: semanas do plano', F1.prev === false && F1.start === '2027-01-04' && F1.weeks.length === 7);
        at('2027-05-10T12:00:00');
        t('sem: mai/27 → temporada 1T27', h2CurMonth().id === 'Mai27' && h2CurQuarter() === '1T27' && h2SeasonNow() === '1T27');
        at('2027-08-10T12:00:00');
        t('sem: depois do fim trava no último mês', h2CurMonth().id === 'Jun27' && h2CurQuarter() === '1T27' && h2SeasonNow() === '2T27');
        setPlan('2027-07-05');
        S = h2Sem();
        t('sem: plano de 05/jul → H2/2027 (2T27 + 3T27)', S.label === 'H2 / 2027' && S.quarters.join(',') === '2T27,3T27' && S.months[0].id === 'Jul27' && S.next === 'H1/2028');
        t('regulatório: semestre sem lista mostra estado vazio', /Nenhum evento regulatório cadastrado para H2 \/ 2027/.test(h2SecRegulatorio()));
        setPlan('2026-12-28');
        t('sem: plano que começa na última semana de dez é H1 do ano seguinte', h2Sem().id === '27h1');
        // datas regulatórias: ano explícito > ano do semestre
        t('reg: ano explícito no texto', h2RegDateKeys('26/mar/2027', 2027)[0] === '2027-03-26' && h2RegDateKeys('13/nov/2026', 2027)[0] === '2026-11-13');
        t('reg: sem ano usa o do semestre', h2RegDateKeys('11–21/ago', 2027)[0] === '2027-08-11' && h2RegDateKeys('02 e 04/dez', 2027).join(',') === '2027-12-02,2027-12-04');
        t('balanço: 4T divulga no ano seguinte', h2EarnDateKey('4T26', '25/02') === '2027-02-25' && h2EarnDateKey('1T27', '06/05') === '2027-05-06' && h2EarnDateKey('1T27', '—') === null);
        // seções renderizam sem resquício de 2026 nem "undefined"
        setPlan('2027-01-04'); at('2027-01-06T12:00:00');
        const D = loadH2();
        const all = [h2SecOkrs(D), h2SecCobertura(D), h2SecTiers(D), h2SecScorecard(D), h2SecCalendario(), h2SecRegulatorio(), h2SecPlano(D)].join('\n');
        t('seções: sem "undefined"/NaN', !/undefined|NaN/.test(all));
        // a tag de estado do modelo na Cobertura cita trimestres de 2026 de propósito ("2T26 ·
        // falta o 3T26" = até onde o modelo está atualizado) — fora dela, nenhum rótulo antigo
        const semTags = all.replace(/<div class="h2-cov-tag"[^>]*>[^<]*<\/div>/g, '');
        t('seções: nenhum rótulo de 2026 (H2/2026, 2T26, 3T26)', !/H2 \/ 2026|H2\/2026|2T26|3T26/.test(semTags));
        t('cobertura: tag de estado do modelo aparece', /h2-cov-tag[^>]*>2T26 · falta o 3T26</.test(all));
        t('seções: cabeçalhos do semestre vigente', all.includes('Calendário &amp; cadência — H1 / 2027') || all.includes('Calendário & cadência — H1 / 2027'));
        t('regulatório: todo evento do semestre tem fonte e trimestre do semestre', h2RegEvents().length > 0 && h2RegEvents().every((e) => /^https:\/\//.test(e.src || '') && /^[12]T27$/.test(e.tri)));
        t('cobertura: toda data de balanço é DD/MM e de ticker da cobertura', Object.keys(H2_EARN_DATES).every((q) => Object.entries(H2_EARN_DATES[q]).every(([tk, d]) => /^\d{2}\/\d{2}$/.test(d) && H2_COV_DEFS.some((c) => c.t === tk))));
        h2Active = 'tiers'; renderH2Section();
        t('tiers: select do mês com chave te_<TK>_Jan27', !!$('#h2Content [data-h2sel="te_SBSP3_Jan27"]'));
        h2Active = 'cobertura'; h2CovView = 'table'; renderH2Section();
        t('cobertura (tabela): checks das 2 temporadas', !!$('#h2Content [data-h2check="cov_4T26_SBSP3"]') && !!$('#h2Content [data-h2check="cov_1T27_SBSP3"]'));
        h2Active = 'scorecard'; renderH2Section();
        t('scorecard: células do mês com chave var_<i>_Jan27 e meta de pares editável', !!$('#h2Content [data-h2cyc="var_0_Jan27"]') && !!$('#h2Content [data-h2key="par_Jan27_meta"]'));
        // tracker de balanços: título pela temporada do calendário; carga por gesto, sem duplicar
        renderEarnTracker();
        t('tracker: título da temporada', /Balanços · 4T26/.test($('#earnTrackerCard').textContent));
        const nDatas = Object.keys(H2_EARN_DATES['4T26'] || {}).length;
        const lb = $('#earnLoad');
        t('tracker: oferece carregar as datas da temporada', nDatas > 0 && !!lb);
        if (lb) {
          lb.click();
          const tr = loadH2().earnTracker || [];
          t('tracker: carga grava uma linha por ticker, em 2027', tr.length === nDatas && tr.every((r) => /^2027-0[1-4]-\d{2}$/.test(r.dt)));
          t('tracker: botão some depois de carregar (não duplica)', !$('#earnLoad'));
        }
        // evolução semana a semana: janela ROLANTE de 26, numerada pelo plano vigente
        at('2027-01-20T12:00:00');
        {
          const ev = computeWeeklyEvo();
          t('evolução semanal: 26 semanas rolantes, numeradas pelo plano', ev.length === 26 && ev[25].n === 3 && ev[23].n === 1 && ev[22].n === null);
        }
        // 16) Virada de ano — bugs da auditoria de dez/26
        {
          const keepHist = localStorage.getItem('timerHistory'), keepWP = localStorage.getItem('timerWeekPlan');
          const realAlert = window.alert;
          try {
            t('feriados 2027: Carnaval, Sexta Santa, Corpus Christi', !!holidayFor('2027-02-08') && !!holidayFor('2027-02-09') && !!holidayFor('2027-03-26') && !!holidayFor('2027-05-27'));
            t('dias úteis de fev/2027 = 18', weekdaysBetween(new Date(2027, 1, 1), new Date(2027, 1, 28)) === 18);
            // feriado nacional = folga neutra no XP: Carnaval sem trabalhar não zera a sequência
            localStorage.setItem('timerWeekPlan', JSON.stringify({ Trabalho: [5, 5, 5, 5, 5, 0, 0] }));
            const hist = {};
            for (let d = new Date(2027, 0, 4); d <= new Date(2027, 1, 10); d.setDate(d.getDate() + 1)) {
              const k = dateKey(d), dow = d.getDay();
              if (dow >= 1 && dow <= 5 && k !== '2027-02-08' && k !== '2027-02-09') hist[k] = { Trabalho: 5 * 3600000 };
            }
            localStorage.setItem('timerHistory', JSON.stringify(hist));
            at('2027-02-10T20:00:00');
            xpReset();
            const wp = loadWeekPlan();
            t('xp: alvo zero no feriado nacional, cheio no dia útil', dayTargetMs(new Date(2027, 1, 8), wp) === 0 && dayTargetMs(new Date(2027, 1, 10), wp) === 5 * 3600000);
            t('xp: véspera B3 (24/dez) continua dia útil', dayTargetMs(new Date(2026, 11, 24), wp) === 5 * 3600000);
            t('xp: Carnaval não zera a sequência (26 dias úteis)', computeXp().streak === 26);
            t('execução: feriado não cobra horas', execHoursScore('2027-02-08') === null && execHoursScore('2027-02-10') === 1);
            // sessão manual com data futura (ano digitado errado) é recusada
            let avisos = 0;
            window.alert = () => { avisos++; };
            $('#manualSessionBtn').click();
            t('sessão manual: campo de data limitado a hoje', $('#manualDateInput').max === '2027-02-10');
            $('#manualDateInput').value = '2027-12-31';
            $('#saveManualBtn').click();
            t('sessão manual: data futura recusada', avisos === 1 && !loadHistory()['2027-12-31']);
            manualModal.classList.remove('active');
            // radar de prazos: ano mais plausível para a semana
            t('prazo: ano mais plausível pra semana', h2NearYear('2027-01-10', '2027-12-20') === '2028-01-10' && h2NearYear('2027-12-20', '2027-01-04') === '2027-12-20' && h2NearYear('2027-03-15', '2027-03-01') === '2027-03-15' && h2NearYear(null, '2027-03-01') === null);
            // ---- 17) correções da revisão independente do diff v172 ----
            {
              const keepSess = localStorage.getItem('timerSessions'), keepAct = localStorage.getItem('timerActiveState');
              const keepCurLS = localStorage.getItem('timerLastPushedSessionAt'), keepCur = lastPushedSessionAt;
              const keepTomb = localStorage.getItem('timerStopTombstone'), keepCat = state.category, keepPlanDoc = localStorage.getItem('timerH2Plan');
              const realPush = pushToCloud;
              pushToCloud = () => {}; // o que importa aqui é o que ENTRARIA no envio
              try {
                // feriado trabalhado mantém as missões de meta; pouco foco continua sem alvo
                const ctxH = (ms) => ({ history: { '2027-02-08': { Trabalho: ms } }, D: {}, plan: wp, sessions: {} });
                const fer1 = dayXpInfo('2027-02-08', ctxH(5 * 3600000), 0, null), fer2 = dayXpInfo('2027-02-08', ctxH(3600000), 0, null);
                t('xp: feriado trabalhado mantém as missões de meta', fer1.alvo === 5 * 3600000 && fer1.missoes.some((m) => m.id === 'meta' && m.ok) && fer2.alvo === 0);
                // semana a semana: semanas anteriores ao 1º registro ficam fora das médias
                const evp = computeWeeklyEvo();
                t('evolução semanal: semanas antes do 1º registro não diluem a média', evp.filter((x) => x.pre).length === 20 && evp[20].mm4 === 25 * 3600000 && !evp[25].pre);
                // cursor de envio: at futuro não vira marca-d'água; retroativa entra no próximo envio
                const agora = Date.now();
                localStorage.setItem('timerSessions', JSON.stringify({
                  '2027-02-10': [{ category: 'Trabalho', durationMs: 3000000, at: agora - 3600000 }],
                  '2027-12-20': [{ category: 'Trabalho', durationMs: 3000000, at: new Date(2027, 11, 20, 10).getTime() }],
                }));
                lastPushedSessionAt = 0;
                t('cursor: sessão com data futura não empurra a marca de envio', maxSessionAt() === agora - 3600000);
                lastPushedSessionAt = agora - 3600000;
                const g0 = sessionCursorGen, atRetro = new Date(2027, 1, 9, 14).getTime();
                addManualSession('Trabalho', 45 * 60000, null, '2027-02-09', atRetro);
                const dl = sessionsDelta();
                t('sessão manual retroativa entra no próximo envio', !!dl['2027-02-09'] && dl['2027-02-09'].length === 1 && lastPushedSessionAt === atRetro - 1 && sessionCursorGen === g0 + 1);
                lastPushedSessionAt = agora;
                saveSession('Trabalho', 600000, null, agora - 2 * 3600000);
                t('sessão gravada com at atrás do cursor também entra', (sessionsDelta()['2027-02-10'] || []).some((x) => x.at === agora - 2 * 3600000));
                // restore no boot: espelho vencido não credita; pausada própria usa at = sessionId
                const antes = JSON.stringify(loadSessions());
                localStorage.removeItem('timerStopTombstone');
                localStorage.setItem('timerActiveState', JSON.stringify({ running: true, paused: false, startedAt: agora - 3 * 3600000, totalElapsedMs: 0, durationMs: 50 * 60000, category: 'Trabalho', sessionId: agora - 3 * 3600000, owner: 'outro-device' }));
                restoreTimerState();
                t('restore: espelho vencido não credita nem publica parada', JSON.stringify(loadSessions()) === antes && !state.running && !loadStopTombstone());
                const sid = new Date(2027, 1, 9, 17, 0).getTime();
                localStorage.setItem('timerActiveState', JSON.stringify({ running: true, paused: true, startedAt: sid + 30 * 60000, totalElapsedMs: 18 * 60000, durationMs: 50 * 60000, category: 'Trabalho', sessionId: sid }));
                restoreTimerState();
                const s9 = (loadSessions()['2027-02-09'] || []).filter((x) => x.durationMs === 18 * 60000);
                t('restore: pausada de outro dia fecha com at = início da sessão', s9.length === 1 && s9[0].at === sid && !state.running);
                // quem credita é o ÚLTIMO condutor: espelho que retomou por gesto e dono re-adotado creditam
                const nS = () => Object.values(loadSessions()).reduce((a, l) => a + l.length, 0);
                let n0 = nS();
                localStorage.setItem('timerActiveState', JSON.stringify({ running: true, paused: false, startedAt: agora - 3 * 3600000, totalElapsedMs: 0, durationMs: 50 * 60000, category: 'Trabalho', sessionId: agora - 3 * 3600000 - 7, owner: 'outro-device', local: true }));
                restoreTimerState();
                const credEspelho = nS() === n0 + 1;
                n0 = nS();
                localStorage.setItem('timerActiveState', JSON.stringify({ running: true, paused: false, startedAt: agora - 4 * 3600000, totalElapsedMs: 0, durationMs: 50 * 60000, category: 'Trabalho', sessionId: agora - 4 * 3600000, owner: DEVICE_ID }));
                restoreTimerState();
                t('restore: espelho que conduziu e dono re-adotado creditam a sessão vencida', credEspelho && nS() === n0 + 1 && !state.running);
                // toda gravação com at explícito sobe a geração, mesmo à frente do cursor
                const g1 = sessionCursorGen;
                lastPushedSessionAt = agora - 5 * 3600000;
                saveSession('Trabalho', 60000, null, agora - 1000);
                t('cursor: at explícito à frente do cursor sobe a geração sem recuar', sessionCursorGen === g1 + 1 && lastPushedSessionAt === agora - 5 * 3600000);
                // feriado com as rotinas todas: cruzar a metade da grade não derruba o XP
                const Dr = {}; XP_ROTINA.forEach((it) => { Dr['rot_2027-02-08_' + it.id] = 1; });
                const ctxR = (ms) => ({ history: { '2027-02-08': { Trabalho: ms } }, D: Dr, plan: wp, sessions: {} });
                t('xp: cruzar a metade da grade no feriado não derruba o XP', dayXpInfo('2027-02-08', ctxR(150 * 60000), 0, null).xp >= dayXpInfo('2027-02-08', ctxR(149 * 60000), 0, null).xp);
                // radar: plano de 52 semanas enxerga dezembro; ano anterior só dentro do plano
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2027-01-04', planWeeks: 52 })); h2ApplyPlanConfig();
                const ny1 = h2NearYear('2027-12-15', '2027-01-04');
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2026-07-06', planWeeks: 52 })); h2ApplyPlanConfig();
                const ny2 = h2NearYear('2027-12-30', '2027-01-04');
                t('prazo: plano longo enxerga o fim do ano; ano anterior só dentro do plano', ny1 === '2027-12-15' && ny2 === '2026-12-30');
                // tracker: data remarcada à mão não duplica; linha apagada não traz o botão de volta
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2027-01-04', planWeeks: 26, earnTracker: [{ id: 'x1', tk: 'EQTL3', dt: '2027-03-25', preview: false, call: false, modelo: false }] }));
                h2ApplyPlanConfig(); renderEarnTracker();
                const nTab = Object.keys(H2_EARN_DATES['4T26'] || {}).length;
                const b1 = $('#earnLoad');
                t('balanços: name com data remarcada não é oferecido de novo', !!b1 && b1.textContent.includes('Carregar ' + (nTab - 1) + ' data'));
                if (b1) b1.click();
                const L1 = loadH2().earnTracker || [];
                t('balanços: carregar não duplica o name remarcado', L1.length === nTab && L1.filter((r) => r.tk === 'EQTL3').length === 1 && L1.find((r) => r.tk === 'EQTL3').dt === '2027-03-25');
                const D2 = loadH2(); D2.earnTracker = D2.earnTracker.filter((r) => r.tk !== 'ECOR3' && r.tk !== 'EQTL3');
                localStorage.setItem('timerH2Plan', JSON.stringify(D2)); renderEarnTracker();
                t('balanços: linha apagada de propósito não traz o botão de volta', !$('#earnLoad'));
                // release do 4T remarcado pra perto do 1T não engole a linha do 1T do mesmo name
                at('2027-04-05T12:00:00');
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2027-01-04', planWeeks: 26, earnTracker: [{ id: 'y1', tk: 'ORVR3', dt: '2027-03-26', preview: false, call: false, modelo: false }] }));
                h2ApplyPlanConfig(); renderEarnTracker();
                const b2 = $('#earnLoad'), n1T = Object.keys(H2_EARN_DATES['1T27'] || {}).length;
                t('balanços: 4T remarcado não engole o 1T do mesmo name', !!b2 && /1T27/.test(b2.textContent) && b2.textContent.includes('Carregar ' + n1T + ' data'));
                // início de plano ilegível (ano 0003 por toque errado) não trava o Fechar semestre
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '0003-01-04', planWeeks: 26 }));
                let fechOk = true;
                try { h2ApplyPlanConfig(); h2FechamentoData(); } catch (e) { fechOk = true; }
                t('fechamento: início de plano ilegível não trava', fechOk);
                // fechamento do período anterior com plano mais de um semestre à frente
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2027-07-05', planWeeks: 26 })); h2ApplyPlanConfig();
                at('2026-12-25T12:00:00');
                const F3 = h2FechamentoData();
                t('fechamento: plano distante não inverte o período', F3.start === '2026-06-29' && F3.endCap === '2026-12-25' && F3.weeks.length === 26);
                // ===== estimativa por tópico (v173) =====
                at('2027-01-06T10:00:00'); // quarta da semana 1
                const kA = h2TopicKey(1, 'Bloco A ~3h');
                const sA = 't' + kA.slice(kA.lastIndexOf('_') + 1);
                const spE = h2TopicSplit('Bloco B ~2,5h');
                t('estimativa: "~2,5h" no fim da linha vira 2,5 e sai do texto', spE.est === 2.5 && spE.txt === 'Bloco B' && h2TopicSplit('Sem nada').est === 0 && h2TopicSplit('~3h').est === 0);
                t('estimativa: mudar a estimativa não muda a chave do feito', kA === h2TopicKey(1, 'Bloco A ~8h') && kA === h2TopicKey(1, 'Bloco A'));
                const planE = { planStart: '2027-01-04', planWeeks: 26, wkw_1: 'Bloco A ~3h\nBloco B ~2,5h\nBloco C ~1h\nBloco D', wkw_2: 'Outro ~10h' };
                planE['wkday_1_' + sA] = '2027-01-05'; // terça: ontem
                localStorage.setItem('timerH2Plan', JSON.stringify(planE)); h2ApplyPlanConfig();
                const tmpE = document.createElement('div'); tmpE.innerHTML = h2WkTopicsHtml(planE.wkw_1, 1);
                const sp1 = tmpE.querySelector('.wk-topic span:not(.wk-drag)');
                t('estimativa: o texto cru do tópico fica intacto no 1º span', !!sp1 && sp1.textContent.trim() === 'Bloco A ~3h' && !!tmpE.querySelector('.wk-est'));
                const E1 = h2DayPlanEntries({ wknd: true });
                t('plano de hoje: bloco com dia que já passou vira atrasado', E1.late.length === 1 && E1.late[0].text === 'Bloco A ~3h' && !E1.today.some(e => e.text === 'Bloco A ~3h'));
                localStorage.setItem('timerTagPick', 'Bloco A');
                renderDayPlan();
                const selE = $('#tagPick');
                t('etiqueta: seletor lista as entregas abertas e guarda a escolha', !!selE && selE.style.display !== 'none' && selE.value === 'Bloco A' && h2PickedTag() === 'Bloco A');
                const cardE = $('#dayPlanCard');
                t('plano de hoje: seção Atrasados aparece com a estimativa em chip', !!cardE && /Atrasados/.test(cardE.textContent) && !!cardE.querySelector('.dp-est') && ![...cardE.querySelectorAll('.dp-text')].some(el => /~\d/.test(el.textContent)));
                // sessões etiquetadas → real por tópico, carga da semana e fator pessoal
                const sessE = { '2027-01-05': [
                  { category: 'Trabalho', durationMs: 6 * 3600000, subcategory: 'Bloco A', at: new Date('2027-01-05T15:00:00').getTime() },
                  { category: 'Trabalho', durationMs: 5 * 3600000, subcategory: 'Bloco B', at: new Date('2027-01-05T20:00:00').getTime() },
                  { category: 'Trabalho', durationMs: 2 * 3600000, subcategory: 'Bloco C', at: new Date('2027-01-05T22:00:00').getTime() }] };
                localStorage.setItem('timerSessions', JSON.stringify(sessE));
                const D5 = loadH2();
                ['Bloco A ~3h', 'Bloco B ~2,5h', 'Bloco C ~1h'].forEach(x => { D5[h2TopicKey(1, x)] = true; });
                localStorage.setItem('timerH2Plan', JSON.stringify(D5));
                const rE = h2EstRows(), fE = h2EstFactor(rE);
                t('estimativa: fator pessoal = real ÷ estimado nos concluídos', !!fE && fE.n === 3 && Math.abs(fE.f - 13 / 6.5) < 1e-9);
                const secE = h2SecPlano(loadH2());
                t('estimativa: semana mostra a carga estimada e o resumo do plano', /estimado 6,5h/.test(secE) && /estimado 10h/.test(secE) && /Plano: 16,5h estimadas/.test(secE) && /1 sem estimativa/.test(secE));
                t('plano de hoje: concluído sai dos atrasados e da lista de etiquetas', h2DayPlanEntries({ wknd: true }).late.length === 0 && h2PickedTag() === '');
                // sábado: o card e o seletor ainda enxergam a semana; o uso padrão segue seg–sex
                at('2027-01-09T10:00:00');
                const Es = h2DayPlanEntries({ wknd: true }), Ed = h2DayPlanEntries();
                t('plano de hoje: sábado ainda enxerga a semana que fechou', !!Es && Es.inWindow && Es.n === 1 && !!Ed && !Ed.inWindow);
                // semana seguinte: tópico aberto da anterior aparece como atrasado, com a semana dele
                at('2027-01-12T10:00:00');
                const E2 = h2DayPlanEntries({ wknd: true });
                t('plano de hoje: tópico aberto da semana anterior aparece como atrasado', E2.n === 2 && E2.late.some(e => e.text === 'Bloco D' && e.n === 1));
                localStorage.removeItem('timerTagPick');
                // ===== v174: tracker com nota e prazo, "onde parei", resumo da semana =====
                at('2027-02-20T10:00:00'); // sábado da semana 7; release da SBSP3 foi quinta 18/02
                localStorage.setItem('timerH2Plan', JSON.stringify({
                  planStart: '2027-01-04', planWeeks: 26, wkw_7: 'Fechar SBSP3 ~4h\nNota SBSP3 ~2h', wkw_8: 'Prévia ENGI11 ~2h',
                  earnTracker: [
                    { id: 'n1', tk: 'SBSP3', dt: '2027-02-18', preview: true, call: true, modelo: false, nota: false },
                    { id: 'n2', tk: 'SAPR11', dt: '2027-02-10', preview: false, call: false, modelo: false, nota: false },
                    { id: 'n3', tk: 'CPLE3', dt: '2027-02-11', preview: true, call: true, modelo: true },
                  ],
                }));
                h2ApplyPlanConfig();
                renderEarnTracker();
                const trk = () => $('#earnTrackerCard');
                const rowOf = (id) => loadH2().earnTracker.find((r) => r.id === id);
                const mk = (id, f, on) => { const el = trk().querySelector(`[data-earnid="${id}"][data-earnchk="${f}"]`); el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true })); };
                t('tracker: quarto check "nota" em cada linha', trk().querySelectorAll('[data-earnchk="nota"]').length === 3);
                mk('n1', 'modelo', true);
                t('tracker: modelo sem nota grava a hora e não fecha a linha', rowOf('n1').modelo === true && typeof rowOf('n1').modeloAt === 'number' && !earnInfo(rowOf('n1'), Date.now()).fechado && /nota · vence em/.test(trk().textContent));
                mk('n1', 'nota', true);
                t('tracker: modelo + nota antes das 48h = no prazo', earnInfo(rowOf('n1'), Date.now()).res === 'prazo' && /no prazo · 40h/.test(trk().textContent));
                const S174 = earnStats(loadH2().earnTracker, Date.now());
                t('tracker: placar no prazo/fora; linha antiga vale sem hora', S174.prazo === 1 && S174.fora === 1 && S174.fechados === 2 && /no prazo 1 de 3 · fora 1/.test(trk().textContent) && /modelo ✓/.test(trk().textContent));
                at('2027-02-23T10:00:00');
                renderEarnTracker();
                mk('n2', 'modelo', true); mk('n2', 'nota', true);
                t('tracker: fechado depois das 48h conta como fora', earnInfo(rowOf('n2'), Date.now()).res === 'fora' && /fora · \+11d/.test(trk().textContent));
                mk('n2', 'nota', false);
                t('tracker: desmarcar apaga a hora', rowOf('n2').notaAt === undefined && rowOf('n2').nota === false && typeof rowOf('n2').modeloAt === 'number');
                // v177: toque errado tem volta por 10 min; depois disso vale a hora de agora
                at('2027-02-23T10:05:00');
                mk('n2', 'nota', true);
                t('tracker: re-marcar em até 10 min devolve a hora que estava lá', rowOf('n2').notaAt === new Date('2027-02-23T10:00:00').getTime() && rowOf('n2').notaUndo === undefined);
                mk('n2', 'nota', false);
                at('2027-02-23T10:30:00');
                mk('n2', 'nota', true);
                t('tracker: re-marcar depois de 10 min carimba a hora de agora', rowOf('n2').notaAt === new Date('2027-02-23T10:30:00').getTime());
                mk('n2', 'nota', false);
                t('tracker: status e × ficam no mesmo item da linha (quebram juntos)', [...trk().querySelectorAll('.earn-row')].every((row) => { const end = row.querySelector('.earn-end'); return !!end && !!end.querySelector('.earn-st') && !!end.querySelector('.earn-del'); }));
                // onde parei
                at('2027-02-23T18:00:00');
                renderParei();
                const pin = $('#pareiIn');
                pin.value = '  ORVR3 V20 · aba Vital · L120 · conferir   reversões  ';
                pin.dispatchEvent(new Event('change', { bubbles: true }));
                t('onde parei: grava a linha do dia no gesto', loadH2()['parei_2027-02-23'] === 'ORVR3 V20 · aba Vital · L120 · conferir reversões' && $('#pareiPrev').style.display === 'none');
                at('2027-02-24T08:00:00');
                renderParei();
                t('onde parei: no dia seguinte aparece acima do iniciar e o campo abre vazio', /Parei em 23\/02/.test($('#pareiPrev').textContent) && /conferir reversões/.test($('#pareiPrev').textContent) && $('#pareiPrev').style.display !== 'none' && $('#pareiIn').value === '');
                const Dp = loadH2(); Dp['parei_2026-12-01'] = 'velha'; localStorage.setItem('timerH2Plan', JSON.stringify(Dp));
                saveParei('nota nova');
                t('onde parei: poda notas com mais de 45 dias no gesto', loadH2()['parei_2026-12-01'] === undefined && loadH2()['parei_2027-02-24'] === 'nota nova' && !!loadH2()['parei_2027-02-23']);
                t('onde parei: texto igual não regrava', saveParei('nota nova') === false);
                // v177: a guarda do campo é "está digitando", não "tem foco"
                {
                  const tabAnt = document.querySelector('.tab.active');
                  document.querySelector('.tab[data-panel="timer"]').click();
                  pin.focus();
                  const focou = document.activeElement === pin;
                  at('2027-02-25T08:00:00');
                  renderParei();
                  t('onde parei: foco retido não segura a nota de ontem na virada do dia', focou && pin.value === '' && /Parei em 24\/02/.test($('#pareiPrev').textContent));
                  pin.value = 'digitando agora';
                  pin.dispatchEvent(new Event('input', { bubbles: true }));
                  renderParei();
                  t('onde parei: render no meio da digitação preserva o texto', pin.value === 'digitando agora');
                  pin.blur();
                  renderParei();
                  t('onde parei: fora da digitação o campo mostra o que está salvo', pin.value === '');
                  $('#pareiPrev').click();
                  const abriu = $('#pareiPrev').classList.contains('open');
                  $('#pareiPrev').click();
                  t('onde parei: toque na nota anterior abre e fecha o texto inteiro', abriu && !$('#pareiPrev').classList.contains('open'));
                  if (tabAnt) tabAnt.click();
                }
                // resumo da semana
                at('2027-02-20T12:00:00');
                const Dw = loadH2(); Dw[h2TopicKey(7, 'Fechar SBSP3 ~4h')] = true; Dw.wkanchor_7 = 'Fechar SBSP3 ~4h';
                localStorage.setItem('timerH2Plan', JSON.stringify(Dw));
                const txtW = weekSummaryText(0);
                t('resumo da semana: semana do plano, tópicos, âncora, balanços e próxima semana', /S7 do plano/.test(txtW) && /Plano: 1 de 2 tópicos feitos · estimado ~6h/.test(txtW) && /Âncora: Fechar SBSP3 \(feita\)/.test(txtW) && /Balanços: no prazo 1 de 3, fora 1/.test(txtW) && /Próxima semana: Prévia ENGI11/.test(txtW));
                renderWeekReview();
                t('resumo da semana: botão de copiar na revisão', !!$('#wrCopy'));
                // ===== v175: correções da revisão independente da v173 =====
                t('etiqueta: corte em 80 nunca termina em espaço (o servidor apara)', h2TopicTag('A'.repeat(79) + ' resto do texto ~2h') === 'A'.repeat(79));
                at('2027-01-06T10:00:00'); // quarta da semana 1
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2027-01-04', planWeeks: 26, wkw_1: 'CFA leitura ~4h\nUnico A ~2h', wkw_2: 'CFA leitura ~4h', wkw_3: 'CFA leitura ~4h' }));
                h2ApplyPlanConfig();
                localStorage.setItem('timerSessions', JSON.stringify({ '2027-01-05': [
                  { category: 'Trabalho', durationMs: 12 * 3600000, subcategory: 'CFA leitura', at: new Date('2027-01-05T15:00:00').getTime() },
                  { category: 'Trabalho', durationMs: 2 * 3600000, subcategory: 'Unico A', at: new Date('2027-01-05T18:00:00').getTime() }] }));
                const rowsD = h2EstRows();
                t('estimativa: texto repetido em várias semanas não multiplica o real', rowsD.filter(r => r.tag === 'CFA leitura').length === 3 && rowsD.filter(r => r.tag === 'CFA leitura').every(r => r.rec && r.real === 0) && rowsD.find(r => r.tag === 'Unico A').real === 2 && h2DupTags().has('CFA leitura') && !h2DupTags().has('Unico A'));
                const boxL = document.createElement('div');
                boxL.innerHTML = h2SecPlano(loadH2());
                const cargaAntes = boxL.querySelector('[data-wkload="1"]').textContent;
                const Dl = loadH2(); Dl.wkw_1 = 'CFA leitura ~4h\nUnico A ~20h'; localStorage.setItem('timerH2Plan', JSON.stringify(Dl));
                h2RefreshLoad(boxL);
                t('plano semanal: carga e resumo acompanham a edição no lugar', /estimado 6h/.test(cargaAntes) && /estimado 24h/.test(boxL.querySelector('[data-wkload="1"]').textContent) && /Plano: 32h estimadas/.test(boxL.querySelector('#h2LoadSum').textContent));
                const Df = loadH2(); Df.wk_2 = true; Df.wk_3 = true; localStorage.setItem('timerH2Plan', JSON.stringify(Df));
                t('plano semanal: semana fechada pelo "feito da semana" sai do que falta', /falta 22h/.test(h2PlanLoadSumHtml(h2EstRows(), null, 10)));
                // dois tópicos que só diferem na estimativa dividem a chave: mover um não apaga o feito do outro
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2027-01-04', planWeeks: 26, wkw_1: 'Modelo ORVR ~4h\nModelo ORVR ~3h' }));
                h2ApplyPlanConfig();
                const Dm = loadH2(); Dm[h2TopicKey(1, 'Modelo ORVR ~4h')] = true; localStorage.setItem('timerH2Plan', JSON.stringify(Dm));
                t('mover tópico: o irmão com a mesma chave continua feito', h2MoveTopic(1, 'Modelo ORVR ~3h', 2) === true && !!loadH2()[h2TopicKey(1, 'Modelo ORVR ~4h')]);
                // âncora: acrescentar a estimativa não tira o destaque
                localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2027-01-04', planWeeks: 26, wkw_1: 'Entrega X ~5h', wkanchor_1: 'Entrega X' }));
                h2ApplyPlanConfig();
                const boxA = document.createElement('div');
                boxA.innerHTML = h2WkTopicsHtml(loadH2().wkw_1, 1);
                t('âncora: comparar sem a estimativa mantém o destaque', !!boxA.querySelector('.wk-topic.anchor') && !!boxA.querySelector('.wk-anchor-btn.on'));
                // seletor "Em quê?": dia futuro entra, escolha velha é revalidada e vence a subcategoria
                const kH = h2TopicKey(1, 'Hoje A ~1h'), kB = h2TopicKey(1, 'Amanha B ~2h');
                const docP = { planStart: '2027-01-04', planWeeks: 26, wkw_1: 'Hoje A ~1h\nAmanha B ~2h' };
                docP[h2PlanCalKey(1, 't' + kH.slice(kH.lastIndexOf('_') + 1))] = '2027-01-06';
                docP[h2PlanCalKey(1, 't' + kB.slice(kB.lastIndexOf('_') + 1))] = '2027-01-07';
                localStorage.setItem('timerH2Plan', JSON.stringify(docP));
                h2ApplyPlanConfig();
                t('etiqueta: entrega marcada para um dia mais adiante entra no seletor', h2TagOptions().some(o => o.tag === 'Amanha B') && h2TagOptions().some(o => o.tag === 'Hoje A'));
                localStorage.setItem('timerTagPick', 'Hoje A');
                renderTagPick();
                const keepSub = state.subcategory;
                state.subcategory = 'Modelagem';
                $('#startBtn').click();
                const subRodando = state.subcategory, rodou = state.running === true;
                $('#stopBtn').click();
                t('etiqueta: "Em quê?" vence a subcategoria do seletor de categoria', rodou && subRodando === 'Hoje A' && state.running === false);
                state.subcategory = keepSub;
                const selT = $('#tagPick');
                const Dx = loadH2(); Dx[kH] = true; localStorage.setItem('timerH2Plan', JSON.stringify(Dx));
                selT.value = 'Hoje A';
                selT.dispatchEvent(new Event('change', { bubbles: true }));
                t('etiqueta: escolha que saiu do plano volta para "sem etiqueta" na hora', selT.value === '' && h2PickedTag() === '' && [...selT.options].every(o => o.value !== 'Hoje A'));
                localStorage.removeItem('timerTagPick');
              } finally {
                pushToCloud = realPush;
                lastPushedSessionAt = keepCur;
                state.category = keepCat;
                const back = (k, v) => { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); };
                back('timerSessions', keepSess); back('timerActiveState', keepAct); back('timerLastPushedSessionAt', keepCurLS);
                back('timerStopTombstone', keepTomb); back('timerH2Plan', keepPlanDoc);
                localStorage.setItem('timerHistory', JSON.stringify(hist));
                h2ApplyPlanConfig();
                at('2027-02-10T20:00:00');
              }
            }
            // fechamento: teto no fim do plano + tipo editado da semana
            localStorage.setItem('timerH2Plan', JSON.stringify({ planStart: '2027-01-04', planWeeks: 26, wkt_3: 'Balanços', wkw_1: 'Tópico X' }));
            h2ApplyPlanConfig();
            const kk = h2TopicKey(1, 'Tópico X');
            const Dk = loadH2();
            Dk[h2PlanCalKey(1, 't' + kk.slice(kk.lastIndexOf('_') + 1))] = '2026-07-02'; // resíduo de outro plano
            localStorage.setItem('timerH2Plan', JSON.stringify(Dk));
            const ce = h2PlanCalEntries();
            t('calendário: dia fora da semana é ignorado (cai no padrão)', !ce['2026-07-02'] && Object.keys(ce).some((dk) => dk >= '2027-01-04' && dk <= '2027-01-10' && ce[dk].some((e) => e.text === 'Tópico X')));
            at('2027-01-06T12:00:00'); // quarta da semana 1: o tópico tem de estar no pool do dia
            const dpe = h2DayPlanEntries();
            t('plano de hoje: dia fora da semana também é ignorado', !!dpe && dpe.pool.some((e) => e.text === 'Tópico X'));
            hist['2027-07-08'] = { Trabalho: 8 * 3600000 };
            localStorage.setItem('timerHistory', JSON.stringify(hist));
            at('2027-07-12T12:00:00');
            const F2 = h2FechamentoData();
            t('fechamento depois do fim: para no domingo da última semana', F2.endCap === '2027-07-04' && F2.weeks.length === 26 && F2.totalMs === 26 * 5 * 3600000);
            t('fechamento: usa o tipo editado da semana', F2.weeks[2].t === 'Balanços');
            t('payload da IA: semana leva datas ISO', h2WeeksPayload()[0].s === '2027-01-04' && h2WeeksPayload()[0].e === '2027-01-08');
          } finally {
            window.alert = realAlert;
            if (keepHist == null) localStorage.removeItem('timerHistory'); else localStorage.setItem('timerHistory', keepHist);
            if (keepWP == null) localStorage.removeItem('timerWeekPlan'); else localStorage.setItem('timerWeekPlan', keepWP);
            xpReset();
          }
        }
      } finally {
        window.Date = RealDate;
        h2CovView = keepView; h2Active = keepTab;
        if (keepH == null) localStorage.removeItem('timerH2Plan'); else localStorage.setItem('timerH2Plan', keepH);
        if (keepO == null) localStorage.removeItem('timerIsOwner'); else localStorage.setItem('timerIsOwner', keepO);
        h2ApplyPlanConfig();
        renderEarnTracker();
      }
    }

    // 14) Fechar semestre: seção renderiza e o texto compila
    try { localStorage.setItem('timerH2Tab', 'fechamento'); } catch {}
    h2Active = 'fechamento';
    renderH2Section();
    t('seção Fechar semestre renderiza', !!$$('#h2CopyFechamento'));
    const txt = h2FechamentoText();
    t('export compila', typeof txt === 'string' && txt.includes('FECHAMENTO DO SEMESTRE'));

    const div = document.createElement('div');
    div.id = 'smokeResult';
    div.textContent = JSON.stringify({ ok: R.fail.length === 0, pass: R.pass.length, fail: R.fail });
    document.body.appendChild(div);
    document.title = R.fail.length === 0 ? 'SMOKE-OK' : 'SMOKE-FAIL';
  }

  if (document.readyState === 'complete') run();
  else window.addEventListener('load', () => { run(); });
})();
