// Fim de sessão com dois aparelhos: quem parou, pausou ou dormiu não pode creditar tempo que não houve
// nem perder o que houve. Cada cenário devolve { lab, ok, v (o que se viu), devs }.
const { launch, appVelho, APP } = require('./duo');
const MIN = 60000, H = 3600000;
const linhas = (lab) => lab.server.sessionRows().map(r => `${r.date.slice(5)} ${lab.hora(r.started_at)} ${(r.duration_ms / MIN).toFixed(1)}`);
const tot = (lab, d) => +(lab.server.totalMs(d) / MIN).toFixed(1);
const loc = (s) => s.sessions.map(x => `${x.d.slice(5)} ${x.hora} ${x.min.toFixed(1)}`);
const locTot = (s) => +s.sessions.reduce((a, x) => a + x.min, 0).toFixed(1);
const perto = (a, b, tol = 0.3) => Math.abs(a - b) <= tol;
const pausaStart = async (d) => { await d.click('#startBtn'); await d.sync(); };
// anda em passos de 1 min (timers 1x por passo), como aba escondida / aparelho parado na mesa
const passos = async (lab, n, devs) => { for (let i = 0; i < n; i++) await lab.advance(MIN, { jump: devs }); };

const C = {
  async a_parou_espelho_escondido() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const CEL = await lab.device('CEL', { device: 'iPhone 15' }), PC = await lab.device('PC');
    await pausaStart(CEL); await PC.pull(); await PC.setVisible(false);
    await passos(lab, 20, [CEL, PC]); await CEL.click('#stopBtn'); await CEL.sync();
    await passos(lab, 41, [CEL, PC]); await PC.sync(); await PC.setVisible(true); await PC.sync(); await CEL.pull();
    const p = await PC.st(), c = await CEL.st();
    return { lab, ok: perto(tot(lab), 20) && !p.overlay && !p.running && perto(locTot(c), 20) && perto(locTot(p), 20), v: { srv: linhas(lab), overlayPC: p.overlay }, devs: [CEL, PC] };
  },
  async b_pausou_espelho_escondido() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const CEL = await lab.device('CEL', { device: 'iPhone 15' }), PC = await lab.device('PC');
    await pausaStart(CEL); await PC.pull(); await PC.setVisible(false);
    await passos(lab, 20, [CEL, PC]); await CEL.click('#pauseBtn'); await CEL.sync();
    await passos(lab, 41, [CEL, PC]); await PC.sync(); await CEL.sync(); await CEL.pull(); await CEL.pull();
    const p = await PC.st(), c = await CEL.st();
    // retomo no celular e concluo: 60 min no total
    await CEL.click('#pauseBtn'); await CEL.sync(); await PC.pull(); await passos(lab, 41, [CEL, PC]); await CEL.sync(); await PC.sync();
    return { lab, ok: c.running && c.paused && perto(c.remMin, 40) && p.running && p.paused && perto(tot(lab), 60) && lab.server.sessionRows().length === 1, v: { cel: [c.running, c.paused, c.remMin], pc: [p.running, p.paused, p.remMin], fim: linhas(lab) }, devs: [CEL, PC] };
  },
  async c_dono_dormiu() {
    const lab = await launch({ start: '2027-01-04T18:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(PC); await CEL.pull(); await lab.advance(10 * MIN, { jump: [CEL] }); await CEL.click('#stopBtn'); await CEL.sync();
    await lab.advance(14 * H, { jump: [CEL] }); await PC.wake(); await PC.eval(() => { document.dispatchEvent(new Event('visibilitychange')); }); await PC.sync(1500);
    const p = await PC.st(); const seg = await PC.eval(() => Object.values(loadSegments()).flat().map(s => +((s.end - s.start) / 60000).toFixed(1)));
    return { lab, ok: perto(tot(lab), 10) && !p.overlay && perto(locTot(p), 10) && seg.length === 1 && perto(seg[0], 10), v: { srv: linhas(lab), overlay: p.overlay, segPC: seg }, devs: [PC, CEL] };
  },
  async d_boot() {
    const lab = await launch({ start: '2027-01-05T10:00' });
    const CEL = await lab.device('CEL', { device: 'iPhone 15' }), PC = await lab.device('PC');
    await pausaStart(CEL); await CEL.close(); await PC.pull(); await lab.advance(5 * MIN, { jump: [PC] }); await PC.click('#stopBtn'); await PC.sync();
    await lab.advance(110 * MIN, { jump: [PC] }); await CEL.open(); await CEL.sync(1000);
    const c = await CEL.st();
    return { lab, ok: perto(tot(lab), 5) && perto(locTot(c), 5) && !c.running, v: { srv: linhas(lab), cel: loc(c) }, devs: [CEL, PC] };
  },
  async e_dono_escondido_parou_no_cel() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(PC); await CEL.pull(); await PC.setVisible(false); await passos(lab, 20, [CEL, PC]);
    await CEL.click('#stopBtn'); await CEL.sync(); await passos(lab, 41, [CEL, PC]); await PC.sync();
    const p = await PC.st();
    return { lab, ok: perto(tot(lab), 20) && !p.overlay, v: { srv: linhas(lab), overlay: p.overlay }, devs: [PC, CEL] };
  },
  // paro no celular e JÁ começo outra: o servidor só guarda um activeTimer
  async f_parou_e_comecou_outra_ambos_acordados() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(PC); await CEL.pull(); await passos(lab, 20, [CEL, PC]); await PC.pull(); await CEL.pull();
    await CEL.click('#stopBtn'); await CEL.sync(); await lab.advance(5000, { jump: [CEL] }); await pausaStart(CEL);
    await lab.advance(20000, { jump: [CEL, PC] }); await PC.pull(); const p = await PC.st(); await PC.push();
    await passos(lab, 5, [CEL, PC]); await CEL.click('#stopBtn'); await CEL.sync(); await PC.pull(); await PC.push();
    return { lab, ok: perto(tot(lab), 25.4, 0.4) && p.running && !!p.owner, v: { srv: linhas(lab), total: tot(lab), pcEspelha: p.running && !!p.owner }, devs: [PC, CEL] };
  },
  async g_parou_outra_completa_pc_dormindo() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(PC); await CEL.pull(); await lab.advance(20 * MIN, { jump: [CEL] }); await CEL.click('#stopBtn'); await CEL.sync();
    await lab.advance(2 * MIN, { jump: [CEL] }); await pausaStart(CEL); await lab.advance(25 * MIN, { jump: [CEL] }); await CEL.click('#stopBtn'); await CEL.sync();
    await lab.advance(3 * H, { jump: [CEL] }); await PC.wake(); await PC.sync(1500); const p = await PC.st();
    return { lab, ok: perto(tot(lab), 45) && !p.overlay, v: { srv: linhas(lab), overlay: p.overlay }, devs: [PC, CEL] };
  },
  async h_outra_rodando_quando_pc_acorda() {
    const lab = await launch({ start: '2027-01-04T18:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(PC); await CEL.pull(); await lab.advance(20 * MIN, { jump: [CEL] }); await CEL.click('#stopBtn'); await CEL.sync();
    await lab.advance(14 * H, { jump: [CEL] }); await pausaStart(CEL); await lab.advance(10 * MIN, { jump: [CEL] });
    await PC.wake(); await PC.sync(1500); await PC.push(); const p = await PC.st(); await CEL.pull(); const c = await CEL.st();
    return { lab, ok: perto(tot(lab), 20) && p.running && !!p.owner && c.running, v: { srv: linhas(lab), pc: [p.running, !!p.owner, p.remMin], cel: c.running }, devs: [PC, CEL] };
  },
  // o celular começou OUTRA sem saber da minha (nunca puxou): o tempo real da minha não pode sumir nem virar 14 h
  async h2_outra_sem_saber_da_minha() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(PC); lab.server.offline.add('CEL'); await lab.advance(30 * MIN, { jump: [CEL] }); await CEL.click('#startBtn');
    lab.server.offline.delete('CEL'); await CEL.sync(); await lab.advance(20 * MIN, { jump: [CEL] }); await PC.wake(); await PC.pull(); await PC.sync(1500); await PC.push();
    const p = await PC.st();
    return { lab, ok: perto(tot(lab), 30, 0.5) && p.running && !!p.owner, v: { srv: linhas(lab), pc: [p.running, !!p.owner] }, devs: [PC, CEL] };
  },
  async i_normal_primeiro_plano() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'); await pausaStart(PC);
    await PC.eval(() => { window.__fim = null; const o = finishSession; finishSession = function (c, x) { if (c && !window.__fim) window.__fim = { atraso: Date.now() - (state.startedAt + state.durationMs), adiou: false }; return o.apply(this, arguments); }; if (typeof adiarFim === 'function') { const a = adiarFim; adiarFim = function (t) { window.__adiou = t; return a.apply(this, arguments); }; } });
    await lab.advance(59 * MIN, { jump: [PC] }); const pulls0 = lab.server.log.filter(e => e.kind === 'snapshot').length;
    await PC.run(54200); await PC.settle(120); await PC.run(8000); await PC.settle(150);
    const s = await PC.st(), f = await PC.eval(() => ({ fim: window.__fim, adiou: window.__adiou || null }));
    return { lab, ok: perto(tot(lab), 60) && s.overlay && !s.running && f.fim && f.fim.atraso < 300 && !f.adiou, v: { srv: linhas(lab), ...f, overlay: s.overlay, pulls: lab.server.log.filter(e => e.kind === 'snapshot').length - pulls0 }, devs: [PC] };
  },
  async j_offline_primeiro_plano() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'); await pausaStart(PC); await lab.advance(50 * MIN, { jump: [PC] }); lab.server.offline.add('PC');
    await lab.advance(9 * MIN, { jump: [PC] }); await PC.run(54200); await PC.settle(120); await PC.run(7000); await PC.settle(200);
    const s = await PC.st(); lab.server.offline.delete('PC'); await PC.push(); const srv = linhas(lab);
    return { lab, ok: perto(locTot(s), 60) && s.overlay && !s.running && perto(tot(lab), 60) && lab.server.activeTimer().stopped === true, v: { local: loc(s), overlay: s.overlay, srv }, devs: [PC] };
  },
  async k_offline_acorda_tarde() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'); await pausaStart(PC); lab.server.offline.add('PC'); await lab.advance(3 * H, {}); await PC.wake();
    const s0 = await PC.st(); for (let i = 0; i < 12; i++) { await PC.run(2600); await PC.settle(40); }
    const s = await PC.st(); lab.server.offline.delete('PC'); await PC.push();
    return { lab, ok: perto(locTot(s), 60) && s.overlay && perto(tot(lab), 60), v: { aoAcordar: loc(s0), depois: loc(s), overlay: s.overlay, srv: linhas(lab) }, devs: [PC] };
  },
  async l_rede_volta_8s_depois_de_acordar() {
    const lab = await launch({ start: '2027-01-04T18:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(PC); await CEL.pull(); await lab.advance(10 * MIN, { jump: [CEL] }); await CEL.click('#stopBtn'); await CEL.sync(); await lab.advance(14 * H, { jump: [CEL] });
    lab.server.offline.add('PC'); await PC.wake(); for (let i = 0; i < 3; i++) { await PC.run(2600); await PC.settle(40); } lab.server.offline.delete('PC');
    for (let i = 0; i < 4; i++) { await PC.run(2600); await PC.settle(60); } await PC.sync(); await PC.push(); const p = await PC.st();
    return { lab, ok: perto(tot(lab), 10) && !p.overlay, v: { srv: linhas(lab), overlay: p.overlay }, devs: [PC, CEL] };
  },
  // timer-sync-3
  async m_pausada_ontem_foco_hoje() {
    const lab = await launch({ start: '2027-01-04T17:40' });
    const PC = await lab.device('PC'); await pausaStart(PC); await lab.advance(20 * MIN, { jump: [PC] }); await PC.click('#pauseBtn'); await PC.sync();
    await lab.advance(14 * H, {}); const CEL = await lab.device('CEL', { device: 'iPhone 15' }); const c0 = await CEL.st();
    await CEL.eval(() => { if (state.running) document.getElementById('pauseBtn').click(); else document.getElementById('startBtn').click(); }); await CEL.sync(); await lab.advance(30 * MIN, { jump: [CEL] });
    await PC.wake(); await PC.sync(1500); await CEL.pull(); const c = await CEL.st(); if (c.running) { await CEL.click('#stopBtn'); await CEL.sync(); }
    return { lab, ok: perto(tot(lab, '2027-01-04'), 20) && perto(tot(lab, '2027-01-05'), 30), v: { celularAbriu: c0.running ? 'adotou a pausada' : 'livre', srv: linhas(lab) }, devs: [PC, CEL] };
  },
  async n_2350_retoma_0010() {
    const lab = await launch({ start: '2027-01-04T23:30' });
    const PC = await lab.device('PC'); await pausaStart(PC); await lab.advance(20 * MIN, { jump: [PC] }); await PC.click('#pauseBtn'); await PC.sync();
    await lab.advance(20 * MIN, {}); const CEL = await lab.device('CEL', { device: 'iPhone 15' }); const c0 = await CEL.st();
    await CEL.eval(() => { if (state.running) document.getElementById('pauseBtn').click(); else document.getElementById('startBtn').click(); }); await CEL.sync(); await lab.advance(30 * MIN, { jump: [CEL] });
    await CEL.click('#stopBtn'); await CEL.sync(); await lab.advance(8 * H, { jump: [CEL] }); await PC.wake(); await PC.sync(1500); await CEL.pull();
    return { lab, ok: perto(tot(lab), 50) && perto(tot(lab, '2027-01-04'), 20), v: { celularAbriu: c0.running ? 'adotou a pausada' : 'livre', srv: linhas(lab), real: '20 ontem + 30 hoje' }, devs: [PC, CEL] };
  },
  async n2_2350_pc_ligado() { // PC ligado: na virada ele mesmo fecha a pausada
    const lab = await launch({ start: '2027-01-04T23:30' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' }); await pausaStart(PC); await CEL.pull(); await lab.advance(20 * MIN, { jump: [PC, CEL] }); await PC.click('#pauseBtn'); await PC.sync(); await CEL.pull();
    await passos(lab, 15, [PC, CEL]); await PC.sync(1500); await CEL.sync(1500); const p = await PC.st(), c = await CEL.st();
    return { lab, ok: perto(tot(lab), 20) && lab.server.sessionRows().length === 1 && !p.running && !c.running && perto(locTot(c), 20) && perto(locTot(p), 20), v: { srv: linhas(lab), pc: loc(p), cel: loc(c) }, devs: [PC, CEL] };
  },
  // "residual antigo" do CLAUDE.md: pausada própria encerrada com Parar no outro aparelho
  async o_residual_pausada_parada_no_outro() {
    const lab = await launch({ start: '2027-01-04T17:40' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' }); await pausaStart(PC); await lab.advance(20 * MIN, { jump: [PC, CEL] }); await PC.click('#pauseBtn'); await PC.sync(); await PC.close();
    await CEL.pull(); await lab.advance(5 * MIN, { jump: [CEL] }); await CEL.click('#stopBtn'); await CEL.sync(); await lab.advance(30 * MIN, { jump: [CEL] }); await pausaStart(CEL); await lab.advance(10 * MIN, { jump: [CEL] }); await CEL.click('#stopBtn'); await CEL.sync();
    await lab.advance(14 * H, { jump: [CEL] }); await PC.open(); await PC.sync(1500);
    return { lab, ok: perto(tot(lab), 30), v: { srv: linhas(lab) }, devs: [PC, CEL] };
  },
  async p_fossil_72h() { // sexta à noite → segunda: o worker omite o activeTimer de mais de 24 h
    const lab = await launch({ start: '2027-01-08T18:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' }); await pausaStart(PC); await CEL.pull(); await lab.advance(10 * MIN, { jump: [CEL] }); await CEL.click('#stopBtn'); await CEL.sync();
    await lab.advance(62 * H, { jump: [CEL] }); await PC.wake(); await PC.sync(1500); const at = await PC.eval(() => typeof _srvTimer === 'undefined' ? null : _srvTimer && !!_srvTimer.stopped);
    return { lab, ok: perto(tot(lab), 10), v: { srv: linhas(lab), srvTimerVisto: at }, devs: [PC, CEL] };
  },
  async q_dois_concluem_juntos() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const CEL = await lab.device('CEL', { device: 'iPhone 15' }), PC = await lab.device('PC'); await pausaStart(CEL); await PC.pull(); await lab.advance(59 * MIN, { jump: [CEL, PC] });
    for (const d of [CEL, PC]) { await d.run(54200); await d.settle(120); await d.run(8000); await d.settle(200); }
    lab.adv += 62200; await CEL.pull(); await PC.pull(); const c = await CEL.st(), p = await PC.st();
    return { lab, ok: perto(tot(lab), 60) && lab.server.sessionRows().length === 1 && c.overlay && !c.running && !p.running && locTot(c) === 60 && locTot(p) === 60, v: { srv: linhas(lab), overlayCel: c.overlay, overlayPC: p.overlay }, devs: [CEL, PC] };
  },
  async r_espelho_escondido_ninguem_parou() { // celular (dono) fechado; só o PC está vivo: conta e toca
    const lab = await launch({ start: '2027-01-04T10:00' });
    const CEL = await lab.device('CEL', { device: 'iPhone 15' }), PC = await lab.device('PC'); await pausaStart(CEL); await PC.pull(); await CEL.close(); await PC.setVisible(false);
    await passos(lab, 61, [PC]); await PC.sync(1000); const p = await PC.st(); const srv1 = linhas(lab); await lab.advance(H, { jump: [PC] }); await CEL.open(); await CEL.sync(1500); const c = await CEL.st();
    return { lab, ok: perto(tot(lab), 60) && p.overlay && locTot(c) === 60 && lab.server.sessionRows().length === 1, v: { aoConcluir: srv1, fim: linhas(lab), overlayPC: p.overlay, cel: loc(c) }, devs: [PC, CEL] };
  },
  async s_boot_quickstart() { // atalho "Iniciar 60 min" com sessão de ontem vencida
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC', { query: '' }); await pausaStart(PC); await PC.close(); await lab.advance(3 * H, {}); PC.opts.query = 'quickstart=60'; await PC.open(); await PC.sync(1500); const p = await PC.st();
    return { lab, ok: perto(tot(lab), 60) && p.running && !p.paused, v: { srv: linhas(lab), rodando: p.running }, devs: [PC] };
  },
  async t_comeca_outra_durante_a_espera() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'); await pausaStart(PC); lab.server.offline.add('PC'); await lab.advance(3 * H, {}); await PC.wake(); await PC.run(1000);
    await PC.eval(() => { const b = document.getElementById('dismissAlert'); b.click(); document.querySelector('.preset-pill[data-preset="25"]').click(); document.getElementById('startBtn').click(); });
    for (let i = 0; i < 12; i++) { await PC.run(2600); await PC.settle(40); } const s = await PC.st(); lab.server.offline.delete('PC'); await PC.push(); const at = lab.server.activeTimer();
    return { lab, ok: perto(tot(lab), 60) && s.running && s.durMin === 25 && !at.stopped && at.sessionId === s.sid, v: { srv: linhas(lab), rodando: s.running, dur: s.durMin }, devs: [PC] };
  },
  async u_reload_no_meio_da_espera() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'); await pausaStart(PC); lab.server.offline.add('PC'); await lab.advance(3 * H, {}); await PC.wake(); await PC.close(); lab.server.offline.delete('PC'); await PC.open(); await PC.sync(1500); const s = await PC.st();
    return { lab, ok: perto(tot(lab), 60) && lab.server.sessionRows().length === 1 && !s.running, v: { srv: linhas(lab) }, devs: [PC] };
  },
  // dono dormiu, celular PAUSOU (mesmo dia): PC acorda, assume pausada, retomo no PC e concluo
  async v_dono_reassume_e_retoma() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' }); await pausaStart(PC); await CEL.pull(); await lab.advance(20 * MIN, { jump: [CEL] }); await CEL.click('#pauseBtn'); await CEL.sync();
    await lab.advance(3 * H, { jump: [CEL] }); await PC.wake(); await PC.sync(1500); await PC.pull(); const p = await PC.st(); if (p.running && p.paused) await PC.click('#pauseBtn'); await PC.sync(); await CEL.pull();
    await lab.advance(39 * MIN, { jump: [PC, CEL] }); await PC.run(50000); await PC.settle(120); await PC.run(30000); await PC.settle(200); await PC.sync(); const seg = await PC.eval(() => Object.values(loadSegments()).flat().map(s => +((s.end - s.start) / 60000).toFixed(1)));
    return { lab, ok: p.running && p.paused && perto(p.remMin, 40) && perto(tot(lab), 60) && lab.server.sessionRows().length === 1 && seg.length === 2 && perto(seg[0] + seg[1], 60, 0.5), v: { pc: [p.running, p.paused, p.remMin], srv: linhas(lab), segPC: seg }, devs: [PC, CEL] };
  },
  // casca Electron minimizada: relógio solto (250 ms), sem poll do site, pull da casca a cada 30 s
  async w_casca_minimizada() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'); await pausaStart(PC); await PC.setVisible(false); await lab.advance(59 * MIN, { jump: [PC] }); await PC.pull(); await PC.run(54200); await PC.settle(120); await PC.run(6500);
    const s = await PC.eval(() => ({ running: !!state.running, paused: !!state.paused, remainingMs: state.remainingMs | 0, durationMs: state.durationMs | 0, category: String(state.category || '') })); await PC.settle(100); const p = await PC.st();
    return { lab, ok: perto(tot(lab), 60) && !s.running && p.overlay, v: { leituraDaCasca: s, overlay: p.overlay, srv: linhas(lab) }, devs: [PC] };
  },
  // espelho sem rede no zero: toca, mas não grava nem publica "parei" (quem conduz grava)
  async y1_espelho_offline_no_zero() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const CEL = await lab.device('CEL', { device: 'iPhone 15' }), PC = await lab.device('PC'); await pausaStart(CEL); await PC.pull(); await passos(lab, 50, [CEL, PC]); lab.server.offline.add('PC');
    await passos(lab, 11, [CEL, PC]); await CEL.sync(); await PC.sync(1500); const p0 = await PC.st(); lab.server.offline.delete('PC'); await PC.pull(); await PC.push(); await CEL.pull(); const p = await PC.st();
    return { lab, ok: perto(tot(lab), 60) && lab.server.sessionRows().length === 1 && p0.overlay && locTot(p) === 60, v: { overlayPC: p0.overlay, srv: linhas(lab), pc: loc(p) }, devs: [CEL, PC] };
  },
  async y2_espelho_offline_dono_pausou() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const CEL = await lab.device('CEL', { device: 'iPhone 15' }), PC = await lab.device('PC'); await pausaStart(CEL); await PC.pull(); await passos(lab, 20, [CEL, PC]); lab.server.offline.add('PC'); await CEL.click('#pauseBtn'); await CEL.sync();
    await passos(lab, 41, [CEL, PC]); await PC.sync(1500); lab.server.offline.delete('PC'); await PC.push(); await PC.pull(); await CEL.pull(); const c = await CEL.st(), p = await PC.st();
    return { lab, ok: tot(lab) === 0 && c.running && c.paused && perto(c.remMin, 40), v: { srv: linhas(lab), cel: [c.running, c.paused, c.remMin], pc: [p.running, p.paused] }, devs: [CEL, PC] };
  },
  async z_armazenamento_cheio_na_conciliacao() {
    const lab = await launch({ start: '2027-01-04T10:00' });
    const PC = await lab.device('PC'); await pausaStart(PC); await lab.advance(3 * H, {});
    await PC.eval(() => { const o = Storage.prototype.setItem; window.__o = o; Storage.prototype.setItem = function (k, v) { if (k === 'timerSessions' || k === 'timerHistory') throw new DOMException('cheio', 'QuotaExceededError'); return o.call(this, k, v); }; });
    await PC.wake(); await PC.sync(1500); await PC.close(); await PC.open(); await PC.sync(1500); const s = await PC.st(); PC.errors = [];
    const nSeg = await PC.eval(() => Object.values(loadSegments()).flat().length); return { lab, ok: perto(tot(lab), 60) && locTot(s) === 60 && nSeg === 1, v: { srv: linhas(lab), local: loc(s), trechos: nSeg }, devs: [PC] };
  },
  // retomada feita sem rede: o servidor ainda diz "pausada pelo PC", mas o último gesto é o meu
  async r1_retomou_sem_rede() {
    const lab = await launch({ start: '2027-01-04T10:00' }); const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(CEL); await PC.pull(); await passos(lab, 20, [PC, CEL]); await PC.click('#pauseBtn'); await PC.sync(); await CEL.pull();
    lab.server.offline.add('CEL'); await CEL.click('#pauseBtn'); await CEL.sync(); await passos(lab, 42, [PC, CEL]); await CEL.run(30000); await CEL.settle(50);
    const c = await CEL.st(); lab.server.offline.delete('CEL'); await CEL.sync(1500); await passos(lab, 2, [CEL, PC]); await PC.pull(); const p = await PC.st();
    return { lab, ok: perto(locTot(c), 60) && perto(tot(lab), 60) && !p.running && perto(locTot(p), 60), v: { cel: loc(c), pc: [p.running, loc(p)], srv: linhas(lab) }, devs: [PC, CEL] };
  },
  async r2_retomou_sem_rede_dormiu() {
    const lab = await launch({ start: '2027-01-04T10:00' }); const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(CEL); await PC.pull(); await passos(lab, 20, [PC, CEL]); await PC.click('#pauseBtn'); await PC.sync(); await CEL.pull();
    lab.server.offline.add('CEL'); await CEL.click('#pauseBtn'); await CEL.sync(); await lab.advance(60 * MIN, { jump: [PC] }); lab.server.offline.delete('CEL'); await CEL.wake(); await CEL.sync(1500);
    for (let i = 0; i < 6; i++) { await CEL.run(3000); await CEL.settle(50); } await PC.pull(); const p = await PC.st();
    return { lab, ok: perto(tot(lab), 60) && !p.running && lab.server.sessionRows().length === 1, v: { srv: linhas(lab), pc: p.running }, devs: [PC, CEL] };
  },
  async r3_reabriu_sem_rede() {
    const lab = await launch({ start: '2027-01-04T10:00' }); const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(CEL); await PC.pull(); await passos(lab, 20, [PC, CEL]); await PC.click('#pauseBtn'); await PC.sync(); await CEL.pull();
    lab.server.offline.add('CEL'); await CEL.click('#pauseBtn'); await CEL.sync(); await lab.advance(10 * MIN, { jump: [CEL] }); await CEL.close(); await lab.advance(50 * MIN, { jump: [PC] });
    lab.server.offline.delete('CEL'); await CEL.open(); for (let i = 0; i < 6; i++) { await CEL.run(3000); await CEL.settle(50); } await CEL.sync(1500);
    return { lab, ok: perto(tot(lab), 60), v: linhas(lab), devs: [PC, CEL] };
  },
  async r5_pausou_sem_rede_e_virou_o_dia() {
    const lab = await launch({ start: '2027-01-04T23:00' }); const PC = await lab.device('PC'), CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await pausaStart(CEL); await PC.pull(); await passos(lab, 20, [PC, CEL]); await PC.click('#pauseBtn'); await PC.sync(); await CEL.pull(); await CEL.click('#pauseBtn'); await CEL.sync(); await PC.pull();
    await passos(lab, 20, [PC, CEL]); lab.server.offline.add('PC'); await PC.click('#pauseBtn'); await PC.sync(); await lab.advance(90 * MIN, { jump: [PC] }); for (let i = 0; i < 45; i++) { await PC.run(3000); await PC.settle(20); }
    const p = await PC.st(); return { lab, ok: perto(locTot(p), 40, 1), v: { pc: loc(p), srv: linhas(lab) }, devs: [PC, CEL] };
  },
  async r4_segunda_vence_na_conferencia() {
    const lab = await launch({ start: '2027-01-04T10:00' }); const CEL = await lab.device('CEL', { device: 'iPhone 15' });
    await CEL.click('#startBtn'); await CEL.sync(); lab.server.offline.add('CEL'); await lab.advance(90 * MIN, {}); await CEL.wake(); await CEL.run(3000); await CEL.settle(50);
    await CEL.click('#startBtn'); await CEL.run(500); await CEL.settle(50); await lab.advance(70 * MIN, {}); await CEL.wake(); await CEL.settle(100);
    for (let i = 0; i < 45; i++) { await CEL.run(3000); await CEL.settle(20); } const c = await CEL.st(); lab.server.offline.delete('CEL'); await CEL.sync(1500); await passos(lab, 2, [CEL]);
    return { lab, ok: perto(locTot(c), 120) && perto(tot(lab), 120), v: { cel: loc(c), srv: linhas(lab) }, devs: [CEL] };
  },
};
// versões misturadas: um aparelho ainda na v178
async function misto(nome, pcIdx, celIdx, cen) {
  const lab = await launch({ start: '2027-01-04T17:40' });
  const PC = await lab.device('PC', { app: pcIdx }); await pausaStart(PC); await lab.advance(20 * MIN, { jump: [PC] });
  if (cen === 'pausada') {
    await PC.click('#pauseBtn'); await PC.sync(); await lab.advance(14 * H, {}); const CEL = await lab.device('CEL', { device: 'iPhone 15', app: celIdx }); const c0 = await CEL.st();
    await CEL.eval(() => { if (state.running) document.getElementById('pauseBtn').click(); else document.getElementById('startBtn').click(); }); await CEL.sync(); await lab.advance(30 * MIN, { jump: [CEL] });
    await PC.wake(); await PC.sync(1500); const p = await PC.st(); await CEL.pull(); const c = await CEL.st(); if (c.running) { await CEL.click('#stopBtn'); await CEL.sync(); } await PC.pull(); await PC.sync();
    return { lab, ok: perto(tot(lab), 50), v: { cel: c0.running ? 'adotou' : 'livre', pc: p.running ? 'espelha' : 'livre', srv: linhas(lab) }, devs: [PC, CEL] };
  }
  const CEL = await lab.device('CEL', { device: 'iPhone 15', app: celIdx }); await CEL.click('#stopBtn'); await CEL.sync(); await lab.advance(3 * H, { jump: [CEL] }); await PC.wake(); await PC.sync(1500); await CEL.pull();
  return { lab, ok: perto(tot(lab), 20), v: { srv: linhas(lab) }, devs: [PC, CEL] };
}
const NOMES = {
  a: 'parou no celular, espelho escondido no PC', b: 'pausou no celular, espelho escondido', c: 'PC dormiu 14 h e pararam no celular', d: 'reabrir depois de parar no outro', e: 'dono escondido, parou no celular',
  f: 'parou e começou outra, os dois acordados', g: 'outra completa com o PC dormindo', h: 'outra rodando quando o PC acorda', h2: 'outra começou sem saber da minha', i: 'fim normal na tela, sem espera', j: 'fim sem rede na tela', k: 'sem rede, acorda tarde',
  l: 'rede volta 8 s depois de acordar', m: 'pausada ontem, foco hoje', n: 'pausa 23h50, foco 0h10', n2: 'pausada na virada com o PC ligado', o: 'pausada parada no outro', p: 'fim de semana inteiro dormindo', q: 'os dois concluem juntos', r: 'só o espelho está vivo',
  s: 'atalho de início com sessão vencida', t: 'começa outra durante a conferência', u: 'recarrega no meio da conferência', v: 'dono reassume e retoma', w: 'janela do Windows minimizada', y1: 'espelho sem rede no zero', y2: 'espelho sem rede, dono pausou', z: 'armazenamento cheio',
  r1: 'retomou sem rede e foi até o fim', r2: 'retomou sem rede e dormiu', r3: 'retomou sem rede, fechou e reabriu', r4: 'outra vence durante a conferência', r5: 'pausou sem rede e virou o dia',
};
const cena = (nome, fn, misto) => ({ nome, async run(ok) {
  const velho = misto ? appVelho() : null;
  if (misto && !velho) { ok('pulado: sem a versão anterior', true); return; }
  const r = await fn(velho);
  try { ok('tempo e tela certos', r.ok, r.v); const e = r.devs.flatMap((d) => d.errors || []); ok('sem erro de página', !e.length, e); } finally { await r.lab.close(); }
} });
module.exports = [
  ...Object.entries(C).map(([k, f]) => cena('sessão ' + k.split('_')[0] + ': ' + (NOMES[k.split('_')[0]] || k), f)),
  cena('versões: PC novo, celular anterior, pausada', (v) => misto('x1', APP(), v, 'pausada'), true),
  cena('versões: PC anterior, celular novo, pausada', (v) => misto('x2', v, APP(), 'pausada'), true),
  cena('versões: PC novo, celular anterior, parada', (v) => misto('x3', APP(), v, 'parada'), true),
];
