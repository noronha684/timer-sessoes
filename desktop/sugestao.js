// Motor da sugestão "você está trabalhando, quer começar uma sessão?".
// Lógica pura (sem Electron, sem relógio próprio): recebe amostras e diz quando sugerir.
// Testes: node desktop/sugestao.test.js
//
// Regra: soma o tempo em que um programa vigiado está em primeiro plano COM a pessoa mexendo
// (teclado/mouse há menos de OCIOSO_S). Passou do limiar sem sessão rodando → sugere, e só
// com a pessoa ali (cartão para cadeira vazia contava como "ignorou" e esticava a espera).
// Olhada rápida em outra janela não zera a conta; ficar fora por ZERA_FORA_MS zera. "Fora" é
// outro programa na frente, a pessoa parada (mesmo com o Excel na frente) ou o PC dormindo.

const PADRAO = {
  APPS: { 'excel.exe': 'Excel' }, // executável (minúsculo) → nome mostrado no cartão
  AMOSTRA_MS: 5000,               // intervalo entre amostras
  LIMIAR_MS: 3 * 60000,           // trabalho seguido antes de sugerir
  OCIOSO_S: 60,                   // sem teclado/mouse há mais que isso: a amostra não soma
  ZERA_FORA_MS: 2 * 60000,        // fora do programa por esse tempo: recomeça a conta
  VISIVEL_MS: 30000,              // o cartão some sozinho depois disso
  ADIA_FECHOU_MS: 60 * 60000,     // clicou no ✕ (ou o degrau atual do "ignorou", se for maior)
  ADIA_IGNOROU_MS: 20 * 60000,    // deixou sumir; dobra a cada vez seguida, até ADIA_TETO_MS
  ADIA_TETO_MS: 120 * 60000,
  ADIA_FIM_SESSAO_MS: 5 * 60000,  // respiro depois que uma sessão termina
};

function criaMotor(cfg) {
  const c = { ...PADRAO, ...(cfg || {}) };
  const m = { ativoMs: 0, foraMs: 0, naoAntes: 0, ultima: 0, rodava: false, ignoradas: 0 };

  // Uma amostra. `pronto` = pode mostrar agora (ligado, logado, nenhum cartão à vista).
  // Devolve { exe, nome, ativoMs } quando é hora de sugerir; senão null.
  function amostra({ agora, exe, ociosoS, rodando, pronto }) {
    // intervalo desde a amostra anterior; buraco grande (PC dormiu, relógio mudou) não conta
    // como trabalho, e se durou o bastante é ausência: a conta recomeça
    let dt = m.ultima ? agora - m.ultima : 0;
    if (!(dt > 0) || dt > c.AMOSTRA_MS * 3) {
      if (dt >= c.ZERA_FORA_MS) { m.ativoMs = 0; m.foraMs = 0; }
      dt = 0;
    }
    m.ultima = agora;

    if (rodando) { m.rodava = true; m.ativoMs = 0; m.foraMs = 0; m.ignoradas = 0; return null; }
    if (m.rodava) { // a sessão acabou de terminar: respiro antes de voltar a sugerir
      m.rodava = false;
      m.naoAntes = Math.max(m.naoAntes, agora + c.ADIA_FIM_SESSAO_MS);
    }

    // hasOwnProperty: um executável chamado "toString" não pode casar com a herança do objeto
    const nome = exe && Object.prototype.hasOwnProperty.call(c.APPS, exe) ? c.APPS[exe] : undefined;
    const mexendo = ociosoS < c.OCIOSO_S;
    if (nome && mexendo) {
      m.foraMs = 0;
      m.ativoMs += dt;
    } else {
      m.foraMs += dt;
      if (m.foraMs >= c.ZERA_FORA_MS) m.ativoMs = 0;
    }

    if (!pronto || !nome || !mexendo || m.ativoMs < c.LIMIAR_MS || agora < m.naoAntes) return null;
    return { exe, nome, ativoMs: m.ativoMs };
  }

  // O que aconteceu com o cartão: 'fechou' (✕), 'ignorou' (sumiu sozinho) ou 'aceitou'.
  // O ✕ não desfaz a escada do "ignorou" e nunca espera menos que ela: recusar não pode
  // render mais cartões do que deixar sumir.
  function adia(motivo, agora) {
    const degrau = Math.min(c.ADIA_IGNOROU_MS * Math.pow(2, m.ignoradas), c.ADIA_TETO_MS);
    if (motivo === 'fechou') m.naoAntes = agora + Math.max(c.ADIA_FECHOU_MS, degrau);
    else if (motivo === 'ignorou') { m.naoAntes = agora + degrau; m.ignoradas++; }
    else if (motivo === 'aceitou') { m.ignoradas = 0; m.ativoMs = 0; }
  }

  // Volta ao começo (ligou/desligou na bandeja): nem conta nem espera sobrevivem.
  function zera() { m.ativoMs = 0; m.foraMs = 0; m.ultima = 0; m.rodava = false; m.naoAntes = 0; m.ignoradas = 0; }

  return { amostra, adia, zera, estado: () => ({ ...m }), cfg: c };
}

// "3 MIN", "47 MIN", "1H05"
function rotuloTempo(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return min + ' MIN';
  return Math.floor(min / 60) + 'H' + String(min % 60).padStart(2, '0');
}

module.exports = { criaMotor, rotuloTempo, PADRAO };
