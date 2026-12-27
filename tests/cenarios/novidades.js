// Folga marcada, backup em arquivo, "→ esta semana", cartão "Montar o semestre" e telas vazias.
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'novidades',
  run: async (h) => {
    const { t, $$, sleep } = h;
    const tab = (p) => document.querySelector(`.tab[data-panel="${p}"]`);
    const dono0 = localStorage.getItem('timerIsOwner'), fetch0 = window.fetch;
    const dono = (v) => { localStorage.setItem('timerIsOwner', v ? '1' : '0'); h2ApplyPlanConfig(); };
    const vis = (q) => { const e = $$(q); return !!e && getComputedStyle(e).display !== 'none'; };
    const limpa = () => { for (const k of ['timerH2Plan', 'timerHistory', 'timerSessions', 'timerEvents', 'timerWeekPlan', 'timerSleep', 'timerSetupOff', 'timerTasks']) localStorage.removeItem(k); statsDirty(); xpReset(); };
    const grade = () => localStorage.setItem('timerWeekPlan', JSON.stringify({ Trabalho: [8, 8, 8, 8, 8, 0, 0] }));
    limpa(); dono(true); grade();

    // --- folga ---
    h.at('2027-01-04T08:00:00');
    {
      const H = {}; // 11 dias úteis seguidos até 23/dez; depois nada
      for (let i = 0, d = new Date('2026-12-09T12:00:00'); i < 15; i++, d.setDate(d.getDate() + 1)) if (d.getDay() % 6) H[dateKey(d)] = { Trabalho: 8 * 3600000 };
      localStorage.setItem('timerHistory', JSON.stringify(H)); statsDirty(); xpReset();
      const streak = () => { xpReset(); return computeXp().streak; };
      const uteisDez = () => weekdaysBetween(new Date(2026, 11, 1), new Date(2026, 11, 31));
      const antes = streak(), u0 = uteisDez();
      let saves = 0; const save0 = window.saveH2; window.saveH2 = (D) => { saves++; return save0(D); };
      openDayModal('2026-12-24');
      $$('#folgaAte').value = '2026-12-31';
      $$('#folgaBtn').click();
      window.saveH2 = save0;
      const ks = Object.keys(loadH2()).filter(k => k.startsWith('folga_')).sort();
      t('folga de 24 a 31/dez: cinco dias úteis (feriado e fim de semana fora) numa gravação só', saves === 1 && ks.join() === ['24', '28', '29', '30', '31'].map(d => 'folga_2026-12-' + d).join());
      t('recesso marcado não zera a sequência', antes === 0 && streak() > 0);
      t('folga sai da conta de dias úteis do mês', u0 - uteisDez() === 5);
      t('botão de folga mostra o estado', $$('#folgaBtn').getAttribute('aria-pressed') === 'true');
      openDayModal('2026-12-25'); t('feriado nacional não oferece folga', !$$('#folgaBtn'));
      $$('#dayModalClose') && $$('#dayModalClose').click(); $$('#dayModal').classList.remove('active');
      setFolga('2027-01-15', '', true);
      t('sexta de folga: o dia padrão da semana recua para quinta e a meta cai', h2WeekDefaultDay(H2_WEEKPLAN[1]) === '2027-01-14' && dayTargetMs(new Date('2027-01-15T12:00:00'), loadWeekPlan()) === 0 && catTargetH(loadWeekPlan(), 'Trabalho', new Date('2027-01-15T12:00:00')) === 0);
      calMonthOffset = 0; tab('cal').click(); renderCalendar();
      t('calendário escreve "folga" no dia', /folga/.test(document.querySelector('.cal-cell[data-key="2027-01-15"]').textContent));
      setFolga('2027-01-15', '', false);
      t('desmarcar devolve a meta', dayTargetMs(new Date('2027-01-15T12:00:00'), loadWeekPlan()) === 8 * 3600000 && !('folga_2027-01-15' in loadH2()));
    }

    // --- backup ---
    {
      localStorage.setItem('timerSessions', JSON.stringify({ '2027-01-04': [{ at: '2027-01-04T07:00:00.000Z', category: 'Trabalho', durationMs: 60000, sub: '' }] }));
      const st0 = JSON.stringify(blobStamps), cu = URL.createObjectURL, ck = HTMLAnchorElement.prototype.click; let blob = null, nome = '';
      URL.createObjectURL = (b) => { blob = b; return 'blob:x'; }; HTMLAnchorElement.prototype.click = function () { nome = this.download; };
      await baixarBackup();
      URL.createObjectURL = cu; HTMLAnchorElement.prototype.click = ck;
      const txt = await blob.text(), B = JSON.parse(txt);
      t('backup leva sessões e plano, sem credencial nem sessão em andamento', /^timer-backup-2027-01-04\.json$/.test(nome) && Object.values(B.sessions).flat().length === 1 && JSON.stringify(B.settings.h2Plan) === JSON.stringify(loadH2()) && !/token|activeTimer/i.test(txt));
      t('backup não mexe nos carimbos de sincronização', JSON.stringify(blobStamps) === st0);
    }

    // --- "→ esta semana" ---
    {
      h.at('2027-01-11T08:10:00');
      const D = { wkw_1: 'Modelo antigo ~6h\nRevisão semanal', wkw_2: 'Coisa nova ~2h\nRevisão semanal', wkanchor_1: 'Modelo antigo ~6h' };
      localStorage.setItem('timerH2Plan', JSON.stringify(D)); xpReset(); tab('plano').click(); await sleep(10);
      const bt = (txt) => [...document.querySelectorAll('#dayPlanCard [data-dpact="week"]')].find(b => b.closest('.dp-task').textContent.includes(txt));
      const tem = !!bt('Modelo antigo'); if (tem) bt('Modelo antigo').click();
      const D1 = loadH2();
      t('"→ esta semana" move o atrasado com a âncora', tem && !/Modelo antigo/.test(D1.wkw_1) && /Modelo antigo ~6h/.test(D1.wkw_2) && !D1.wkanchor_1 && D1.wkanchor_2 === 'Modelo antigo ~6h' && !bt('Modelo antigo'));
      if (bt('Revisão semanal')) bt('Revisão semanal').click();
      t('tópico recorrente movido não duplica', loadH2().wkw_2.split('\n').filter(l => l === 'Revisão semanal').length === 1);
    }

    // --- cartão "Montar o semestre" ---
    limpa(); h.at('2026-12-28T09:00:00'); tab('plano').click(); await sleep(10);
    const passos = () => [...document.querySelectorAll('#setupCard [data-setup]:not([data-setup="off"])')].map(b => b.dataset.setup).join();
    t('antes do início, plano em branco: o que falta para montar o semestre', vis('#setupCard') && /grade,semana,okrs/.test(passos()) && /começa em 04\/jan/.test($$('#setupCard').textContent));
    {
      const ls0 = JSON.stringify(localStorage); renderPlano(); renderPlano();
      t('mostrar o cartão não grava nada', JSON.stringify(localStorage) === ls0);
      document.querySelector('#setupCard [data-setup="off"]').click();
      t('dispensar esconde o cartão', !vis('#setupCard')); localStorage.removeItem('timerSetupOff');
      grade(); localStorage.setItem('timerH2Plan', JSON.stringify({ wkw_1: 'Primeira entrega ~4h' })); renderPlano();
      t('passo feito some da lista e a semana 1 aparece', !/grade|semana/.test(passos()) && !!document.querySelector('#setupCard [data-d2week]'));
      h.at('2027-01-20T09:00:00'); renderPlano();
      t('na semana 3 o cartão já foi embora', !vis('#setupCard'));
    }

    // --- semana sem plano ---
    limpa(); h.at('2027-01-04T08:10:00'); renderPlano(); await sleep(10);
    t('semana em branco oferece escrever, no Plano e no Timer', !!document.querySelector('#dayPlanCard [data-d2write="1"]') && (tab('timer').click(), renderToday(), !!document.querySelector('#d2Blocks [data-d2write="1"]')));
    localStorage.setItem('timerH2Plan', JSON.stringify({ wkw_1: 'Feita ~1h' })); { const D = loadH2(); D[h2TopicKey(1, 'Feita ~1h')] = true; localStorage.setItem('timerH2Plan', JSON.stringify(D)); }
    renderToday(); t('semana toda feita não é semana em branco', !document.querySelector('#d2Blocks [data-d2write]'));
    h.at('2027-01-09T10:00:00'); renderToday(); t('no sábado aponta a semana seguinte', d2BlankWeek() && d2BlankWeek().n === 2);
    tab('plano').click(); await sleep(10); document.querySelector('.tab[data-panel="timer"]').click();
    if (document.querySelector('#d2Blocks [data-d2write="2"]')) { document.querySelector('#d2Blocks [data-d2write="2"]').click(); await sleep(10); }
    t('o botão do Timer leva o dono ao plano semanal', $$('#semestre-panel').classList.contains('active') && h2Active === 'plano');

    // --- grade e plano semanal refletem na hora ---
    limpa(); h.at('2027-01-04T08:10:00'); tab('plano').click(); await sleep(10);
    {
      const inp = document.querySelector('.plan-grid-input'); inp.value = '8'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      t('digitar a meta atualiza o Plano de hoje na hora', /8h/.test(document.querySelector('#dayPlanCard [data-d2tile="meta"]').textContent));
    }

    // --- plano em branco não chama a IA ---
    {
      let ia = 0; window.fetch = async (u, o) => { if (/suggest-week/.test(String(u))) ia++; return { ok: false, status: 500, json: async () => ({}) }; };
      renderTasks(); $$('#taskInput').value = 'Ligar para o RI'; $$('#taskAddBtn').click(); await sleep(20);
      const it = h2WkItemsArr(loadH2()).filter(x => /Ligar para o RI/.test(x.text));
      t('tarefa sem nº com o plano em branco entra na semana atual sem chamar a IA', ia === 0 && it.length === 1 && h2ItemAppliesTo(it[0], 1, h2WkFirstWeeks()));
      window.fetch = fetch0;
    }

    // --- OKRs e Scorecard vazios ---
    limpa();
    { const el = document.createElement('div'); el.innerHTML = h2SecOkrs(loadH2());
      t('OKRs em branco: convite no lugar de "0 de 0"', !/0 de 0/.test(el.textContent) && el.querySelectorAll('#h2AddObj').length === 1 && /Criar o primeiro objetivo/.test(el.textContent));
      el.innerHTML = h2SecScorecard(loadH2());
      t('temporada que ainda não começou não aparece como falha', /começa em \d\d\/fev/.test(el.textContent) && !/--danger\)">0%/.test(el.innerHTML)); }

    // --- histórico e conta de convidado ---
    localStorage.setItem('timerHistory', JSON.stringify({ '2026-12-30': { Trabalho: 7200000 }, '2027-01-04': { Trabalho: 3600000 } })); statsDirty(); tab('history').click(); await sleep(10);
    t('histórico mostra o total de cada ano', /2027 1h.* em 1 dia · 2026 2h.* em 1 dia/.test($$('#heatmapCard').textContent));
    limpa(); dono(false); tab('plano').click(); renderEarnTracker(); tab('agenda').click(); await sleep(10);
    t('convidado sem dados não vê módulo do dono vazio', !vis('#earnTrackerCard') && !/Sono/.test($$('#agendaSummary').textContent));

    h2Active = 'okrs'; calMonthOffset = 0; window.fetch = fetch0; h.clockOff();
    if (dono0 == null) localStorage.removeItem('timerIsOwner'); else localStorage.setItem('timerIsOwner', dono0);
    h2ApplyPlanConfig(); statsDirty(); xpReset(); renderWeekPlan(); tab('timer').click(); // renderWeekPlan: tira a tabela do convidado
  },
});
// Painel de conta: cópia na nuvem e Whoop desconectado.
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'conta',
  run: async (h) => {
    const { t, $$, sleep } = h;
    const fetch0 = window.fetch, api0 = window.API_BASE, code0 = syncCode, bk0 = _nuvemBackup, authed = document.body.classList.contains('authed');
    window.API_BASE = 'https://api.teste'; syncCode = 'teste'; document.body.classList.add('authed');
    localStorage.setItem('timerIsOwner', '1'); h2ApplyPlanConfig();
    localStorage.setItem('timerSleep', JSON.stringify({ '2027-01-03': { durationMin: 420, source: 'whoop' } }));
    h.at('2027-01-04T10:00:00');
    let resp = null; const urls = [];
    window.fetch = async (u) => { urls.push(String(u)); if (!resp) throw new TypeError('sem rede'); return new Response(JSON.stringify(resp[1]), { status: resp[0] }); };
    const puxa = async (r) => { resp = r; localStorage.removeItem('timerWhoopAutoAt'); await whoopAutoSync(); return Number(localStorage.getItem('timerWhoopAutoAt')); };
    const linha = () => getComputedStyle($$('#whoopLine')).display !== 'none';
    $$('#syncModal').classList.add('active'); $$('#syncConnected').style.display = 'block';
    const em30min = (v) => Math.round((v + 6 * 3600000 - Date.now()) / 60000) === 30;
    t('Whoop fora do ar: tenta de novo em 30 min e não fala em desconexão', em30min(await puxa([503, { error: 'whoop_unavailable' }])) && !linha());
    t('sem rede: idem', em30min(await puxa(null)) && !linha());
    await puxa([401, { error: 'whoop_reauth' }]);
    t('Whoop recusou a renovação: aparece o Reconectar', linha());
    await puxa([200, { ok: true, sleep: { '2027-01-03': { durationMin: 430, source: 'whoop' } } }]);
    t('voltou a sincronizar: a linha some', !linha() && loadSleep()['2027-01-03'].durationMin === 430);
    localStorage.setItem('timerSleep', '{}');
    await puxa([401, { error: 'not_connected' }]);
    t('quem nunca teve Whoop não vê a linha', !linha());
    _nuvemBackup = { at: new Date(2027, 0, 4, 6, 0).getTime() }; const hoje = backupLinha();
    _nuvemBackup = { at: new Date(2027, 0, 1, 6, 0).getTime() }; const velho = backupLinha();
    localStorage.setItem('timerWhoopReauth', '1');
    const nosDois = ['#syncBtn', '#accountChip'].every((q) => {
      $$('#syncModal').classList.remove('active'); $$('#backupInfo').textContent = ''; $$('#whoopLine').style.display = 'none';
      $$(q).click();
      return /parada desde/.test($$('#backupInfo').textContent) && linha();
    });
    t('os dois botões que abrem o painel mostram as duas linhas', nosDois);
    localStorage.setItem('timerWhoopReauth', '0');
    _nuvemBackup = null;
    t('painel mostra a última cópia na nuvem e avisa se ela parou', /hoje, 06:00/.test(hoje) && /parada desde 01\/01/.test(velho) && backupLinha() === '');
    $$('#syncModal').classList.remove('active');
    window.fetch = fetch0; window.API_BASE = api0; syncCode = code0; _nuvemBackup = bk0; document.body.classList.toggle('authed', authed); whoopLinha(); h.clockOff(); await sleep(0);
  },
});
