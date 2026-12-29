// Sonda de primeiro plano (só Windows): devolve o NOME do executável dono da janela ativa.
// Lê só isso. Nunca o título nem o conteúdo da janela, e nada é guardado ou enviado: quem
// chama compara o nome com a lista de programas vigiados e joga fora.
//
// Quatro chamadas do Win32 por FFI (koffi, binário pronto por plataforma, sem compilar):
// GetForegroundWindow → GetWindowThreadProcessId → OpenProcess(consulta limitada) →
// QueryFullProcessImageNameW. ~0,03 ms por leitura, sem processo filho.
let api; // undefined = ainda não tentou; null = indisponível nesta máquina

function carrega() {
  if (api !== undefined) return api;
  api = null;
  if (process.platform !== 'win32') return api;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    api = {
      GetForegroundWindow: user32.func('void * __stdcall GetForegroundWindow()'),
      GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32_t *pid)'),
      SetForegroundWindow: user32.func('int __stdcall SetForegroundWindow(void *hwnd)'),
      OpenProcess: kernel32.func('void * __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
      QueryFullProcessImageNameW: kernel32.func('int __stdcall QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ uint16_t *buf, _Inout_ uint32_t *size)'),
      CloseHandle: kernel32.func('int __stdcall CloseHandle(void *h)'),
    };
  } catch { api = null; } // sem o binário (outra arquitetura, pacote quebrado): a sugestão fica desligada
  return api;
}

function disponivel() { return !!carrega(); }

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

// { exe: 'excel.exe', janela } ou null (sem janela ativa, tela bloqueada, processo de outro
// nível de privilégio). `janela` é o identificador opaco que devolveFoco() aceita de volta.
function primeiroPlano() {
  const a = carrega();
  if (!a) return null;
  try {
    const janela = a.GetForegroundWindow();
    if (!janela) return null;
    const pid = [0];
    a.GetWindowThreadProcessId(janela, pid);
    if (!pid[0]) return null;
    const proc = a.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid[0]);
    if (!proc) return null;
    try {
      const buf = new Uint16Array(1024), n = [buf.length];
      if (!a.QueryFullProcessImageNameW(proc, 0, buf, n)) return null;
      const caminho = String.fromCharCode.apply(null, buf.subarray(0, Math.min(n[0], buf.length)));
      return { exe: caminho.slice(caminho.lastIndexOf('\\') + 1).toLowerCase(), janela };
    } finally { a.CloseHandle(proc); }
  } catch { return null; }
}

// Devolve o foco do teclado para a janela onde a pessoa estava (ela clicou no cartão da
// sugestão e quer continuar digitando). Janela que já fechou: o Windows recusa e nada acontece.
//
// SEMPRE pela forma assíncrona (thread de trabalho do koffi). Chamada direto, a troca de foco
// faz o Windows entregar a desativação da NOSSA janela dentro da própria chamada, o Electron
// emite `blur` em JS ainda na pilha do koffi e um GC nesse instante derruba o processo
// ("IsOnCentralStack"; reproduzido na revisão de 28/dez). As leituras de primeiroPlano() não
// entregam mensagem de janela e podem continuar diretas.
// Devolve só "pedido feito"; `feito(ok)` é opcional e chega depois.
function devolveFoco(janela, feito) {
  const a = carrega();
  if (!a || !janela) return false;
  try {
    a.SetForegroundWindow.async(janela, (erro, ok) => { if (typeof feito === 'function') feito(!erro && !!ok); });
    return true;
  } catch { return false; }
}

module.exports = { disponivel, primeiroPlano, devolveFoco };
