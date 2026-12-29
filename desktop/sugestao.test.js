// Testes do motor da sugestão (lógica pura): node desktop/sugestao.test.js
const assert = require('assert');
const { criaMotor, rotuloTempo } = require('./sugestao');

let passou = 0;
function t(nome, fn) {
  try { fn(); passou++; console.log('ok    ' + nome); }
  catch (e) { console.log('FALHA ' + nome + '\n      ' + (e && e.message)); process.exitCode = 1; }
}

// Simulador: avança o relógio de 5 em 5 s e devolve a 1ª sugestão (ou null).
function sim(motor, t0) {
  let agora = t0 || 1e12;
  const api = {
    get agora() { return agora; },
    // roda `min` minutos com a mesma amostra; devolve { em: ms desde o começo do trecho, r }
    roda(min, a) {
      const ini = agora;
      for (let i = 0; i < Math.round(min * 12); i++) {
        agora += 5000;
        const r = motor.amostra({ agora, exe: 'excel.exe', ociosoS: 0, rodando: false, pronto: true, ...a });
        if (r) return { em: agora - ini, r };
      }
      return null;
    },
    pula(ms) { agora += ms; },
  };
  return api;
}

t('3 min de Excel com a pessoa mexendo: sugere, e não antes', () => {
  const s = sim(criaMotor());
  assert.strictEqual(s.roda(2.9), null);
  const x = s.roda(1);
  assert.ok(x && x.r.nome === 'Excel' && x.r.exe === 'excel.exe');
  assert.ok(x.r.ativoMs >= 180000 && x.r.ativoMs < 190000, String(x.r.ativoMs));
});

t('outro programa nunca sugere', () => {
  const s = sim(criaMotor());
  assert.strictEqual(s.roda(30, { exe: 'chrome.exe' }), null);
  assert.strictEqual(s.roda(30, { exe: null }), null);
});

t('parado (sem teclado nem mouse) não soma', () => {
  const s = sim(criaMotor());
  assert.strictEqual(s.roda(30, { ociosoS: 300 }), null);
  assert.ok(s.roda(3.2), 'voltou a mexer: conta do zero e sugere em ~3 min');
});

t('olhada rápida em outra janela não zera; 2 min fora zera', () => {
  let s = sim(criaMotor());
  s.roda(2);                              // 2 min de Excel
  s.roda(1, { exe: 'chrome.exe' });       // 1 min fora
  let x = s.roda(1.2);                    // falta 1 min
  assert.ok(x && x.em <= 65000, 'não devia ter zerado');
  s = sim(criaMotor());
  s.roda(2);
  s.roda(2.1, { exe: 'chrome.exe' });     // passou de 2 min fora
  assert.strictEqual(s.roda(2.9), null, 'devia ter zerado');
  assert.ok(s.roda(0.3));
});

t('com sessão rodando não sugere; depois que termina, espera 5 min', () => {
  const s = sim(criaMotor());
  assert.strictEqual(s.roda(60, { rodando: true }), null);
  assert.strictEqual(s.roda(4.9), null, 'ainda no respiro');
  assert.ok(s.roda(0.3), 'respiro acabou e já há 3 min de trabalho');
});

t('sessão pausada conta como rodando', () => {
  const s = sim(criaMotor());
  s.roda(2.9);
  assert.strictEqual(s.roda(10, { rodando: true }), null);
});

t('sem login ou desligado (pronto = false) não mostra, mas sugere assim que puder', () => {
  const s = sim(criaMotor());
  assert.strictEqual(s.roda(10, { pronto: false }), null);
  const x = s.roda(0.2);
  assert.ok(x && x.em === 5000);
});

t('fechou no ✕: só volta depois de 1 h', () => {
  const m = criaMotor(), s = sim(m);
  assert.ok(s.roda(3.2));
  m.adia('fechou', s.agora);
  assert.strictEqual(s.roda(59.8), null);
  assert.ok(s.roda(0.5));
});

t('ignorou: 20 min, depois 40, 80 e teto de 120', () => {
  const m = criaMotor(), s = sim(m);
  assert.ok(s.roda(3.2));
  for (const espera of [20, 40, 80, 120, 120]) {
    m.adia('ignorou', s.agora);
    assert.strictEqual(s.roda(espera - 0.2), null, 'cedo demais em ' + espera);
    assert.ok(s.roda(0.5), 'devia voltar em ' + espera);
  }
});

t('aceitou ou rodou uma sessão: a espera volta para 20 min', () => {
  const m = criaMotor(), s = sim(m);
  assert.ok(s.roda(3.2)); m.adia('ignorou', s.agora);
  assert.ok(s.roda(20.5)); m.adia('ignorou', s.agora);
  s.roda(1, { rodando: true });                 // rodou uma sessão
  assert.ok(s.roda(41));                        // respiro de 5 min e o resto dos 40 min já contados
  m.adia('ignorou', s.agora);
  assert.strictEqual(s.roda(19.8), null);
  assert.ok(s.roda(0.5), 'voltou para 20 min');
});

t('aceitou e a sessão não começou: precisa de novo trabalho antes de sugerir', () => {
  const m = criaMotor(), s = sim(m);
  assert.ok(s.roda(3.2));
  m.adia('aceitou', s.agora);
  assert.strictEqual(s.roda(2.9), null);
  assert.ok(s.roda(0.3));
});

t('PC dormiu: o buraco não vira trabalho e a conta recomeça', () => {
  const m = criaMotor(), s = sim(m);
  s.roda(2.9);                               // quase no limiar
  s.pula(8 * 3600000);
  assert.strictEqual(s.roda(2.9), null, 'o que foi feito ontem não vale');
  const x = s.roda(0.3);
  assert.ok(x && x.r.ativoMs < 190000, 'cartão com o tempo de hoje');
});

t('buraco curto (app engasgou 40 s) não zera nem soma', () => {
  const m = criaMotor(), s = sim(m);
  s.roda(2);
  s.pula(40000);
  assert.strictEqual(s.roda(0.9), null);
  assert.ok(s.roda(0.3));
});

t('espera venceu com a pessoa longe: nada de cartão para cadeira vazia', () => {
  const m = criaMotor(), s = sim(m);
  assert.ok(s.roda(3.2));
  m.adia('ignorou', s.agora);
  s.roda(19);                                // segue trabalhando; faltou 1 min da espera
  assert.strictEqual(s.roda(1.5, { ociosoS: 90 }), null, 'saiu um instante: espera vence, cartão não');
  const x = s.roda(0.2);
  assert.ok(x && x.em === 5000, 'voltou a mexer: sugere na hora');
  assert.strictEqual(m.estado().ignoradas, 1, 'a escada não subiu sozinha');
});

t('parada com o Excel na frente por mais de 2 min: a conta recomeça', () => {
  const m = criaMotor(), s = sim(m);
  s.roda(2.5);
  assert.strictEqual(s.roda(180, { ociosoS: 600 }), null, '3 h longe');
  assert.strictEqual(s.roda(2.9), null, 'os 2,5 min de antes não valem');
  assert.ok(s.roda(0.3));
});

t('90 s sem tocar em nada (lendo) não zera', () => {
  const m = criaMotor(), s = sim(m);
  s.roda(2);
  s.roda(1.5, { ociosoS: 90 });
  const x = s.roda(1.2);
  assert.ok(x && x.em <= 65000);
});

t('✕ não desfaz a escada e nunca espera menos que ela', () => {
  const m = criaMotor(), s = sim(m);
  assert.ok(s.roda(3.2));
  for (const espera of [20, 40, 80]) { m.adia('ignorou', s.agora); assert.ok(s.roda(espera + 0.5)); }
  m.adia('fechou', s.agora);                 // o degrau já está em 120 min
  assert.strictEqual(s.roda(119.8), null);
  assert.ok(s.roda(0.5));
  m.adia('ignorou', s.agora);
  assert.strictEqual(s.roda(119.8), null, 'continua no teto');
  assert.ok(s.roda(0.5));
});

t('relógio para trás não quebra a conta', () => {
  const m = criaMotor(), s = sim(m);
  s.roda(1);
  s.pula(-3600000);
  assert.strictEqual(s.roda(1.9), null);
  assert.ok(s.roda(0.3));
});

t('nome do executável: comparação exata, em minúsculas', () => {
  const s = sim(criaMotor());
  assert.strictEqual(s.roda(10, { exe: 'excel.exe.evil.exe' }), null);
  assert.strictEqual(s.roda(10, { exe: 'toString' }), null);
  assert.strictEqual(s.roda(10, { exe: '__proto__' }), null);
});

t('zera (ligar de novo na bandeja): some a espera do ✕ e a conta recomeça', () => {
  const m = criaMotor(), s = sim(m);
  assert.ok(s.roda(3.2));
  m.adia('fechou', s.agora);
  m.zera();
  assert.strictEqual(s.roda(2.9), null);
  assert.ok(s.roda(0.3));
});

t('rótulo do tempo', () => {
  assert.strictEqual(rotuloTempo(180000), '3 MIN');
  assert.strictEqual(rotuloTempo(10000), '1 MIN');
  assert.strictEqual(rotuloTempo(59.4 * 60000), '59 MIN');
  assert.strictEqual(rotuloTempo(65 * 60000), '1H05');
});

console.log('\nSUGESTÃO: ' + passou + ' passaram' + (process.exitCode ? ' (com falhas)' : ''));
