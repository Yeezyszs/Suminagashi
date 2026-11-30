// semente.js — a SEMENTE DE REPLAY: grava os gestos de uma obra e os
// empacota num link que a faz se pintar de novo em qualquer navegador.
//
// POR QUE GESTOS (e não um número de PRNG): a obra não sai do acaso, sai das
// suas mãos — e o fluido roda na GPU, que não é bit-a-bit igual entre placas.
// Um "seed" curto não teria de onde reconstruir o desenho. O que reproduz a
// obra é a SEQUÊNCIA DE GESTOS (onde, quando, com que força). Gravamos isso
// de forma enxuta e o motor de fluido refaz o resto. Resultado: a mesma obra
// "em espírito" — muito parecida, não pixel-idêntica (a água é viva).
//
// TUDO LOCAL: o link carrega os gestos no próprio #fragmento da URL (que o
// navegador nem envia ao servidor). Sem conta, sem backend.
//
// UNIDADES NORMALIZADAS: posições em [0,1] da tela; raios e velocidades
// divididos pelo menor lado da tela. Assim a obra se refaz proporcional em
// outra tela (celular → desktop), centrada na proporção original.

// --- calibração -------------------------------------------------------------
const ARRASTE_PASSO_PX = 16; // grava um ponto do arraste a cada ~16px...
const ARRASTE_PASSO_MS = 80; // ...ou a cada 80ms (o que vier primeiro)
const RESOLUCAO = 4095; // posição quantizada em 12 bits por eixo
const UNIDADE_TEMPO = 10; // ms por "tique" na codificação
const PAUSA_MAXIMA = 1500; // no replay, pausas longas encolhem para isto (ms)
const VERSAO = 1;
const MODOS_IDX = ['agua', 'cosmos', 'ukiyoe'];

// ---------------------------------------------------------------------------
// Gravador — chamado pelos callbacks de gesto do ateliê
// ---------------------------------------------------------------------------

/**
 * Cria um gravador de gestos. Eventos (normalizados):
 *   { k:'g', t, x, y, r, c:[r,g,b] }  toque com cor (gota)
 *   { k:'a', t, x, y, r }             toque com o pincel "água"
 *   { k:'i', t, x, y, v, e }          início de arraste (v=velocidade, e=estilete)
 *   { k:'p', t, x, y, v }             ponto de arraste
 */
export function criarGravador() {
  let eventos = [];
  let t0 = null; // performance.now() do 1º evento (ou deslocado após remix)
  let arrastando = false;
  let ultimoGravado = null; // { x, y, t } em px de tela
  let ultimoVisto = null; // { x, y, v, t, W, H }

  const agora = () => performance.now();
  function tempo() {
    if (t0 === null) t0 = agora();
    return Math.round(agora() - t0);
  }
  const menor = (W, H) => Math.max(1, Math.min(W, H));

  function toque(x, y, raio, cor, W, H) {
    const n = menor(W, H);
    const ev = { k: cor ? 'g' : 'a', t: tempo(), x: x / W, y: y / H, r: raio / n };
    if (cor) ev.c = cor;
    eventos.push(ev);
  }

  function arraste(x, y, vel, estilete, W, H) {
    const n = menor(W, H);
    const t = tempo();
    if (!arrastando) {
      arrastando = true;
      eventos.push({ k: 'i', t, x: x / W, y: y / H, v: vel / n, e: estilete / n });
      ultimoGravado = { x, y, t };
      ultimoVisto = null;
      return;
    }
    ultimoVisto = { x, y, v: vel, t, W, H };
    const d = Math.hypot(x - ultimoGravado.x, y - ultimoGravado.y);
    if (d >= ARRASTE_PASSO_PX || t - ultimoGravado.t >= ARRASTE_PASSO_MS) gravarPonto();
  }

  function gravarPonto() {
    const p = ultimoVisto;
    if (!p) return;
    const n = menor(p.W, p.H);
    eventos.push({ k: 'p', t: p.t, x: p.x / p.W, y: p.y / p.H, v: p.v / n });
    ultimoGravado = { x: p.x, y: p.y, t: p.t };
    ultimoVisto = null;
  }

  function fimArraste() {
    if (arrastando) gravarPonto(); // fecha o traço no ponto final
    arrastando = false;
  }

  function limpar() {
    eventos = [];
    t0 = null;
    arrastando = false;
    ultimoGravado = ultimoVisto = null;
  }

  /** Continua a gravação a partir de eventos de outra obra (remix: quem
   *  recebeu uma semente pinta por cima; a nova semente inclui a base). */
  function continuarDe(base) {
    limpar();
    eventos = base.slice();
    const fim = base.length ? base[base.length - 1].t : 0;
    t0 = agora() - fim - 400; // um respiro entre a base e o novo gesto
  }

  return {
    toque,
    arraste,
    fimArraste,
    limpar,
    continuarDe,
    get eventos() {
      return eventos;
    },
  };
}

// ---------------------------------------------------------------------------
// Bytes: varint (LEB128) + zigzag para números com sinal
// ---------------------------------------------------------------------------

function escritor() {
  const bytes = [];
  return {
    u8(v) {
      bytes.push(v & 255);
    },
    u16(v) {
      bytes.push(v & 255, (v >> 8) & 255);
    },
    var(v) {
      v = Math.max(0, Math.round(v));
      while (v > 127) {
        bytes.push((v & 127) | 128);
        v = Math.floor(v / 128);
      }
      bytes.push(v);
    },
    sinal(v) {
      v = Math.round(v);
      this.var(v >= 0 ? v * 2 : -v * 2 - 1);
    },
    final: () => new Uint8Array(bytes),
  };
}

function leitor(bytes) {
  let i = 0;
  return {
    get fim() {
      return i >= bytes.length;
    },
    u8: () => bytes[i++],
    u16() {
      const v = bytes[i] | (bytes[i + 1] << 8);
      i += 2;
      return v;
    },
    var() {
      let v = 0;
      let mult = 1;
      let b;
      do {
        b = bytes[i++];
        v += (b & 127) * mult;
        mult *= 128;
      } while (b & 128 && i < bytes.length);
      return v;
    },
    sinal() {
      const z = this.var();
      return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
    },
  };
}

const q = (v) => Math.max(0, Math.min(RESOLUCAO, Math.round(v * RESOLUCAO)));
const dq = (v) => v / RESOLUCAO;
const qu = (v) => Math.round(v * 1000); // raio/velocidade em milésimos do menor lado

// ---------------------------------------------------------------------------
// Compressão nativa (CompressionStream) + base64url
// ---------------------------------------------------------------------------

async function deflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
function paraBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function deBase64Url(txt) {
  const b64 = txt.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------------------
// Codificar / decodificar
// ---------------------------------------------------------------------------

const TIPO = { g: 0, a: 1, i: 2, p: 3 };
const TIPO_INV = ['g', 'a', 'i', 'p'];

/**
 * Empacota uma obra num código base64url compacto. Formato (v1):
 *   [versão][modo][aspecto×1000 u16][nome: len + utf8]
 *   eventos: [tipo][Δt em tiques varint] + campos do tipo
 *     g: x u16, y u16, r var, rgb 3×u8   ·  a: x u16, y u16, r var
 *     i: x u16, y u16, v var, e var      ·  p: Δx sinal, Δy sinal, v var
 * Prefixo 'z' = comprimido (deflate); 'r' = cru (navegador sem compressão).
 */
export async function codificarSemente({ modo, nome, aspecto, eventos }) {
  const w = escritor();
  w.u8(VERSAO);
  w.u8(Math.max(0, MODOS_IDX.indexOf(modo)));
  w.u16(Math.round(aspecto * 1000));
  const nomeBytes = new TextEncoder().encode((nome || '').slice(0, 60));
  w.u8(nomeBytes.length);
  for (const b of nomeBytes) w.u8(b);

  let tAnt = 0;
  let px = 0;
  let py = 0;
  for (const ev of eventos) {
    w.u8(TIPO[ev.k]);
    const t = Math.round(ev.t / UNIDADE_TEMPO);
    w.var(t - tAnt);
    tAnt = t;
    if (ev.k === 'p') {
      const nx = q(ev.x);
      const ny = q(ev.y);
      w.sinal(nx - px);
      w.sinal(ny - py);
      w.var(qu(ev.v));
      px = nx;
      py = ny;
      continue;
    }
    px = q(ev.x);
    py = q(ev.y);
    w.u16(px);
    w.u16(py);
    if (ev.k === 'g' || ev.k === 'a') w.var(qu(ev.r));
    if (ev.k === 'g') for (const c of ev.c) w.u8(Math.round(c * 255));
    if (ev.k === 'i') {
      w.var(qu(ev.v));
      w.var(qu(ev.e));
    }
  }

  const cru = w.final();
  if (typeof CompressionStream === 'function') {
    try {
      return 'z' + paraBase64Url(await deflate(cru));
    } catch {
      /* cai no cru */
    }
  }
  return 'r' + paraBase64Url(cru);
}

/** Desempacota um código de semente. Lança erro se o código for inválido. */
export async function decodificarSemente(codigo) {
  const tipo = codigo[0];
  let bytes = deBase64Url(codigo.slice(1));
  if (tipo === 'z') bytes = await inflate(bytes);
  else if (tipo !== 'r') throw new Error('semente inválida');

  const r = leitor(bytes);
  if (r.u8() !== VERSAO) throw new Error('versão de semente desconhecida');
  const modo = MODOS_IDX[r.u8()] || 'agua';
  const aspecto = r.u16() / 1000 || 1;
  const nLen = r.u8();
  const nomeBytes = new Uint8Array(nLen);
  for (let i = 0; i < nLen; i++) nomeBytes[i] = r.u8();
  const nome = new TextDecoder().decode(nomeBytes);

  const eventos = [];
  let t = 0;
  let px = 0;
  let py = 0;
  while (!r.fim) {
    const k = TIPO_INV[r.u8()];
    if (!k) throw new Error('semente corrompida');
    t += r.var() * UNIDADE_TEMPO;
    const ev = { k, t };
    if (k === 'p') {
      px += r.sinal();
      py += r.sinal();
      ev.x = dq(px);
      ev.y = dq(py);
      ev.v = r.var() / 1000;
    } else {
      px = r.u16();
      py = r.u16();
      ev.x = dq(px);
      ev.y = dq(py);
      if (k === 'g' || k === 'a') ev.r = r.var() / 1000;
      if (k === 'g') ev.c = [r.u8() / 255, r.u8() / 255, r.u8() / 255];
      if (k === 'i') {
        ev.v = r.var() / 1000;
        ev.e = r.var() / 1000;
      }
    }
    eventos.push(ev);
  }
  return { modo, nome, aspecto, eventos };
}

/** Linha do tempo do replay: mantém o ritmo do gesto, mas encolhe as pausas
 *  longas (ninguém quer assistir 40s de quietude). */
export function linhaDoTempo(eventos) {
  let ajuste = 0;
  let ant = 0;
  return eventos.map((ev) => {
    const gap = ev.t - ant;
    if (gap > PAUSA_MAXIMA) ajuste += gap - PAUSA_MAXIMA;
    ant = ev.t;
    return { ...ev, t: ev.t - ajuste };
  });
}
