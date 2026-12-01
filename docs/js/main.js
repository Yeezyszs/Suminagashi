// main.js — o tokonoma: orquestra a água, a luz, os estados e a estante.
//
// Três estados, costurados por transições suaves:
//   ocioso   — só a água viva respira; título vertical + aba da estante.
//   pintando — ao tocar, as ferramentas emergem; recuam após inatividade.
//   estante  — puxada pela aba; expõe UMA obra por vez (tokonoma).
//
// E um único momento "alto": a SEQUÊNCIA DE GUARDAR — assentar, selar com
// o hanko vermelho, enrolar a obra em pergaminho, recolher para a estante.

import { mulberry32, entre } from './prng.js';
import { criarFluido } from './fluido.js';
import { criarUkiyoe } from './ukiyoe.js';
import { instalarInput } from './input.js';
import {
  cicloDeLuz,
  extrairTomFundacao,
  comporAtmosfera,
  corDaAtmosfera,
} from './luz.js';
import { gerarNome, gerarHaiku, gerarPoema, sementeDaObra, horaFormatada, hash } from './estante.js';
import { MODOS, MODOS_ATIVOS, hexParaRgb } from './modos.js';
import { HAIKUS, selecionarHaiku, temperaturaDaCalidez } from './haiku.js';
import { criarGravador, codificarSemente, decodificarSemente, linhaDoTempo } from './semente.js';
import { comporPergaminho } from './pergaminho.js';
import { registrar as registrarMetrica, metricasAtivas } from './metricas.js';

// ---------------------------------------------------------------------------
// Constantes (chutes iniciais agrupados; calibrar no tato)
// ---------------------------------------------------------------------------

const CHAVE_PALETA = 'paleta.v1';
const CHAVE_FUNDACAO = 'fundacao.v1'; // viés de tom (camada 2 da luz)
const CHAVE_ESTANTE = 'estante.v1'; // array de obras guardadas
const CHAVE_MODO = 'modoAtual.v1'; // 'agua' | 'cosmos'

// --- COSMOS: pintura de luz (motor irmão da água; ver fluido.js) ----------
// O cosmos NÃO roda o solver de fluido: é uma tela parada onde pincéis
// depositam/espalham/apagam LUZ no buffer. Estrelas FLORESCEM do acúmulo.

// Poeira (pincel de cor): cada toque deposita pouca luz; passar de novo
// acumula em camadas (impasto). Raio macio e largo.
const POEIRA_INTENSIDADE = 0.16; // luz por depósito (baixa, p/ acumular)
const POEIRA_RAIO = 55; // px, pincel macio

// Estrela por acúmulo: numa grade grossa, somamos a poeira depositada; ao
// cruzar o limiar, uma estrela floresce ali e a célula recua (precisa
// reacumular para acender outra). O limiar é o número mais sensível —
// alto demais nunca acende; baixo demais vira campo de ruído.
const CELULA_BLOOM = 26; // px por célula da grade de acúmulo
const ESTRELA_LIMIAR = 1.5; // acúmulo necessário para florescer
const ESTRELA_RECUO = 0.7; // fração subtraída da célula após florescer
const ESTRELA_TAM = [0.005, 0.016]; // tamanho (fração da altura) — via PRNG
const ESTRELA_BRILHO = [0.8, 1.5]; // brilho — via PRNG

// Sopro (espalhar luz): deslocamento local na direção do gesto.
const SOPRO_RAIO = 80;
const SOPRO_FORCA = 0.06; // fração de uv deslocada no centro do pincel

// Vazio (apagar luz): raio e força do apagador.
const VAZIO_RAIO = 50;

// Assentar: a luz recém-pintada difunde de leve por ~1.4s e PARA.
const ASSENTAR_DURACAO = 1400; // ms
const ASSENTAR_FORCA = 0.1; // intensidade máxima da difusão (decai a 0)

// Brilho de emissão do cosmos pelo ciclo de luz: de madrugada brilha de
// verdade contra o escuro; ao meio-dia fica mais lavado/sutil.
const BRILHO_NOITE = 1.15;
const BRILHO_DIA = 0.55;

const DURACAO_LONGPRESS = 450; // long-press no swatch → editor de cor

const RAIO_MINIMO = 18;
const RAIO_MAXIMO = 48;
const RAIO_ESTILETE = 70;

const DURACAO_LAVAR = 600; // fade do lavar (ms)
const DT_MAXIMO = 1 / 30; // teto do passo da física

const RECUO_MS = 4000; // inatividade que faz as ferramentas recuarem

// Ritual de entrada
const GESTOS_MINIMOS = 3;
const INATIVIDADE_ASSENTAR = 10000; // 10s parado → a obra assenta
const DURACAO_ASSENTAMENTO = 3000; // a água se aquieta ao longo de 3s
// A ÚNICA dica da primeira visita (IDEIA v2, §3): um gesto, nada mais. Some
// no primeiro toque; o resto se descobre pintando.
const TEXTO_CONVITE = 'toque a água.';

// Sequência de guardar (durações de cada etapa, ms)
const GUARDAR_ASSENTAR = 1000;
const GUARDAR_SELAR = 600;
const GUARDAR_ENROLAR = 1200;
const GUARDAR_RECOLHER = 800;

// A imagem de cada obra é GUARDADA na resolução NATIVA da grade de tinta
// (ver larguraCaptura) — todo o detalhe que a simulação produziu, sem
// desperdício. Essas imagens são grandes (1–3MB), então vivem no
// IndexedDB (cota de centenas de MB), não no localStorage (~5MB); só os
// metadados leves ficam no localStorage.

// Lado maior (px) do PNG EXPORTADO. Um arquivo 4K já vem no tamanho do
// monitor, então o sistema operacional não precisa esticá-lo para virar
// wallpaper. Se a captura nativa for menor, sobe-se até aqui (ampliação
// leve, limpa em marmoreio); se for maior, exporta no tamanho nativo.
const LARGURA_EXPORT = 3840;

// ---------------------------------------------------------------------------
// localStorage com rede de proteção (modo anônimo restrito não derruba o
// site — o recurso passa a valer só para a sessão, sem erro no console).
// ---------------------------------------------------------------------------

function lerArmazenado(chave) {
  try {
    const bruto = localStorage.getItem(chave);
    return bruto ? JSON.parse(bruto) : null;
  } catch {
    return null;
  }
}

function gravarArmazenado(chave, valor) {
  try {
    if (valor === null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    /* sem armazenamento: vale só na sessão */
  }
}

// --- IndexedDB: as imagens das obras (grandes demais p/ o localStorage) ---
// Cota de centenas de MB. Se indexedDB falhar (modo restrito), o chamador
// cai para guardar a imagem embutida na própria obra (ver registrarObra).

const IDB_STORE = 'imagens';
let _idb = null;

function abrirBanco() {
  if (_idb) return _idb;
  _idb = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open('suminagashi', 1);
      req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (e) {
      reject(e);
    }
  });
  return _idb;
}

async function idbGravar(chave, valor) {
  const db = await abrirBanco();
  return new Promise((res, rej) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(valor, chave);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

async function idbLer(chave) {
  const db = await abrirBanco();
  return new Promise((res, rej) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const r = tx.objectStore(IDB_STORE).get(chave);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
}

async function idbApagar(chave) {
  try {
    const db = await abrirBanco();
    await new Promise((res) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(chave);
      tx.oncomplete = () => res();
      tx.onerror = () => res(); // apagar é best-effort
    });
  } catch {
    /* sem banco: nada a apagar */
  }
}

// ---------------------------------------------------------------------------
// Montagem
// ---------------------------------------------------------------------------

// (hexParaRgb vem de modos.js — é compartilhado com a definição dos modos.)

const rng = mulberry32(Date.now());

// Modo atual (água | cosmos). O objeto de configuração concentra TUDO que
// difere entre os modos (ver modos.js); o resto do código fala com `modo`.
let idModo = lerArmazenado(CHAVE_MODO) || 'agua';
// Só modos ATIVOS (fora do congelador) podem abrir — quem tinha o ukiyo-e
// salvo volta para a água na v1.
if (!MODOS[idModo] || !MODOS_ATIVOS.includes(idModo)) idModo = MODOS_ATIVOS[0];
let modo = MODOS[idModo];

/**
 * Resolução da grade de tinta conforme o aparelho. É o que define o
 * DETALHE REAL da água (e, portanto, a nitidez das exportações): ampliar
 * depois não cria detalhe, só a simulação em resolução maior cria. Por
 * isso desktops potentes ganham uma grade bem mais fina; celulares ficam
 * leves para não perder os 60fps. A grade de velocidade não muda.
 */
function escolherResTinta() {
  const fino = matchMedia('(pointer: fine)').matches; // mouse, não dedo
  const nucleos = navigator.hardwareConcurrency || 4;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const ladoMaiorFisico = Math.max(screen.width, screen.height) * dpr;
  if (fino && nucleos >= 8 && ladoMaiorFisico >= 2200) return 2048; // tela grande + CPU forte
  if (fino && ladoMaiorFisico >= 1500) return 1536; // desktop comum
  return 1024; // mobile / leve (o valor original)
}

const canvas = document.getElementById('agua');
let fluido;
try {
  fluido = criarFluido(canvas, hexParaRgb(modo.fundo), { resTinta: escolherResTinta() });
  fluido.definirModo(modo.render);
} catch (e) {
  document.getElementById('convite').textContent =
    'este navegador não suporta a simulação de água (WebGL2)';
  throw e;
}

const reduzMovimento = window.matchMedia('(prefers-reduced-motion: reduce)');
const corpo = document.body;
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

// Motor ukiyo-e (Canvas 2D de linha): criado SOB DEMANDA na 1ª vez que se
// entra no modo (o ateliê não paga por ele se nunca for usado).
const canvasUkiyoe = document.getElementById('ukiyoe');
let ukiyoe = null;
let corUkiyoe = '#1B3B6F'; // última cor escolhida (preenchimento/padrões)

function garantirUkiyoe() {
  if (!ukiyoe) {
    ukiyoe = criarUkiyoe(canvasUkiyoe, { aoInteragir: marcarInteracao });
  }
  return ukiyoe;
}

/** Aplica a seleção atual (cor ou pincel) ao motor ukiyo-e. */
function aplicarPincelUkiyoe() {
  if (!ukiyoe) return;
  if (typeof selecao === 'number') {
    corUkiyoe = corDoSwatch(selecao);
    ukiyoe.definirPincel('preenchimento', corUkiyoe);
  } else if (selecao === 'contorno') {
    ukiyoe.definirPincel('contorno');
  } else if (selecao === 'espuma' || selecao === 'chuva') {
    ukiyoe.definirPincel('padrao', corUkiyoe, selecao);
  }
}

// Cores personalizadas (long-press), por modo+índice — as paletas diferem.
const coresPersonalizadas = lerArmazenado(CHAVE_PALETA) || {};
const chaveCor = (i) => `${idModo}:${i}`;
const corDoSwatch = (i) => coresPersonalizadas[chaveCor(i)] || modo.paleta[i].cor;

// Seleção atual: índice da paleta do modo, ou 'especial' (água / vazio).
let selecao = 0;

// Estrelas do cosmos (florescem do acúmulo de poeira): lista viva,
// desenhada por cima. Cada uma: { xn, yn, tam, cor:[r,g,b], brilho, fase }.
let estrelas = [];
let estrelasSujas = false; // pede reenvio do buffer à GPU no próximo quadro

// Grade de acúmulo da poeira (para o florescer das estrelas).
let bloomGrade = null; // Float32Array
let bloomCols = 0;
let bloomRows = 0;

// Assentar da luz: timestamp até quando a difusão pós-gesto roda.
let assentarAte = 0;

// --- estado geral -----------------------------------------------------------

let estanteAberta = false;
let guardando = false; // sequência de guardar em andamento
let emRitual = false;

// Ondulação ambiente: suavizada por um alvo (assentar/retomar a água).
let ondulacaoAtual = 1;
let ondulacaoAlvo = 1;

let inicioLavagem = null;
let quadroAnterior = null;
let timerRecuo = null;

// Ritual: telemetria mínima e relógio de inatividade.
let ultimaInteracao = performance.now();
let gestosNoRitual = 0;
let assentandoRitual = false;
let inicioAssentRitual = 0;

// Estante de obras guardadas.
let obras = lerArmazenado(CHAVE_ESTANTE) || [];
let focoEstante = 0;

// --- atmosfera (sistema de luz) ---------------------------------------------

let tomFundacao = lerArmazenado(CHAVE_FUNDACAO); // null = sala sem alma
const overlayAtmosfera = document.getElementById('atmosfera');
const horaForcada = new URLSearchParams(location.search).get('hora');

function agoraParaLuz() {
  if (horaForcada === null) return new Date();
  const [hh, mm] = horaForcada.split(':');
  const d = new Date();
  d.setHours(Number(hh) || 0, Number(mm) || 0, 0, 0);
  return d;
}

function atualizarAtmosfera() {
  const atm = comporAtmosfera(cicloDeLuz(agoraParaLuz()), tomFundacao);
  // No cosmos o overlay é mais leve (o vazio já é escuro).
  const escalaOverlay = idModo === 'cosmos' ? 0.4 : 1;
  const { centro, borda } = corDaAtmosfera(atm, escalaOverlay);
  overlayAtmosfera.style.setProperty('--atm-centro', centro);
  overlayAtmosfera.style.setProperty('--atm-borda', borda);

  // Cosmos: o ciclo do relógio se inverte em significado — de madrugada o
  // gás brilha de verdade contra o escuro; ao meio-dia fica mais lavado.
  if (idModo === 'cosmos') {
    const t = Math.max(0, Math.min(1, (1.05 - atm.luminosidade) / (1.05 - 0.42)));
    fluido.definirBrilho(BRILHO_DIA + (BRILHO_NOITE - BRILHO_DIA) * t);
  }
}

// ---------------------------------------------------------------------------
// Estados ocioso ⇄ pintando
// ---------------------------------------------------------------------------

function emergirFerramentas() {
  if (estanteAberta || guardando) return;
  corpo.classList.add('pintando');
  corpo.classList.remove('ocioso');
}

function recolherFerramentas() {
  corpo.classList.remove('pintando');
  corpo.classList.add('ocioso');
}

/** Qualquer gesto na água: acorda as ferramentas, rearma o recuo e
 *  alimenta o relógio de inatividade do ritual (cancelando o assentamento
 *  se ele já tiver começado). */
function marcarInteracao() {
  ultimaInteracao = performance.now();
  emergirFerramentas();
  clearTimeout(timerRecuo);
  timerRecuo = setTimeout(recolherFerramentas, RECUO_MS);

  if (assentandoRitual) {
    assentandoRitual = false;
    ondulacaoAlvo = 1;
  }
  esconderConvite();
}

canvas.addEventListener('pointerdown', () => {
  if (!estanteAberta && !guardando) marcarInteracao();
});

// ---------------------------------------------------------------------------
// Gestos → fluido
// ---------------------------------------------------------------------------

// Gravador da SEMENTE DE REPLAY (ver semente.js): cada gesto da água é
// anotado de forma enxuta; ao guardar, vira um link que refaz a obra.
const gravador = criarGravador();
let replay = null; // replay em andamento (bloqueia os gestos do usuário)

const input = instalarInput(canvas, {
  aoPingar(x, y) {
    if (estanteAberta || guardando || replay) return;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (idModo === 'cosmos') pintarLuz(x, y, 0, 0, 0); // tap = pousar luz parada
    else if (selecao === 'agua') {
      const raio = entre(rng, RAIO_MINIMO, RAIO_MAXIMO);
      fluido.pingarAgua(x, y, raio);
      gravador.toque(x, y, raio, null, W, H);
    } else {
      const raio = entre(rng, RAIO_MINIMO, RAIO_MAXIMO);
      const rgb = hexParaRgb(corDoSwatch(selecao));
      fluido.pingar(x, y, raio, modo.densidade(rgb));
      gravador.toque(x, y, raio, rgb, W, H);
    }
    gestosNoRitual++;
    marcarInteracao();
  },
  aoArrastar(x, y, mx, my, velPx) {
    if (estanteAberta || guardando || replay) return;
    if (idModo === 'cosmos') pintarLuz(x, y, mx, my, velPx);
    else {
      fluido.mexer(x, y, mx, my, velPx, RAIO_ESTILETE); // estilete da água
      gravador.arraste(x, y, velPx, RAIO_ESTILETE, canvas.clientWidth, canvas.clientHeight);
    }
    registrarEnergia(velPx); // alimenta a "energia do gesto" (p/ o haiku)
    marcarInteracao();
  },
  aoSoltar() {
    if (replay) return;
    gravador.fimArraste();
    gestosNoRitual++;
  },
});

// ---------------------------------------------------------------------------
// Replay de uma semente (quem recebe o link vê a obra se pintar de novo)
// ---------------------------------------------------------------------------

/** Caixa da tela onde a obra original cabe na SUA proporção (centrada): a
 *  composição não se deforma de um celular para um desktop. */
function caixaDoReplay(aspecto) {
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  let w = W;
  let h = W / aspecto;
  if (h > H) {
    h = H;
    w = H * aspecto;
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h, n: Math.min(w, h), W, H };
}

async function iniciarReplay(codigo) {
  let dados;
  try {
    dados = await decodificarSemente(codigo);
  } catch {
    return; // link quebrado: abre o ateliê normalmente
  }
  if (!dados.eventos.length || !MODOS_ATIVOS.includes(dados.modo)) return;
  // tira o #s= da barra: recarregar não repinta por cima do que a pessoa fizer
  history.replaceState(null, '', location.pathname + location.search);
  replay = { ...dados, eventos: linhaDoTempo(dados.eventos), i: 0, relogio: -600, ultimo: null };
  esconderConvite();
  mostrarRecado(dados.nome ? `«${dados.nome}» se pinta de novo.` : 'uma obra se pinta de novo.');
}

/** Aplica um evento da semente ao fluido, mapeado para a caixa atual. */
function aplicarEventoReplay(ev, cx) {
  const x = cx.x + ev.x * cx.w;
  const y = cx.y + ev.y * cx.h;
  if (ev.k === 'g') fluido.pingar(x, y, ev.r * cx.n, modo.densidade(ev.c));
  else if (ev.k === 'a') fluido.pingarAgua(x, y, ev.r * cx.n);
  else if (ev.k === 'i') replay.ultimo = { x, y, e: ev.e * cx.n };
  else if (ev.k === 'p' && replay.ultimo) {
    // refaz o traço entre os pontos gravados em sub-passos curtos (como o
    // input faz ao vivo), na direção do segmento
    const u = replay.ultimo;
    const dx = x - u.x;
    const dy = y - u.y;
    const d = Math.hypot(dx, dy);
    if (d > 0) {
      const passos = Math.max(1, Math.ceil(d / 8));
      for (let s = 1; s <= passos; s++) {
        fluido.mexer(u.x + (dx * s) / passos, u.y + (dy * s) / passos, dx / d, dy / d, ev.v * cx.n, u.e);
      }
    }
    replay.ultimo = { x, y, e: u.e };
  }
}

function avancarReplay(dt) {
  replay.relogio += dt * 1000;
  const cx = caixaDoReplay(replay.aspecto);
  const evs = replay.eventos;
  while (replay.i < evs.length && evs[replay.i].t <= replay.relogio) {
    aplicarEventoReplay(evs[replay.i++], cx);
  }
  if (replay.i >= evs.length) {
    // fim: a obra recebida vira a BASE da sua (remix) — se você pintar por
    // cima e guardar, a nova semente carrega as duas mãos.
    gravador.continuarDe(converterParaTela(replay.eventos, cx));
    const nome = replay.nome;
    replay = null;
    mostrarRecado(nome ? `«${nome}» — pintada no Suminagashi. agora, a sua.` : 'agora, a sua.');
  }
}

/** Converte eventos normalizados pela caixa do replay para a tela atual. */
function converterParaTela(eventos, cx) {
  const nTela = Math.min(cx.W, cx.H);
  const k = cx.n / nTela;
  return eventos.map((ev) => {
    const out = { ...ev, x: (cx.x + ev.x * cx.w) / cx.W, y: (cx.y + ev.y * cx.h) / cx.H };
    if (ev.r !== undefined) out.r = ev.r * k;
    if (ev.v !== undefined) out.v = ev.v * k;
    if (ev.e !== undefined) out.e = ev.e * k;
    return out;
  });
}

// Energia do gesto: telemetria leve da cadência da pintura, usada para o
// "retrato" que escolhe o haiku. Acumula a velocidade dos arrastos (px/s); ao
// guardar, vira sereno|vivo|agitado e zera. (Limiares calibráveis.)
let energiaSoma = 0;
let energiaN = 0;
let energiaPico = 0;
const ENERGIA_VIVO = 650; // px/s: acima disso (média) o gesto é "vivo"
const ENERGIA_AGITADO = 1700; // px/s: pico acima disso é "agitado"

function registrarEnergia(velPx) {
  if (velPx > 0) {
    energiaSoma += velPx;
    energiaN++;
    if (velPx > energiaPico) energiaPico = velPx;
  }
}

/** Classifica a energia acumulada do gesto em sereno|vivo|agitado. */
function energiaDaSessao() {
  const media = energiaN ? energiaSoma / energiaN : 0;
  if (energiaPico > ENERGIA_AGITADO || media > ENERGIA_AGITADO * 0.6) return 'agitado';
  if (media > ENERGIA_VIVO || gestosNoRitual > 8) return 'vivo';
  return 'sereno';
}

function zerarEnergia() {
  energiaSoma = energiaN = energiaPico = 0;
}

const LIMIAR_LUA = 12; // nº de estrelas (cosmos) a partir do qual o haiku pode pender p/ "lua"

/**
 * Pincel de luz do cosmos. O que faz depende da seleção:
 *  - cor (poeira): deposita luz colorida que ACUMULA; onde acumula além do
 *    limiar, uma estrela floresce (não se pinga estrela direto);
 *  - 'sopro': espalha a luz já pintada na direção do gesto;
 *  - 'vazio': apaga luz.
 * Reinicia o relógio do "assentar" (a luz recém-posta acomoda por ~1.4s).
 */
function pintarLuz(x, y, mx, my, velPx) {
  if (selecao === 'sopro') {
    if (velPx > 0) fluido.soprar(x, y, mx, my, SOPRO_RAIO, SOPRO_FORCA);
  } else if (selecao === 'vazio') {
    fluido.pingarAgua(x, y, VAZIO_RAIO);
  } else {
    const cor = hexParaRgb(corDoSwatch(selecao));
    const densidade = cor.map((c) => c * POEIRA_INTENSIDADE);
    fluido.poeira(x, y, POEIRA_RAIO, densidade);
    acumularPoeira(x, y, cor); // alimenta o florescer das estrelas
  }
  assentarAte = performance.now() + ASSENTAR_DURACAO;
}

// ---------------------------------------------------------------------------
// Loop de animação
// ---------------------------------------------------------------------------

function quadro(agora) {
  // Com o templo aberto OU no modo ukiyo-e (motor próprio, Canvas 2D), a água
  // "dorme": não simula nem renderiza. Mantém o loop vivo para retomar depois.
  if (galeriaAberta || modo.motor === 'ukiyoe') {
    quadroAnterior = agora;
    requestAnimationFrame(quadro);
    return;
  }

  input.processarPendentes();

  if (quadroAnterior !== null) {
    const dt = Math.min((agora - quadroAnterior) / 1000, DT_MAXIMO);

    // Uma semente se pintando: aplica os gestos cujo tempo já chegou. Usa o
    // tempo REAL (não o dt limitado da física): numa máquina lenta o replay
    // não vira câmera lenta. O teto evita um salto enorme após a aba dormir.
    if (replay) avancarReplay(Math.min((agora - quadroAnterior) / 1000, 0.25));

    // Ritual: após gestos suficientes + inatividade, a obra assenta.
    if (emRitual && !assentandoRitual && !guardando) {
      if (gestosNoRitual >= GESTOS_MINIMOS && agora - ultimaInteracao > INATIVIDADE_ASSENTAR) {
        if (reduzMovimento.matches) {
          concluirRitual();
        } else {
          assentandoRitual = true;
          inicioAssentRitual = agora;
          ondulacaoAlvo = 0; // a água começa a se aquietar
          recolherFerramentas();
        }
      }
    }
    if (assentandoRitual && agora - inicioAssentRitual >= DURACAO_ASSENTAMENTO) {
      assentandoRitual = false;
      concluirRitual();
    }

    if (idModo === 'agua') {
      // ÁGUA: roda a simulação de fluido (a água está sempre viva).
      ondulacaoAtual += (ondulacaoAlvo - ondulacaoAtual) * Math.min(1, dt * 3.5);
      fluido.passo(dt, reduzMovimento.matches ? 0 : ondulacaoAtual);
    } else if (!reduzMovimento.matches && agora < assentarAte) {
      // COSMOS: tela PARADA (sem solver). Só a luz recém-pintada "acomoda"
      // por ~1.4s após o gesto — uma difusão que decai e PARA.
      const restante = (assentarAte - agora) / ASSENTAR_DURACAO; // 1 → 0
      fluido.assentarLuz(ASSENTAR_FORCA * restante);
    }

    // Lavagem: decaimento suave até zerar a obra em DURACAO_LAVAR.
    if (inicioLavagem !== null) {
      const progresso = (agora - inicioLavagem) / DURACAO_LAVAR;
      if (progresso >= 1) {
        fluido.desbotar(1);
        inicioLavagem = null;
      } else {
        fluido.desbotar(1 - Math.pow(0.001, dt / (DURACAO_LAVAR / 1000)));
      }
    }
  }
  quadroAnterior = agora;

  // Sobe as estrelas acumuladas no quadro (semear um rastro adiciona
  // muitas; reenviar o buffer uma vez só evita custo quadrático).
  if (estrelasSujas) {
    fluido.definirEstrelas(estrelas);
    estrelasSujas = false;
  }

  // Estrelas cintilam (cosmos), exceto sob prefers-reduced-motion.
  fluido.exibir(agora / 1000, !reduzMovimento.matches);
  requestAnimationFrame(quadro);
}

/** Garante a grade de acúmulo do tamanho atual da tela (reconstrói se mudou). */
function garantirGradeBloom() {
  const cols = Math.max(1, Math.ceil(canvas.clientWidth / CELULA_BLOOM));
  const rows = Math.max(1, Math.ceil(canvas.clientHeight / CELULA_BLOOM));
  if (!bloomGrade || cols !== bloomCols || rows !== bloomRows) {
    bloomCols = cols;
    bloomRows = rows;
    bloomGrade = new Float32Array(cols * rows);
  }
}

/** Soma poeira na célula sob (x,y). Ao cruzar o limiar, uma estrela
 *  FLORESCE ali (consequência de acumular luz, não um clique) e a célula
 *  recua — concentrar mais luz acende outra. */
function acumularPoeira(x, y, cor) {
  garantirGradeBloom();
  const c = Math.min(bloomCols - 1, Math.max(0, Math.floor(x / CELULA_BLOOM)));
  const r = Math.min(bloomRows - 1, Math.max(0, Math.floor(y / CELULA_BLOOM)));
  const i = r * bloomCols + c;
  bloomGrade[i] += POEIRA_INTENSIDADE;
  if (bloomGrade[i] >= ESTRELA_LIMIAR) {
    bloomGrade[i] -= ESTRELA_LIMIAR * ESTRELA_RECUO;
    const jit = CELULA_BLOOM * 0.3;
    adicionarEstrela(
      (c + 0.5) * CELULA_BLOOM + entre(rng, -jit, jit),
      (r + 0.5) * CELULA_BLOOM + entre(rng, -jit, jit),
      cor
    );
  }
}

/** Faz nascer uma estrela em (x,y), herdando (e clareando) a cor da poeira
 *  local — um núcleo mais branco que o gás à volta. O upload à GPU é
 *  adiado para uma vez por quadro (ver o loop). */
function adicionarEstrela(x, y, corBase) {
  const cor = corBase.map((ch) => ch + (1 - ch) * 0.55); // clareia rumo ao branco
  estrelas.push({
    xn: x / canvas.clientWidth,
    yn: y / canvas.clientHeight,
    tam: entre(rng, ESTRELA_TAM[0], ESTRELA_TAM[1]),
    cor,
    brilho: entre(rng, ESTRELA_BRILHO[0], ESTRELA_BRILHO[1]),
    fase: rng() * Math.PI * 2,
  });
  estrelasSujas = true;
}

function limparEstrelas() {
  if (bloomGrade) bloomGrade.fill(0);
  if (estrelas.length === 0) return;
  estrelas = [];
  estrelasSujas = true;
}

function lavar() {
  // No ukiyo-e, "lavar" é limpar a estampa (papel em branco).
  if (modo.motor === 'ukiyoe') {
    if (ukiyoe) ukiyoe.limpar();
    ultimaInteracao = performance.now();
    clearTimeout(timerRecuo);
    timerRecuo = setTimeout(recolherFerramentas, RECUO_MS);
    return;
  }
  if (inicioLavagem !== null || replay) return;
  if (reduzMovimento.matches) fluido.desbotar(1);
  else inicioLavagem = performance.now();
  limparEstrelas();
  gravador.limpar(); // água limpa → a semente recomeça do zero
  // Lavar não conta como guardar nem zera a contagem do ritual; só rearma
  // o relógio de inatividade (senão a bacia recém-lavada assentaria vazia).
  ultimaInteracao = performance.now();
  clearTimeout(timerRecuo);
  timerRecuo = setTimeout(recolherFerramentas, RECUO_MS);
}

// ---------------------------------------------------------------------------
// A SEQUÊNCIA DE GUARDAR (o momento-assinatura)
// ---------------------------------------------------------------------------

const cenaGuardar = document.getElementById('cena-guardar');
const pergaminho = document.getElementById('pergaminho');
const pergaminhoImg = document.getElementById('pergaminho-img');
const hanko = document.getElementById('hanko');

/**
 * Coreografia de ~3–4s: assentar → selar (hanko vermelho) → enrolar em
 * pergaminho → recolher para a estante → água limpa. É o único momento
 * "alto" e o único vermelho do site. Com reduced-motion, colapsa para um
 * corte rápido com o selo aparecendo de relance.
 *
 * @param {boolean} ehFundacao - a primeira obra (vinda do ritual)
 */
async function guardar(ehFundacao = false) {
  if (guardando || obras === null || replay) return;
  guardando = true;
  recolherFerramentas();
  clearTimeout(timerRecuo);

  const reduz = reduzMovimento.matches;

  const ehUkiyoe = modo.motor === 'ukiyoe';

  // 1. Assentar: a água se aquieta (no ukiyo-e não há o que assentar).
  ondulacaoAlvo = 0;
  await dorme(reduz || ehUkiyoe ? 0 : GUARDAR_ASSENTAR);

  // Captura a obra. ÁGUA: a grade de tinta na resolução NATIVA. UKIYO-E: a
  // estampa do Canvas 2D (washi + cor + linha). Em ambos extraímos o "tom".
  let dataUrl;
  let pix;
  if (ehUkiyoe) {
    dataUrl = ukiyoe.capturar('image/jpeg', 0.92);
    pix = ukiyoe.capturarPixels(64);
  } else {
    const captura = fluido.capturar(larguraCaptura(), performance.now() / 1000, false);
    dataUrl = capturaParaDataUrl(captura);
    pix = { pixels: captura.pixels, w: captura.w, h: captura.h };
  }
  const tom = extrairTomFundacao(pix.pixels, pix.w, pix.h, hexParaRgb(modo.fundo));

  // 1.5 O site LÊ a obra (retrato) + a data e ESCOLHE um haiku clássico de
  // melhor clima — silenciosamente; ele é revelado ao aproximar da obra no
  // templo. A identidade da obra (criadaEm/semente) é fixada aqui para o haiku
  // e o batismo concordarem.
  const criadaEm = Date.now();
  const semente = sementeDaObra({ modo: idModo, calidez: tom.calidez, timestamp: criadaEm, estrelas: estrelas.length });
  const retrato = {
    temperatura: temperaturaDaCalidez(tom.calidez),
    energia: energiaDaSessao(),
    imagem: idModo === 'cosmos' && estrelas.length >= LIMIAR_LUA ? ['lua'] : [],
  };
  const haiku = selecionarHaiku(retrato, new Date(criadaEm), semente);
  zerarEnergia();

  // 2. Selar: o hanko desce e carimba.
  baterHanko();
  await dorme(reduz ? 140 : GUARDAR_SELAR);

  // 3 + 4. Enrolar em pergaminho e recolher até a aba (só com animação).
  if (!reduz) await enrolarPergaminho(dataUrl);

  // Registra a obra na estante (modo, batismo, haiku clássico escolhido).
  // A semente de replay (só a água grava gestos): copia os eventos agora, a
  // limpeza logo abaixo zera o gravador para a próxima obra.
  const gestos = ehUkiyoe ? [] : gravador.eventos.slice();
  const aspecto = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  await registrarObra(dataUrl, tom.calidez, ehFundacao, { criadaEm, semente, haiku, gestos, aspecto });
  registrarMetrica('guardou');
  gravador.limpar();

  // 5. Limpa (cada motor à sua maneira), cena escondida, volta ao ocioso.
  if (ehUkiyoe) ukiyoe.limpar();
  else {
    fluido.desbotar(1);
    limparEstrelas();
  }
  esconderCenaGuardar();
  ondulacaoAlvo = 1;
  guardando = false;
  recolherFerramentas();
}

function baterHanko() {
  cenaGuardar.hidden = false;
  pergaminho.style.opacity = '0'; // o pergaminho só aparece ao enrolar
  hanko.classList.remove('bater');
  void hanko.offsetWidth; // reinicia a animação
  hanko.classList.add('bater');
}

/** Enrola a obra de baixo para cima (clip-path) e a desliza até a aba. */
async function enrolarPergaminho(dataUrl) {
  pergaminhoImg.src = dataUrl;
  pergaminho.style.transition = 'none';
  pergaminho.style.transform = 'none';
  pergaminho.style.opacity = '1';
  pergaminho.style.clipPath = 'inset(0 0 0 0)';
  void pergaminho.offsetWidth; // aplica o estado inicial antes de animar

  // Enrolar: a faixa visível encolhe de baixo para cima.
  pergaminho.style.transition = `clip-path ${GUARDAR_ENROLAR}ms ease-in, transform ${GUARDAR_ENROLAR}ms ease-in`;
  pergaminho.style.clipPath = 'inset(0 0 100% 0)';
  pergaminho.style.transform = 'translateY(-6%) scaleY(0.92)';
  hanko.style.transition = `opacity ${GUARDAR_ENROLAR * 0.5}ms ease`;
  hanko.style.opacity = '0';
  await dorme(GUARDAR_ENROLAR);

  // Recolher: o que sobrou desliza até a aba da estante (canto direito).
  pergaminho.style.transition = `transform ${GUARDAR_RECOLHER}ms ease-in, opacity ${GUARDAR_RECOLHER}ms ease`;
  pergaminho.style.transform = 'translate(46vw, 0) scale(0.08)';
  pergaminho.style.opacity = '0';
  await dorme(GUARDAR_RECOLHER);
}

function esconderCenaGuardar() {
  cenaGuardar.hidden = true;
  hanko.classList.remove('bater');
  hanko.style.opacity = '';
  pergaminho.style.transition = 'none';
  pergaminho.style.transform = 'none';
  pergaminho.style.clipPath = 'none';
  pergaminho.style.opacity = '';
}

/** Pixels do capturar() → dataURL JPEG (linhas do WebGL vêm de baixo para
 *  cima; o eixo y é invertido ao desenhar no canvas 2D). */
function capturaParaDataUrl({ pixels, w, h }) {
  const tela = document.createElement('canvas');
  tela.width = w;
  tela.height = h;
  const ctx = tela.getContext('2d');
  const imagem = ctx.createImageData(w, h);
  for (let linha = 0; linha < h; linha++) {
    const origem = (h - 1 - linha) * w * 4;
    imagem.data.set(pixels.subarray(origem, origem + w * 4), linha * w * 4);
  }
  ctx.putImageData(imagem, 0, 0);
  return tela.toDataURL('image/jpeg', 0.92);
}

/** Lado maior da captura: a resolução nativa da grade de tinta, sem passar
 *  do alvo de export (não adianta guardar além do que vira arquivo). */
function larguraCaptura() {
  return Math.min(fluido.dimensoesTinta()[0], LARGURA_EXPORT);
}

/**
 * Registra a obra: metadados leves no localStorage, imagem (grande) no
 * IndexedDB. Se o banco falhar, embute a imagem na própria obra como
 * fallback (vale ao menos na sessão).
 */
async function registrarObra(dataUrl, calidez, ehFundacao, extras = {}) {
  const criadaEm = extras.criadaEm || Date.now();
  const id = 'o' + criadaEm.toString(36);
  // Batismo LOCAL e DETERMINÍSTICO: o nome (e o haiku-combinatório) vêm de um
  // hash da própria obra (modo + tom + hora + nº de estrelas), pelo léxico do
  // modo. Mesma obra → mesmo nome. Nada de rede/IA. (A semente é a mesma usada
  // para escolher o haiku clássico, fixada no guardar.)
  const semente =
    extras.semente != null
      ? extras.semente
      : sementeDaObra({ modo: idModo, calidez, timestamp: criadaEm, estrelas: estrelas.length });
  const data = new Date(criadaEm);
  const obra = {
    id,
    modo: idModo, // 'agua' | 'cosmos'
    nome: gerarNome(modo, data, calidez, semente),
    haiku: gerarHaiku(modo, data, calidez, semente),
    criadaEm,
    ehFundacao,
  };
  // Haiku CLÁSSICO escolhido (revelado no foco da galeria) — campos próprios,
  // sem colidir com o `haiku` combinatório do batismo. jpLinhas = 3 versos
  // (para renderizar em colunas limpas).
  const hk = extras.haiku;
  if (hk) {
    obra.haikuId = hk.id;
    obra.haikuJp = hk.jp;
    obra.haikuJpLinhas = hk.jpLinhas;
    obra.haikuRomaji = hk.romaji;
    obra.haikuPt = hk.pt;
    obra.haikuAutor = hk.autor;
  }
  // Semente de replay: os gestos empacotados num código compacto (poucos KB),
  // guardado no IndexedDB ao lado da imagem.
  let codigoSemente = null;
  if (extras.gestos && extras.gestos.length) {
    try {
      codigoSemente = await codificarSemente({
        modo: idModo,
        nome: obra.nome,
        aspecto: extras.aspecto || 1,
        eventos: extras.gestos,
      });
    } catch {
      codigoSemente = null; // sem semente, a obra segue normal
    }
  }
  obra.temSemente = !!codigoSemente;
  try {
    await idbGravar(id, dataUrl);
    if (codigoSemente) await idbGravar(id + '#semente', codigoSemente);
  } catch {
    obra.imagem = dataUrl; // fallback: embutida (sem IndexedDB)
    if (codigoSemente) obra.semente = codigoSemente;
  }
  obras.push(obra);
  salvarEstante();
}

/** O código da semente de uma obra (ou null, se ela não tem gestos gravados). */
async function obterSemente(obra) {
  if (obra.semente) return obra.semente;
  if (!obra.temSemente) return null;
  try {
    return await idbLer(obra.id + '#semente');
  } catch {
    return null;
  }
}

/** Recupera a imagem de uma obra: embutida (obras antigas/fallback) ou
 *  do IndexedDB. */
async function obterImagem(obra) {
  if (obra.imagem) return obra.imagem;
  if (obra.miniatura) return obra.miniatura; // compat: nome do campo antigo
  try {
    return await idbLer(obra.id);
  } catch {
    return null;
  }
}

/** Persiste a estante, com folga para a cota do localStorage: se faltar
 *  espaço, descarta a obra mais antiga que NÃO seja a fundação (ela é
 *  permanente) e tenta de novo. */
function salvarEstante() {
  try {
    localStorage.setItem(CHAVE_ESTANTE, JSON.stringify(obras));
  } catch {
    const i = obras.findIndex((o) => !o.ehFundacao);
    if (i >= 0) {
      const [removida] = obras.splice(i, 1);
      idbApagar(removida.id); // não deixa a imagem órfã no banco
      idbApagar(removida.id + '#semente'); // e a semente de replay
      salvarEstante();
    }
    // Se só a fundação resta e ainda não cabe, desiste em silêncio: a
    // sessão segue funcionando, só não persiste.
  }
}

// ---------------------------------------------------------------------------
// Ritual de entrada (primeira visita)
// ---------------------------------------------------------------------------

const convite = document.getElementById('convite');
let conviteEscondido = false;

function esconderConvite() {
  if (conviteEscondido) return;
  conviteEscondido = true;
  convite.classList.add('escondida');
  document.getElementById('aviso-metricas').hidden = true;
}

/** Um recado breve no lugar do convite (ex.: o replay de uma semente). Some
 *  no próximo toque, como a dica da primeira visita. */
function mostrarRecado(texto) {
  convite.textContent = texto;
  conviteEscondido = false;
  convite.classList.remove('escondida');
}

/**
 * A água assentou: a sala ganha alma. Extrai o tom da fundação (camada 2
 * da luz), e a obra segue o fluxo de guardar (vira o 1º pergaminho). Se a
 * pintura for tímida demais, não força nada — a sala fica neutra e a
 * próxima visita oferece o ritual de novo.
 */
async function concluirRitual() {
  const captura = fluido.capturar(64);
  const tom = extrairTomFundacao(captura.pixels, captura.w, captura.h, hexParaRgb(modo.fundo));
  if (tom.forca < 0.05) {
    emRitual = false;
    ondulacaoAlvo = 1;
    return;
  }

  emRitual = false;
  tomFundacao = tom;
  gravarArmazenado(CHAVE_FUNDACAO, tomFundacao);
  atualizarAtmosfera(); // a sala ganha alma (transição suave do overlay)

  // A obra segue para guardar como a fundação (primeira da estante).
  await guardar(true);

  // "esta sala é sua." — breve, discreto, some sozinho.
  const aviso = document.getElementById('aviso');
  aviso.hidden = false;
  requestAnimationFrame(() => aviso.classList.add('visivel'));
  setTimeout(() => {
    aviso.classList.remove('visivel');
    setTimeout(() => (aviso.hidden = true), 1400);
  }, 4000);
}

// ---------------------------------------------------------------------------
// Paleta (gotas) com long-press para cor personalizada
// ---------------------------------------------------------------------------

const editorCor = document.getElementById('editor-cor');
const entradaCor = document.getElementById('entrada-cor');
const botaoRestaurar = document.getElementById('restaurar-cor');
let indiceEmEdicao = null;

function montarPaleta() {
  const barra = document.getElementById('paleta');
  barra.textContent = '';

  modo.paleta.forEach((tinta, indice) => {
    const botao = document.createElement('button');
    botao.className = 'cor';
    botao.dataset.indice = indice;
    botao.style.setProperty('--cor', corDoSwatch(indice));
    botao.setAttribute('aria-label', `${tinta.nome}`);
    botao.title = tinta.nome;
    if (coresPersonalizadas[chaveCor(indice)]) botao.classList.add('personalizada');
    if (selecao === indice) botao.classList.add('ativa');

    // Long-press (tempo, ~450ms) abre o editor; toque curto seleciona.
    let timerLong = null;
    let foiLong = false;
    botao.addEventListener('pointerdown', () => {
      foiLong = false;
      timerLong = setTimeout(() => {
        foiLong = true;
        abrirEditorCor(indice, botao);
      }, DURACAO_LONGPRESS);
    });
    const cancelar = () => clearTimeout(timerLong);
    botao.addEventListener('pointerleave', cancelar);
    botao.addEventListener('pointercancel', cancelar);
    botao.addEventListener('pointerup', cancelar);
    botao.addEventListener('click', () => {
      if (!foiLong) selecionar(indice);
    });

    barra.appendChild(botao);
  });

  // Pincéis especiais do modo (água/vazio diluem; estrelas espalha luz).
  // São derivados do modo, não personalizáveis. Cada um mostra um símbolo.
  modo.pinceis.forEach((p) => {
    const botao = document.createElement('button');
    botao.className = 'cor pincel';
    botao.dataset.pincel = p.id;
    botao.style.setProperty('--cor', p.id === 'estrelas' ? '#cdd8ff' : modo.fundo);
    botao.textContent = p.simbolo || '';
    botao.setAttribute('aria-label', p.nome);
    botao.title = p.nome;
    if (selecao === p.id) botao.classList.add('ativa');
    botao.addEventListener('click', () => selecionar(p.id));
    barra.appendChild(botao);
  });
}

function selecionar(nova) {
  selecao = nova;
  document.querySelectorAll('#paleta .cor').forEach((b) => {
    const dele = b.dataset.pincel || Number(b.dataset.indice);
    b.classList.toggle('ativa', dele === selecao);
  });
  if (modo.motor === 'ukiyoe') aplicarPincelUkiyoe();
}

function abrirEditorCor(indice, ancora) {
  indiceEmEdicao = indice;
  entradaCor.value = corDoSwatch(indice);
  botaoRestaurar.hidden = !coresPersonalizadas[chaveCor(indice)];
  const r = ancora.getBoundingClientRect();
  editorCor.hidden = false;
  const largura = editorCor.offsetWidth;
  editorCor.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - largura / 2, innerWidth - largura - 8))}px`;
  editorCor.style.top = `${r.top - editorCor.offsetHeight - 10}px`;
}

function fecharEditorCor() {
  editorCor.hidden = true;
  indiceEmEdicao = null;
}

entradaCor.addEventListener('input', () => {
  if (indiceEmEdicao === null) return;
  coresPersonalizadas[chaveCor(indiceEmEdicao)] = entradaCor.value;
  gravarArmazenado(CHAVE_PALETA, coresPersonalizadas);
  montarPaleta();
});

botaoRestaurar.addEventListener('click', () => {
  if (indiceEmEdicao === null) return;
  delete coresPersonalizadas[chaveCor(indiceEmEdicao)];
  gravarArmazenado(
    CHAVE_PALETA,
    Object.keys(coresPersonalizadas).length ? coresPersonalizadas : null
  );
  montarPaleta();
  fecharEditorCor();
});

window.addEventListener('pointerdown', (e) => {
  if (!editorCor.hidden && !editorCor.contains(e.target)) fecharEditorCor();
});

// ---------------------------------------------------------------------------
// Estante (tokonoma) — exposição de UMA obra por vez
// ---------------------------------------------------------------------------

const estante = document.getElementById('estante');
const obraImg = document.getElementById('obra-img');
const obraNome = document.getElementById('obra-nome');
const obraHaiku = document.getElementById('obra-haiku');
const obraMeta = document.getElementById('obra-meta');
const figura = document.getElementById('obra-foco');
const estanteVazia = document.getElementById('estante-vazia');
const botaoApagar = document.getElementById('apagar-obra');
const botaoExportar = document.getElementById('exportar-obra');
let confirmandoApagar = false;

function abrirEstante() {
  estanteAberta = true;
  recolherFerramentas();
  focoEstante = obras.length - 1; // a obra mais recente
  estante.hidden = false;
  renderEstante();
}

function fecharEstante() {
  estanteAberta = false;
  estante.hidden = true;
}

async function renderEstante() {
  const vazia = obras.length === 0;
  estanteVazia.hidden = !vazia;
  figura.style.display = vazia ? 'none' : '';
  document.querySelectorAll('.navegar').forEach((b) => (b.style.display = vazia ? 'none' : ''));
  if (vazia) return;

  focoEstante = Math.max(0, Math.min(focoEstante, obras.length - 1));
  const obra = obras[focoEstante];
  obterImagem(obra).then((src) => {
    // Só aplica se ainda estamos nesta obra (navegação rápida).
    if (obras[focoEstante] === obra && src) obraImg.src = src;
  });
  obraNome.textContent = obra.nome;
  // Haiku (se houver — obras anteriores à v4 não têm).
  obraHaiku.innerHTML = obra.haiku ? obra.haiku.join('<br>') : '';
  obraHaiku.hidden = !obra.haiku;
  // Metadados: modo + hora; a fundação ganha a marca 元 ("origem").
  const selo = obra.modo === 'cosmos' ? '✦' : '水';
  obraMeta.innerHTML = `${selo} · ${horaFormatada(obra.criadaEm)}${
    obra.ehFundacao ? ' <span class="origem" title="a fundação desta sala">元</span>' : ''
  }`;

  // A fundação é permanente: não pode ser apagada.
  botaoApagar.disabled = obra.ehFundacao;
  botaoApagar.textContent = 'apagar';
  confirmandoApagar = false;
  botaoExportar.disabled = false;
  botaoExportar.textContent = 'exportar';
}

function navegar(passo) {
  if (obras.length === 0) return;
  focoEstante = (focoEstante + passo + obras.length) % obras.length;
  // Transição curta de troca (respeitando reduced-motion via CSS).
  figura.querySelector('#moldura').style.opacity = '0.2';
  setTimeout(() => {
    renderEstante();
    figura.querySelector('#moldura').style.opacity = '1';
  }, reduzMovimento.matches ? 0 : 160);
}

// A aba da estante agora abre O TEMPLO (galeria 3D), não mais a estante 2D.
document.getElementById('aba-estante').addEventListener('click', abrirGaleria);
document.getElementById('fechar-estante').addEventListener('click', fecharEstante);
document.querySelector('.navegar.anterior').addEventListener('click', () => navegar(-1));
document.querySelector('.navegar.proxima').addEventListener('click', () => navegar(1));

// ---------------------------------------------------------------------------
// O Templo (galeria 3D) — abre a partir da aba; integra o ateliê e a coleção
// ---------------------------------------------------------------------------

const canvasGaleria = document.getElementById('galeria-canvas');
const galeriaUI = document.getElementById('galeria-ui');
const rotuloObra = document.getElementById('rotulo-obra');
const rotuloNome = document.getElementById('rotulo-nome');
const rotuloHaiku = document.getElementById('rotulo-haiku');
const galeriaVazia = document.getElementById('galeria-vazia');
const focoObraEl = document.getElementById('foco-obra');
const focoPoemaJa = document.getElementById('foco-poema-ja');
const focoPoemaPt = document.getElementById('foco-poema-pt');
const focoAutor = document.getElementById('foco-autor');

// --- O jardim: as atividades (karesansui, ensō) -----------------------------
// A areia rastelada e o papel do ensō ficam salvos (IndexedDB, chave
// "jardim:<id>"): voltar ao jardim é reencontrar o que você deixou.
const atividadeUI = document.getElementById('atividade-ui');
const atividadeKanji = document.getElementById('atividade-kanji');
const atividadeNome = document.getElementById('atividade-nome');
const atividadeDica = document.getElementById('atividade-dica');
const botaoRefazerAtividade = document.getElementById('atividade-refazer');
let atividadeMostrada = null;
const salvarSuperficieTimers = {};

/** Restaura o que estava salvo no jardim e passa a salvar a cada traço. */
function prepararJardim() {
  for (const sup of Object.values(galeria.superficies)) {
    idbLer('jardim:' + sup.id)
      .then((dataUrl) => dataUrl && sup.motor.carregar(dataUrl))
      .then((ok) => ok && (sup.textura.needsUpdate = true))
      .catch(() => {});
  }
  galeria.aoAlterarSuperficie = salvarSuperficie;
}

/** Salva uma superfície (com um respiro: vários traços seguidos = 1 escrita). */
function salvarSuperficie(id) {
  clearTimeout(salvarSuperficieTimers[id]);
  salvarSuperficieTimers[id] = setTimeout(() => {
    const sup = galeria.superficies[id];
    idbGravar('jardim:' + id, sup.motor.exportar()).catch(() => {});
  }, 400);
}

botaoRefazerAtividade.addEventListener('click', () => {
  const id = navGaleria && navGaleria.atividadeAtual();
  if (!id) return;
  const sup = galeria.superficies[id];
  sup.motor.refazer(); // alisar a areia / uma folha nova
  sup.textura.needsUpdate = true;
  salvarSuperficie(id);
});
document.getElementById('atividade-sair').addEventListener('click', () => {
  if (navGaleria) navGaleria.sairAtividade();
});

/** Mostra/esconde a camada da atividade conforme a navegação. */
function atualizarAtividadeUI() {
  const id = navGaleria.atividadeAtual();
  if (id === atividadeMostrada) return;
  atividadeMostrada = id;
  if (!id) {
    atividadeUI.hidden = true;
    return;
  }
  const sup = galeria.superficies[id];
  atividadeKanji.textContent = sup.titulo;
  atividadeNome.textContent = sup.nome;
  atividadeDica.textContent = sup.dica;
  botaoRefazerAtividade.textContent = sup.rotuloRefazer;
  montarFerramentas(sup);
  atividadeUI.hidden = false;
}

/** A barra de ferramentas da técnica (se o motor tiver ferramentas). */
const atividadeFerramentas = document.getElementById('atividade-ferramentas');
function montarFerramentas(sup) {
  const lista = sup.motor.ferramentas;
  atividadeFerramentas.replaceChildren();
  atividadeFerramentas.hidden = !lista;
  if (!lista) return;
  const marcar = () => {
    for (const b of atividadeFerramentas.children) {
      b.setAttribute('aria-pressed', String(b.dataset.id === sup.motor.ferramenta));
    }
    const f = lista.find((x) => x.id === sup.motor.ferramenta);
    atividadeDica.textContent = (f && f.dica) || sup.dica;
  };
  for (const f of lista) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = f.id;
    b.textContent = f.nome;
    b.addEventListener('click', () => {
      sup.motor.ferramenta = f.id;
      marcar();
    });
    atividadeFerramentas.append(b);
  }
  marcar();
}
const focoAcoes = document.getElementById('foco-acoes');
const botaoBaixarFoco = document.getElementById('foco-baixar');
const botaoApagarFoco = document.getElementById('foco-apagar');
const botaoPergaminhoFoco = document.getElementById('foco-pergaminho');
const botaoSementeFoco = document.getElementById('foco-semente');

/**
 * O haiku de uma obra, pronto para exibir: { ja:[versos], pt:[versos],
 * autor }. Obra com haiku CLÁSSICO → os 3 versos (da obra, ou buscados pelo id
 * na coleção, para obras anteriores aos versos). Obra antiga sem clássico → o
 * poema bilíngue gerado (sem autor).
 */
function poemaDaObra(o) {
  if (o.haikuId || o.haikuJp) {
    const clas = o.haikuId ? HAIKUS.find((h) => h.id === o.haikuId) : null;
    const ja = o.haikuJpLinhas || (clas && clas.jpLinhas) || [o.haikuJp];
    const pt = (o.haikuPt || (clas && clas.pt) || '').split(' / ').filter(Boolean);
    return { ja, pt, autor: o.haikuAutor || (clas && clas.autor) || '' };
  }
  const poema = gerarPoema(MODOS[o.modo] || MODOS.agua, hash(o.id));
  return { ja: poema.ja, pt: poema.pt, autor: '' };
}

let galeria = null; // instância Three.js (criada sob demanda)
let navGaleria = null;
let galeriaAberta = false;
let loopGaleria = null;
let anteriorGaleria = null;
let focoIdAtual = null; // id da obra focada (evita recompor o poema todo quadro)
let confirmandoApagarFoco = false; // "apagar" pede confirmação (dois toques)
// Qualidade adaptativa: monitora o FPS REAL por janela e baixa a qualidade
// (DPR, sombra) se o quadro pesar. Só desce na sessão; reabrir o templo
// restaura o nível cheio.
let nivelQualidade = 0;
let janelaInicio = null;
let janelaQuadros = 0;

/** Abre o templo: carrega o Three.js sob demanda (o ateliê segue leve),
 *  monta a cena uma vez, pendura as obras da coleção e pausa a água. */
async function abrirGaleria() {
  if (galeriaAberta) return;
  recolherFerramentas();
  estanteAberta = true; // bloqueia gestos de pintura no ateliê
  galeriaAberta = true;

  // Three.js só entra em cena aqui (import dinâmico): o ateliê nunca o carrega.
  const mod = await import('./galeria.js');
  if (!galeria) {
    galeria = mod.criarGaleria(canvasGaleria);
    navGaleria = mod.instalarNavegacao(canvasGaleria, galeria, reduzMovimento.matches);
    prepararJardim();
  }

  await repovoarTemplo();

  canvasGaleria.hidden = false;
  galeriaUI.hidden = false;
  // Restaura a qualidade cheia a cada abertura (a queda é só da sessão).
  nivelQualidade = 0;
  janelaInicio = null;
  janelaQuadros = 0;
  galeria.definirQualidade(0);
  galeria.redimensionar();
  anteriorGaleria = null;
  loopGaleria = requestAnimationFrame(quadroGaleria);
  mostrarDicaTeclas();
}

// No computador anda-se com WASD: a dica aparece ao entrar no templo e some
// no primeiro passo (ou sozinha, depois de um tempo).
const dicaTeclas = document.getElementById('dica-teclas');
const temTeclado = matchMedia('(hover: hover) and (pointer: fine)').matches;
let timerDica = null;
function esconderDicaTeclas() {
  if (dicaTeclas.hidden || dicaTeclas.classList.contains('sumindo')) return;
  dicaTeclas.classList.add('sumindo');
  clearTimeout(timerDica);
  timerDica = setTimeout(() => (dicaTeclas.hidden = true), 1300);
}
function mostrarDicaTeclas() {
  if (!temTeclado) return;
  clearTimeout(timerDica);
  dicaTeclas.classList.remove('sumindo');
  dicaTeclas.hidden = false;
  timerDica = setTimeout(esconderDicaTeclas, 9000);
}
window.addEventListener('keydown', (e) => {
  if (galeriaAberta && /^(Key[WASD]|Arrow)/.test(e.code)) esconderDicaTeclas();
});

/** Carrega as imagens (do IndexedDB) e (re)pendura a coleção no templo.
 *  Chamada ao abrir e após apagar uma obra. */
async function repovoarTemplo() {
  const lista = await Promise.all(
    obras.map(async (o) => ({
      id: o.id,
      modo: o.modo, // 'agua' | 'cosmos' — define o léxico do poema da galeria
      nome: o.nome,
      haiku: o.haiku,
      ehFundacao: o.ehFundacao,
      imagem: await obterImagem(o),
      // Haiku clássico escolhido — revelado no foco (japonês em colunas + PT).
      haikuId: o.haikuId,
      haikuJp: o.haikuJp,
      haikuJpLinhas: o.haikuJpLinhas,
      haikuPt: o.haikuPt,
      haikuAutor: o.haikuAutor,
      temSemente: !!(o.temSemente || o.semente), // há gestos p/ o replay?
    }))
  );
  await galeria.pendurarObras(lista);
  galeriaVazia.hidden = obras.length > 0;
}

function fecharGaleria() {
  if (!galeriaAberta) return;
  galeriaAberta = false;
  estanteAberta = false;
  if (loopGaleria) cancelAnimationFrame(loopGaleria);
  if (navGaleria) {
    navGaleria.sairFoco();
    navGaleria.sairAtividade();
  }
  atividadeUI.hidden = true;
  atividadeMostrada = null;
  dicaTeclas.hidden = true;
  focoIdAtual = null;
  focoObraEl.classList.remove('visivel');
  focoObraEl.hidden = true;
  canvasGaleria.hidden = true;
  galeriaUI.hidden = true;
  rotuloObra.classList.remove('visivel');
  // A água volta a ser renderizada (o loop do ateliê retoma sozinho).
}

function quadroGaleria(t) {
  const dt = anteriorGaleria === null ? 0 : Math.min((t - anteriorGaleria) / 1000, 1 / 30);
  anteriorGaleria = t;

  // Monitor de FPS REAL (tempo de parede, não o dt limitado): se uma janela
  // de ~1,2s ficar abaixo de 48fps, baixa um nível de qualidade.
  if (janelaInicio === null) janelaInicio = t;
  janelaQuadros++;
  const decorrido = t - janelaInicio;
  if (decorrido >= 1200) {
    const fps = (janelaQuadros * 1000) / decorrido;
    if (fps < 48 && nivelQualidade < 3) galeria.definirQualidade(++nivelQualidade);
    janelaInicio = t;
    janelaQuadros = 0;
  }

  navGaleria.atualizar(dt);
  galeria.atualizarLuz(agoraParaLuz(), dt); // mesma hora do ateliê (?hora)
  galeria.render();
  atualizarAtividadeUI(); // pintando no jardim? (karesansui / ensō)

  // Em FOCO (obra clicada): mostra o poema japonês + a janelinha de tradução
  // logo abaixo do quadro; esconde o rótulo flutuante.
  const obraFoco = navGaleria.focoAtual();
  if (obraFoco) {
    if (focoIdAtual !== obraFoco.id) {
      focoIdAtual = obraFoco.id;
      // O haiku da obra (japonês em colunas + tradução + autor).
      const poema = poemaDaObra(obraFoco);
      focoPoemaJa.textContent = '';
      poema.ja.forEach((l, i) => {
        if (i) focoPoemaJa.appendChild(document.createElement('br'));
        focoPoemaJa.appendChild(document.createTextNode(l));
      });
      focoPoemaPt.textContent = '';
      poema.pt.forEach((l, i) => {
        if (i) focoPoemaPt.appendChild(document.createElement('br'));
        focoPoemaPt.appendChild(document.createTextNode(l));
      });
      focoAutor.textContent = poema.autor ? '— ' + poema.autor : '';
      // Semente só existe para obras com gestos gravados (as novas).
      botaoSementeFoco.hidden = !obraFoco.temSemente;
      botaoSementeFoco.textContent = 'semente';
      // A fundação (元) é permanente: esconde "apagar". Reset do confirmar.
      botaoApagarFoco.hidden = !!obraFoco.ehFundacao;
      confirmandoApagarFoco = false;
      botaoApagarFoco.textContent = 'apagar';
    }
    focoObraEl.hidden = false;
    focoObraEl.classList.add('visivel');
    rotuloObra.classList.remove('visivel');
  } else {
    if (focoIdAtual !== null) {
      focoIdAtual = null;
      confirmandoApagarFoco = false;
      botaoApagarFoco.textContent = 'apagar';
      focoObraEl.classList.remove('visivel');
      focoObraEl.hidden = true;
    }
    // Rótulo: nome + haiku da obra em foco de proximidade (perto + olhando).
    const foco = !navGaleria.atividadeAtual() && galeria.obraEmFoco();
    if (foco) {
      rotuloNome.textContent = (foco.ehFundacao ? '元 ' : '') + foco.nome;
      rotuloHaiku.innerHTML = foco.haiku ? foco.haiku.join('<br>') : '';
      rotuloObra.hidden = false;
      rotuloObra.classList.add('visivel');
    } else {
      rotuloObra.classList.remove('visivel');
    }
  }

  loopGaleria = requestAnimationFrame(quadroGaleria);
}

document.getElementById('voltar-atelie').addEventListener('click', fecharGaleria);
// Afastar do quadro (✕ da janelinha): sai do foco, volta a caminhar.
document.getElementById('foco-fechar').addEventListener('click', () => {
  if (navGaleria) navGaleria.sairFoco();
});

// Baixar a obra em foco (PNG 4K) — mesma rotina da estante 2D.
botaoBaixarFoco.addEventListener('click', () => {
  const f = navGaleria && navGaleria.focoAtual();
  if (!f) return;
  const obra = obras.find((o) => o.id === f.id);
  if (obra) exportarImagem(obra, botaoBaixarFoco, 'baixar');
});

// --- A obra sai do jogo (IDEIA v2, §4) -------------------------------------

/** No celular (toque), usa a folha de compartilhar nativa; no desktop, baixa. */
const ehToque = () => window.matchMedia('(pointer: coarse)').matches;

function obraDoFoco() {
  const f = navGaleria && navGaleria.focoAtual();
  return f ? obras.find((o) => o.id === f.id) : null;
}

// Pergaminho: PNG alto com pintura + nome + haiku + hanko + "pintado no
// Suminagashi" — pronto para postar.
botaoPergaminhoFoco.addEventListener('click', async () => {
  const obra = obraDoFoco();
  if (!obra) return;
  const imagem = await obterImagem(obra);
  if (!imagem) return;
  botaoPergaminhoFoco.textContent = 'compondo…';
  try {
    const poema = poemaDaObra(obra);
    const blob = await comporPergaminho({ imagem, nome: obra.nome, data: new Date(obra.criadaEm), ...poema });
    const arquivo = nomeDeArquivo(obra, 'png').replace(/\.png$/, '-pergaminho.png');
    const file = new File([blob], arquivo, { type: 'image/png' });
    let compartilhou = false;
    if (ehToque() && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: obra.nome });
        compartilhou = true;
      } catch {
        /* cancelou a folha: cai no download */
      }
    }
    if (!compartilhou) baixarArquivo(URL.createObjectURL(blob), arquivo, true);
    registrarMetrica('compartilhou_pergaminho');
  } finally {
    setTimeout(() => (botaoPergaminhoFoco.textContent = 'pergaminho'), 900);
  }
});

// Semente: um link que faz a obra se pintar de novo em qualquer navegador.
botaoSementeFoco.addEventListener('click', async () => {
  const obra = obraDoFoco();
  if (!obra) return;
  const codigo = await obterSemente(obra);
  if (!codigo) return;
  const link = `${location.origin}${location.pathname}#s=${codigo}`;
  let ok = false;
  if (ehToque() && navigator.share) {
    try {
      await navigator.share({ title: obra.nome, text: `«${obra.nome}» — veja se pintar de novo.`, url: link });
      ok = true;
    } catch {
      /* cancelou: tenta copiar */
    }
  }
  if (!ok) {
    try {
      await navigator.clipboard.writeText(link);
      botaoSementeFoco.textContent = 'link copiado';
      ok = true;
    } catch {
      window.prompt('copie o link da semente:', link); // sem clipboard (http)
      ok = true;
    }
  }
  if (ok) registrarMetrica('compartilhou_semente');
  setTimeout(() => (botaoSementeFoco.textContent = 'semente'), 1600);
});

// Apagar a obra em foco: dois toques (clique → "confirmar?" → confirma). A
// fundação não chega aqui (o botão fica escondido). Após apagar, sai do foco
// e repovoa o templo; se esvaziar, mostra o aviso.
botaoApagarFoco.addEventListener('click', async () => {
  const f = navGaleria && navGaleria.focoAtual();
  if (!f || f.ehFundacao) return;
  if (!confirmandoApagarFoco) {
    confirmandoApagarFoco = true;
    botaoApagarFoco.textContent = 'confirmar?';
    return;
  }
  confirmandoApagarFoco = false;
  botaoApagarFoco.textContent = 'apagar';
  const i = obras.findIndex((o) => o.id === f.id);
  if (i >= 0) {
    const [removida] = obras.splice(i, 1);
    idbApagar(removida.id); // libera a imagem do banco (best-effort)
    idbApagar(removida.id + '#semente'); // e a semente de replay
    salvarEstante();
  }
  navGaleria.sairFoco();
  await repovoarTemplo();
});

// Teclado: setas navegam, Esc fecha.
window.addEventListener('keydown', (e) => {
  // No templo (3D): Esc primeiro sai do foco; sem foco, volta ao ateliê.
  if (galeriaAberta) {
    if (e.key === 'Escape') {
      if (navGaleria && navGaleria.atividadeAtual()) navGaleria.sairAtividade();
      else if (navGaleria && navGaleria.focoAtual()) navGaleria.sairFoco();
      else fecharGaleria();
    }
    return;
  }
  if (!estanteAberta) return;
  if (e.key === 'ArrowLeft') navegar(-1);
  else if (e.key === 'ArrowRight') navegar(1);
  else if (e.key === 'Escape') fecharEstante();
});

// Swipe horizontal (mobile) para trocar de obra.
let swipeX = null;
estante.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button') || e.target.closest('#acoes-obra')) return;
  swipeX = e.clientX;
});
estante.addEventListener('pointerup', (e) => {
  if (swipeX === null) return;
  const dx = e.clientX - swipeX;
  if (Math.abs(dx) > 60) navegar(dx < 0 ? 1 : -1);
  swipeX = null;
});

// Renomear: torna o nome editável; salva ao sair/Enter.
document.getElementById('renomear-obra').addEventListener('click', () => {
  if (obras.length === 0) return;
  obraNome.classList.add('editavel');
  obraNome.contentEditable = 'true';
  obraNome.focus();
  // Seleciona o texto inteiro para troca rápida.
  const sel = getSelection();
  sel.removeAllRanges();
  const r = document.createRange();
  r.selectNodeContents(obraNome);
  sel.addRange(r);
});

function salvarNome() {
  if (!obraNome.isContentEditable) return;
  obraNome.contentEditable = 'false';
  obraNome.classList.remove('editavel');
  const nome = obraNome.textContent.trim();
  if (nome) {
    obras[focoEstante].nome = nome;
    salvarEstante();
  } else {
    obraNome.textContent = obras[focoEstante].nome;
  }
}

obraNome.addEventListener('blur', salvarNome);
obraNome.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    obraNome.blur();
  }
});

// Apagar: dois toques (clique → "confirmar?" → confirma). A fundação não
// pode ser apagada (botão desabilitado em renderEstante).
botaoApagar.addEventListener('click', () => {
  if (botaoApagar.disabled) return;
  if (!confirmandoApagar) {
    confirmandoApagar = true;
    botaoApagar.textContent = 'confirmar?';
    return;
  }
  const [removida] = obras.splice(focoEstante, 1);
  idbApagar(removida.id); // libera a imagem do banco (best-effort)
  idbApagar(removida.id + '#semente'); // e a semente de replay
  salvarEstante();
  if (obras.length === 0) fecharEstante();
  else {
    focoEstante = Math.max(0, focoEstante - 1);
    renderEstante();
  }
});

botaoExportar.addEventListener('click', () => exportarImagem(obras[focoEstante], botaoExportar, 'exportar'));

/**
 * Baixa uma obra como PNG. A imagem é a que foi capturada ao guardar
 * (a simulação não guarda estado por obra, então é esta a resolução
 * disponível). Desenha o JPEG armazenado num canvas e exporta PNG —
 * o formato que se espera para salvar arte. Compartilhada pela estante 2D
 * e pelo foco da galeria 3D (cada um passa seu próprio botão/rótulo).
 */
async function exportarImagem(obra, botao, rotulo) {
  if (!obra) return;
  const fonte = await obterImagem(obra);
  if (!fonte) return;

  botao.textContent = 'gerando 4K…';
  try {
    const img = await carregarImagem(fonte);
    // Exporta na PROPORÇÃO DA TELA, não na da janela do navegador. A obra é
    // capturada no formato da janela (mais larga e baixa que o monitor por
    // causa da barra de abas), então, como wallpaper, o sistema operacional
    // teria de esticar/recortar — era isso que mexia na escala e na
    // qualidade. Aqui geramos a imagem já no formato exato do monitor
    // (cobrindo + recorte central), em 4K: o wallpaper encaixa perfeito,
    // sem o SO deformar nada.
    const { w, h } = alvoWallpaper();
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // "cover": escala para preencher o alvo e recorta o excedente, centrado.
    const escala = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * escala;
    const dh = img.naturalHeight * escala;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (blob) baixarArquivo(URL.createObjectURL(blob), nomeDeArquivo(obra, 'png'), true);
    else baixarArquivo(fonte, nomeDeArquivo(obra, 'jpg'), false); // fallback
  } catch {
    // Qualquer falha (toBlob, canvas) → baixa o JPEG guardado direto.
    baixarArquivo(fonte, nomeDeArquivo(obra, 'jpg'), false);
  }
  setTimeout(() => (botao.textContent = rotulo), 1200);
}

/**
 * Dimensões do PNG de wallpaper: a PROPORÇÃO da tela do usuário, com lado
 * maior em 4K (LARGURA_EXPORT). Usar a proporção (e não pixels absolutos)
 * é robusto ao zoom do navegador, que distorce devicePixelRatio mas não a
 * razão largura/altura do monitor.
 */
function alvoWallpaper() {
  const sw = screen.width || 16;
  const sh = screen.height || 9;
  const aspecto = sw / sh;
  return aspecto >= 1
    ? { w: LARGURA_EXPORT, h: Math.round(LARGURA_EXPORT / aspecto) }
    : { w: Math.round(LARGURA_EXPORT * aspecto), h: LARGURA_EXPORT };
}

function carregarImagem(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Dispara o download via um <a download> temporário. Para object URLs a
 * revogação é ADIADA: revogar logo após o clique cancela o download em
 * alguns navegadores, porque a leitura do blob ainda nem começou.
 */
function baixarArquivo(href, nome, ehObjectUrl) {
  const a = document.createElement('a');
  a.href = href;
  a.download = nome;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (ehObjectUrl) setTimeout(() => URL.revokeObjectURL(href), 4000);
}

/** Nome de arquivo amigável: "suminagashi-mare-da-noite-20260613.png". */
function nomeDeArquivo(obra, extensao) {
  const slug = obra.nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove acentos (marcas combinantes)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const d = new Date(obra.criadaEm);
  const data = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `suminagashi-${slug || 'obra'}-${data}.${extensao}`;
}

// ---------------------------------------------------------------------------
// Alternância de modo (água ↔ cosmos)
// ---------------------------------------------------------------------------

const botaoModo = document.getElementById('alternar-modo');
const desfazerBtn = document.getElementById('desfazer');

/** Aplica o modo atual ao motor e à UI. A régua do alternador é água ↔
 *  ukiyo-e (o cosmos está arquivado). ÁGUA: o solver de fluido na tela #agua.
 *  UKIYO-E: o motor de linha 2D na tela #ukiyoe (outro motor — a água dorme).
 *  Trocar não limpa nada: cada motor guarda a sua própria obra na sua tela. */
function aplicarModo() {
  const ehUkiyoe = modo.motor === 'ukiyoe';
  corpo.classList.toggle('modo-cosmos', idModo === 'cosmos');
  corpo.classList.toggle('modo-ukiyoe', ehUkiyoe);

  if (ehUkiyoe) {
    garantirUkiyoe();
    canvasUkiyoe.hidden = false;
    canvas.style.display = 'none'; // congela e oculta a água
    ukiyoe.redimensionar();
  } else {
    canvasUkiyoe.hidden = true;
    canvas.style.display = '';
    fluido.definirModo(modo.render);
    fluido.definirFundo(hexParaRgb(modo.fundo));
  }

  // A seleção pode não existir na paleta do novo modo.
  const pincelValido = modo.pinceis.some((p) => p.id === selecao);
  if (!pincelValido && (typeof selecao !== 'number' || selecao >= modo.paleta.length)) {
    selecao = ehUkiyoe ? 'contorno' : 0; // ukiyo-e começa na LINHA (a alma)
  }
  botaoModo.textContent = ehUkiyoe ? '浮' : '◐';
  botaoModo.title = ehUkiyoe ? 'ukiyo-e (trocar para água)' : 'água (trocar para ukiyo-e)';
  desfazerBtn.hidden = !ehUkiyoe;
  // Congelador: com um único modo ativo (a v1 é só a água), o alternador some.
  botaoModo.hidden = MODOS_ATIVOS.length < 2;

  montarPaleta();
  if (ehUkiyoe) aplicarPincelUkiyoe();
  atualizarAtmosfera();
}

function trocarModo() {
  // gira entre os modos ATIVOS (o congelador decide quais — ver modos.js)
  const i = MODOS_ATIVOS.indexOf(idModo);
  idModo = MODOS_ATIVOS[(i + 1) % MODOS_ATIVOS.length];
  gravador.limpar(); // outro motor: a gravação da obra anterior não vale
  modo = MODOS[idModo];
  gravarArmazenado(CHAVE_MODO, idModo);
  aplicarModo();
}

botaoModo.addEventListener('click', trocarModo);
desfazerBtn.addEventListener('click', () => ukiyoe && ukiyoe.desfazer());

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------

aplicarModo(); // monta a paleta do modo + fundo/ritmo/atmosfera
document.getElementById('lavar').addEventListener('click', lavar);
document.getElementById('guardar').addEventListener('click', () => guardar(false));
window.addEventListener('resize', () => {
  fluido.redimensionar();
  if (ukiyoe) ukiyoe.redimensionar();
});

// Primeira visita (sem fundação) → ritual. Retorno → ocioso, sala com alma.
if (!tomFundacao) {
  emRitual = true;
  convite.textContent = TEXTO_CONVITE;
  // Demo com contagem ligada: o jogador é avisado (ver metricas.js).
  if (metricasAtivas()) document.getElementById('aviso-metricas').hidden = false;
} else {
  conviteEscondido = true;
  convite.classList.add('escondida');
}

registrarMetrica('visita');

atualizarAtmosfera();
setInterval(atualizarAtmosfera, 60000);
requestAnimationFrame(quadro);

// Chegou por um link de semente (#s=...)? A obra se pinta de novo.
if (location.hash.startsWith('#s=')) iniciarReplay(location.hash.slice(3));

// Migra imagens de obras antigas (que ficavam embutidas no localStorage)
// para o IndexedDB, aliviando a cota. Best-effort, em segundo plano.
migrarImagens();

async function migrarImagens() {
  let mudou = false;
  for (const obra of obras) {
    const inline = obra.imagem || obra.miniatura;
    if (!inline) continue;
    try {
      await idbGravar(obra.id, inline);
      delete obra.imagem;
      delete obra.miniatura;
      mudou = true;
    } catch {
      /* sem IndexedDB: mantém embutida */
    }
  }
  if (mudou) salvarEstante();
}
