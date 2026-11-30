// metricas.js — a contagem ANÔNIMA da demo (a única exceção ao "zero rede").
//
// Serve só para a Etapa B (demo pública): medir se a experiência funciona —
// quem guarda a 1ª obra, quem pinta uma 2ª, quem volta outro dia, quem
// compartilha. Regras:
//   - DESLIGADA por padrão: com ENDPOINT = null, nada sai do navegador (os
//     contadores ficam só no localStorage, úteis para depurar).
//   - Sem identificadores: nenhum id de usuário, nenhum fingerprint, nenhum
//     dado da obra. Só o NOME do evento e a versão da demo.
//   - Avisada: quando ligada, o jogador vê um aviso na primeira visita.
//
// Para ligar na demo: aponte ENDPOINT para um contador que aceite POST
// (ex.: um endpoint de contagem simples sob seu controle). Visitas a página
// em si o painel do itch.io já conta.

export const ENDPOINT = null; // ex.: 'https://seu-contador.exemplo/evento'
const VERSAO_DEMO = 'v1';
const CHAVE = 'metricas.v1';

function ler() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE)) || {};
  } catch {
    return {};
  }
}
function gravar(m) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(m));
  } catch {
    /* sem armazenamento: só não conta */
  }
}
const hoje = () => new Date().toISOString().slice(0, 10);

function enviar(evento) {
  if (!ENDPOINT) return;
  try {
    const corpo = JSON.stringify({ e: evento, v: VERSAO_DEMO });
    if (navigator.sendBeacon) navigator.sendBeacon(ENDPOINT, corpo);
    else fetch(ENDPOINT, { method: 'POST', body: corpo, keepalive: true }).catch(() => {});
  } catch {
    /* métrica nunca quebra a experiência */
  }
}

/** A contagem está ligada? (p/ mostrar o aviso ao jogador) */
export const metricasAtivas = () => !!ENDPOINT;

/**
 * Registra um evento. Eventos derivados são calculados aqui:
 *   'visita'      → 'voltou' (1× por dia, se não for o dia da 1ª visita)
 *   'guardou'     → 'primeira_obra' / 'segunda_obra' (1× cada)
 *   'compartilhou'(pergaminho ou semente)
 */
export function registrar(evento) {
  const m = ler();
  const dia = hoje();
  if (evento === 'visita') {
    if (!m.primeiroDia) {
      m.primeiroDia = dia;
      enviar('primeira_visita');
    } else if (m.ultimoDia !== dia) {
      enviar('voltou');
    }
    m.ultimoDia = dia;
  } else if (evento === 'guardou') {
    m.guardadas = (m.guardadas || 0) + 1;
    if (m.guardadas === 1) enviar('primeira_obra');
    if (m.guardadas === 2) enviar('segunda_obra');
  } else {
    m[evento] = (m[evento] || 0) + 1;
    enviar(evento);
  }
  gravar(m);
}
