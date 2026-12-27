// Prova de que o laço de cenários por arquivo roda e isola o estado (ver o fim de tests/scenario.js).
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'harness',
  run: async (h) => {
    const antes = localStorage.getItem('timerHistory');
    localStorage.setItem('timerHarnessProbe', '1');
    h.at('2027-01-04T10:40:00');
    h.t('relógio simulado: new Date() e Date.now() no instante pedido', dateKey(new Date()) === '2027-01-04' && new Date(Date.now()).getHours() === 10);
    h.t('datas com argumento não mudam', new Date(2030, 0, 1).getFullYear() === 2030);
    h.clockOff();
    h.t('clockOff devolve o relógio real', Math.abs(Date.now() - performance.timeOrigin - performance.now()) < 5000);
    h.t('o histórico do bloco anterior continua lá', localStorage.getItem('timerHistory') === antes);
  },
});
(window.__smokeExtra = window.__smokeExtra || []).push({
  nome: 'harness',
  run: async (h) => {
    h.t('localStorage do arquivo anterior foi devolvido', localStorage.getItem('timerHarnessProbe') === null);
  },
});
