// karesansui.js — o jardim seco: rastelar o cascalho (枯山水).
//
// Como é de verdade: o "mar" do karesansui é CASCALHO de granito claro
// (shirakawa-suna), não areia fina; o rastelo é de madeira, com poucos dentes
// largos e espaçados, que cavam sulcos FUNDOS — cristas e vales que pegam a
// luz rasante da manhã. Os monges rastelam todo dia: linhas retas no "mar",
// anéis concêntricos em volta das ilhas de musgo (as ondas batendo nas pedras),
// e linhas que acompanham a borda do canteiro. Onde as retas encontram os
// anéis, elas simplesmente terminam.
//
// Por isso o motor aqui NÃO desenha linhas: ele guarda um MAPA DE ALTURA (o
// relevo do cascalho) e o canvas é a luz calculada sobre esse relevo, pixel a
// pixel (normal da superfície × direção da luz, + grão do cascalho). Passar o
// rastelo reescreve o relevo por onde ele passa — os sulcos novos apagam os
// antigos como no cascalho de verdade, sem emendas.
//
// Fluidez: o rastelo é PUXADO por um "cordão" (lazy brush): ele só se move
// quando o dedo se afasta mais que o comprimento do cordão, sempre na direção
// do dedo. O tremor da mão some e as curvas saem redondas — e o rastelo fica
// de través ao caminho, como quando se puxa um de verdade.
//
// Coordenadas: o canvas cobre o canteiro inteiro, PX_POR_M px por metro. x do
// canvas = +X do mundo; y do canvas = +Z do mundo.

const PX_POR_M = 200; // 5 mm por pixel (o grão do cascalho)
const ESPACO = 16; // px entre os sulcos do padrão inicial (8 cm)

// As ferramentas do jardim seco. Os rastelos variam no número de dentes e no
// espaço entre eles (sulcos finos e delicados ↔ ondas largas e fundas); a
// ponta risca um sulco só (espirais, linhas soltas); o alisador é a tábua
// que aplaina o cascalho; e a pedra põe (ou tira) uma pedra com sua ilha de
// musgo — os anéis em volta são rastelados na hora, como fazem os monges.
export const FERRAMENTAS = [
  { id: 'rastelo', nome: 'rastelo', dentes: 5, espaco: 16, dica: 'rastele o cascalho.' },
  { id: 'fino', nome: 'rastelo fino', dentes: 9, espaco: 9, dica: 'sulcos finos e delicados.' },
  { id: 'largo', nome: 'rastelo largo', dentes: 3, espaco: 26, dica: 'ondas largas e fundas.' },
  { id: 'ponta', nome: 'ponta', dentes: 1, espaco: 15, dica: 'um sulco só: desenhe linhas e espirais.' },
  { id: 'alisador', nome: 'alisador', dentes: 0, meia: 46, dica: 'aplaine o cascalho.' },
  { id: 'pedra', nome: 'pedra', dica: 'toque para pôr uma pedra; toque nela para tirar.' },
];
const MAX_PEDRAS = 12; // pedras que o jardineiro pode acrescentar
const TAM_PEDRAS = [0.3, 0.22, 0.16]; // m: grande, média, pequena (alterna)
const NIVEL_LISO = 0.55; // altura do cascalho aplainado

/** Contorno irregular de uma ilha de musgo: raio (m) por ângulo. O jardim 3D
 *  usa a MESMA função para o musgo — os anéis abraçam a ilha de verdade. */
export function contornoIlha(r, semente) {
  return (a) => r * (1 + 0.13 * Math.sin(2 * a + semente * 6) + 0.07 * Math.sin(3 * a + semente * 3));
}
const CORDAO = 18; // px: comprimento do cordão que puxa o rastelo
const PASSO = 2; // px: o rastelo avança em passinhos (sem falhas nas curvas)
const BORDA_RASTELO = 7; // px: transição do monte empurrado p/ o cascalho antigo
const ANEIS = 4; // anéis em volta de cada ilha
const FAIXA_BORDA = 2; // sulcos que acompanham a borda do canteiro
const RELEVO = 2.6; // força da luz rasante sobre os sulcos

// luz rasante vinda do alto-esquerda (de manhã), normalizada
const LUZ = (() => {
  const l = [-0.55, -0.62, 0.56];
  const n = Math.hypot(...l);
  return l.map((v) => v / n);
})();

/** Perfil do sulco ao longo de u (em "dentes"): vale nos inteiros (onde o
 *  dente passa), crista arredondada entre eles. 0 = fundo, 1 = crista. */
function perfil(u) {
  return Math.pow(Math.abs(Math.sin(Math.PI * u)), 0.75);
}

const suave = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * @param {number} largM - largura do canteiro (m, eixo X)
 * @param {number} profM - profundidade (m, eixo Z)
 * @param {{x:number, z:number, r:number, ilha?:(a:number)=>number}[]} pedras -
 *   posição local (m, relativa ao centro), raio da ilha de musgo, e (opcional)
 *   o contorno irregular da ilha: ilha(ângulo) → raio em m
 */
export function criarKaresansui(largM, profM, pedras) {
  const W = Math.round(largM * PX_POR_M);
  const H = Math.round(profM * PX_POR_M);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const img = g.createImageData(W, H);
  const altura = new Float32Array(W * H); // o relevo (0 = vale, 1 = crista)

  // ilhas em pixels; raio do contorno por ângulo (o musgo não é um círculo)
  const ilhaPx = (p, extra) => ({
    x: (p.x / largM + 0.5) * W,
    y: (p.z / profM + 0.5) * H,
    raio: (a) => (p.ilha ? p.ilha(a) : p.r) * PX_POR_M,
    max: p.r * 1.35 * PX_POR_M,
    ...extra,
  });
  const ilhas = pedras.map((p) => ilhaPx(p));
  // as pedras que o jardineiro pôs: { x, z, r, s } em metros (relativo ao
  // centro) — é isso que se salva e o que o jardim 3D desenha
  let pedrasPostas = [];
  let proximoTam = 0;
  let aoMudarPedras = null;

  // --- o grão do cascalho: cor e micro-relevo fixos por pixel -------------
  // granito claro com pintas escuras (mica/hornblenda) e brilhos (quartzo)
  const grao = new Float32Array(W * H); // micro-relevo
  const tom = new Uint8ClampedArray(W * H * 3);
  {
    let s = 12345;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < W * H; i++) {
      const r = rnd();
      let c;
      if (r < 0.05) c = [128 + rnd() * 30, 124 + rnd() * 26, 118 + rnd() * 22]; // pinta escura
      else if (r < 0.09) c = [246, 244, 238]; // quartzo
      else {
        const v = (rnd() - 0.5) * 18;
        c = [214 + v, 209 + v, 196 + v * 0.9];
      }
      tom[i * 3] = c[0];
      tom[i * 3 + 1] = c[1];
      tom[i * 3 + 2] = c[2];
      grao[i] = rnd() * 0.09;
    }
  }

  // --- luz sobre o relevo (só no retângulo que mudou) ---------------------
  let sujo = null; // {x0,y0,x1,y1}
  function marcarSujo(x0, y0, x1, y1) {
    x0 = Math.max(0, Math.floor(x0) - 1);
    y0 = Math.max(0, Math.floor(y0) - 1);
    x1 = Math.min(W - 1, Math.ceil(x1) + 1);
    y1 = Math.min(H - 1, Math.ceil(y1) + 1);
    if (!sujo) sujo = { x0, y0, x1, y1 };
    else {
      sujo.x0 = Math.min(sujo.x0, x0);
      sujo.y0 = Math.min(sujo.y0, y0);
      sujo.x1 = Math.max(sujo.x1, x1);
      sujo.y1 = Math.max(sujo.y1, y1);
    }
  }

  function iluminar() {
    if (!sujo) return;
    const { x0, y0, x1, y1 } = sujo;
    sujo = null;
    const d = img.data;
    for (let y = y0; y <= y1; y++) {
      const ya = y > 0 ? y - 1 : y;
      const yb = y < H - 1 ? y + 1 : y;
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        const xa = x > 0 ? i - 1 : i;
        const xb = x < W - 1 ? i + 1 : i;
        // inclinação do relevo (o grão entra para o cascalho "granular")
        const gx = (altura[xb] + grao[xb] - altura[xa] - grao[xa]) * RELEVO;
        const gy = (altura[yb * W + x] + grao[yb * W + x] - altura[ya * W + x] - grao[ya * W + x]) * RELEVO;
        const inv = 1 / Math.sqrt(gx * gx + gy * gy + 1);
        const difusa = Math.max(0, (-gx * LUZ[0] - gy * LUZ[1] + LUZ[2]) * inv);
        // o fundo do sulco recebe menos luz do céu (oclusão)
        const oclusao = 0.74 + 0.26 * altura[i];
        const k = (0.42 + 0.78 * difusa) * oclusao;
        const o = i * 4;
        d[o] = tom[i * 3] * k;
        d[o + 1] = tom[i * 3 + 1] * k;
        d[o + 2] = tom[i * 3 + 2] * k;
        d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  /** Distância do pixel à borda da ilha mais próxima (px; <0 = dentro). */
  function distIlha(x, y) {
    let melhor = Infinity;
    for (const c of ilhas) {
      const dx = x - c.x;
      const dy = y - c.y;
      const r = Math.hypot(dx, dy);
      if (r - c.max > melhor) continue;
      const dd = r - c.raio(Math.atan2(dy, dx));
      if (dd < melhor) melhor = dd;
    }
    return melhor;
  }

  /** O padrão clássico: sulcos que seguem a borda, anéis em volta das ilhas
   *  e, no resto, o "mar" de linhas retas no comprimento do canteiro. */
  function alisar() {
    // "alisar" devolve o jardim ao padrão do templo: sem as pedras postas
    if (pedrasPostas.length) {
      pedrasPostas = [];
      ilhas.length = pedras.length;
      if (aoMudarPedras) aoMudarPedras(pedrasPostas);
    }
    const faixa = (FAIXA_BORDA + 0.5) * ESPACO;
    const zonaAnel = (ANEIS + 0.5) * ESPACO;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dIlha = distIlha(x, y) - ESPACO * 0.5;
        const dBorda = Math.min(x, y, W - 1 - x, H - 1 - y) - ESPACO * 0.5;
        let h;
        if (dIlha < zonaAnel) h = dIlha < 0 ? 1 : perfil(dIlha / ESPACO);
        else if (dBorda < faixa) h = perfil(dBorda / ESPACO);
        else h = perfil((y - faixa - ESPACO * 0.5) / ESPACO);
        altura[y * W + x] = h;
      }
    }
    marcarSujo(0, 0, W - 1, H - 1);
    iluminar();
  }

  // --- o rastelo ------------------------------------------------------------
  let fer = FERRAMENTAS[0]; // a ferramenta na mão
  let MEIA = 0; // meia largura útil da ferramenta
  let ALCANCE = 0;
  function escolher(id) {
    fer = FERRAMENTAS.find((f) => f.id === id) || FERRAMENTAS[0];
    MEIA = fer.dentes ? ((fer.dentes - 1) / 2 + 0.5) * fer.espaco : fer.meia || 0;
    ALCANCE = MEIA + BORDA_RASTELO;
  }
  escolher('rastelo');
  let rastelo = null; // posição do rastelo (puxado pelo cordão)
  let dirAnt = null; // direção do passo anterior (para fechar as curvas)

  /** Um passo do rastelo de A a B: reescreve o relevo na faixa varrida. */
  function varrer(ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty; // normal: os dentes se espalham de lado ao caminho
    const ny = tx;
    // a curva vira para que lado? (o lado de FORA tem uma cunha a cobrir)
    const giro = dirAnt ? Math.sign(dirAnt.x * ty - dirAnt.y * tx) : 0;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - ALCANCE));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + ALCANCE));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - ALCANCE));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + ALCANCE));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x - ax;
        const py = y - ay;
        const s = (px * tx + py * ty) / len; // posição ao longo do passo
        let lateral = px * nx + py * ny; // distância de lado (com sinal)
        if (s > 1) continue; // a ponta: o próximo passo cobre
        if (s < 0) {
          // atrás do passo: só a CUNHA do lado de fora da curva — os pixels
          // que ficaram além do fim do passo anterior e antes deste. O resto
          // já foi escrito pelo passo anterior (reescrever deixaria escamas)
          if (!giro || Math.sign(lateral) === giro) continue;
          if (px * dirAnt.x + py * dirAnt.y <= 0) continue;
          lateral = Math.sign(lateral) * Math.hypot(px, py);
        }
        const a = Math.abs(lateral);
        if (a > ALCANCE) continue;
        const i = y * W + x;
        if (distIlha(x, y) < 2) continue; // o rastelo contorna o musgo
        if (!fer.dentes) {
          // alisador: a tábua deixa o cascalho plano (com o leve arrasto do
          // grão no sentido do movimento) e se funde nas bordas
          const t = suave((a - MEIA) / BORDA_RASTELO);
          altura[i] = NIVEL_LISO + (altura[i] - NIVEL_LISO) * t;
          continue;
        }
        const u = lateral / fer.espaco + (fer.dentes - 1) / 2;
        if (a <= MEIA) altura[i] = perfil(u);
        else {
          // fora dos dentes: o cascalho empurrado forma um monte que se
          // funde ao que já estava lá
          const t = suave((a - MEIA) / BORDA_RASTELO);
          altura[i] = 1 + (altura[i] - 1) * t;
        }
      }
    }
    dirAnt = { x: tx, y: ty };
    marcarSujo(x0, y0, x1, y1);
  }

  function comecar(x, y) {
    if (fer.id === 'pedra') return tocarPedra(x, y);
    rastelo = { x, y };
    dirAnt = null;
  }

  // --- pôr / tirar pedras ----------------------------------------------------
  const paraM = (x, y) => ({ x: (x / W - 0.5) * largM, z: (y / H - 0.5) * profM });

  function tocarPedra(x, y) {
    // tocou numa pedra posta? tira — e onde ela estava o cascalho fica liso
    const k = ilhas.findIndex((c, i) => i >= pedras.length && Math.hypot(x - c.x, y - c.y) < c.max);
    if (k >= 0) {
      const c = ilhas[k];
      ilhas.splice(k, 1);
      pedrasPostas.splice(k - pedras.length, 1);
      const R = c.max + (ANEIS + 0.5) * ESPACO;
      aplainar(c.x, c.y, R);
      if (aoMudarPedras) aoMudarPedras(pedrasPostas);
      return;
    }
    if (pedrasPostas.length >= MAX_PEDRAS) return;
    const r = TAM_PEDRAS[proximoTam % TAM_PEDRAS.length];
    const rPx = r * 1.35 * PX_POR_M;
    // não cabe colada na borda nem em cima de outra ilha
    const folga = rPx * 0.85;
    if (x < folga || y < folga || x > W - folga || y > H - folga) return;
    if (distIlha(x, y) < rPx * 0.75) return; // perto pode: os anéis se encontram
    proximoTam++;
    const m = paraM(x, y);
    const nova = { x: +m.x.toFixed(3), z: +m.z.toFixed(3), r, s: +(Math.random() * 10).toFixed(2) };
    pedrasPostas.push(nova);
    ilhas.push(ilhaPx({ ...nova, ilha: contornoIlha(r, nova.s) }));
    rastelarAneis(ilhas[ilhas.length - 1]);
    if (aoMudarPedras) aoMudarPedras(pedrasPostas);
  }

  /** Os anéis em volta de uma ilha nova (o resto do desenho fica). */
  function rastelarAneis(c) {
    const zona = (ANEIS + 0.5) * ESPACO;
    const R = c.max + zona + BORDA_RASTELO;
    const x0 = Math.max(0, Math.floor(c.x - R));
    const x1 = Math.min(W - 1, Math.ceil(c.x + R));
    const y0 = Math.max(0, Math.floor(c.y - R));
    const y1 = Math.min(H - 1, Math.ceil(c.y + R));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - c.x;
        const dy = y - c.y;
        const dEsta = Math.hypot(dx, dy) - c.raio(Math.atan2(dy, dx));
        // só onde ESTA ilha é a mais próxima (anéis vizinhos não se cortam)
        if (distIlha(x, y) < dEsta - 0.01) continue;
        const d = dEsta - ESPACO * 0.5;
        const i = y * W + x;
        if (d < 0) altura[i] = 1;
        else if (d < zona) altura[i] = perfil(d / ESPACO);
        else if (d < zona + BORDA_RASTELO) altura[i] = 1 + (altura[i] - 1) * suave((d - zona) / BORDA_RASTELO);
      }
    }
    marcarSujo(x0, y0, x1, y1);
    iluminar();
  }

  /** Aplaina um círculo (onde estava uma pedra tirada). */
  function aplainar(cx, cy, R) {
    const x0 = Math.max(0, Math.floor(cx - R - BORDA_RASTELO));
    const x1 = Math.min(W - 1, Math.ceil(cx + R + BORDA_RASTELO));
    const y0 = Math.max(0, Math.floor(cy - R - BORDA_RASTELO));
    const y1 = Math.min(H - 1, Math.ceil(cy + R + BORDA_RASTELO));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (distIlha(x, y) < 2) continue;
        const t = suave((Math.hypot(x - cx, y - cy) - R) / BORDA_RASTELO);
        const i = y * W + x;
        altura[i] = NIVEL_LISO + (altura[i] - NIVEL_LISO) * t;
      }
    }
    marcarSujo(x0, y0, x1, y1);
    iluminar();
  }

  function mover(x, y) {
    if (!rastelo) return;
    // o cordão: o rastelo só anda quando o dedo se afasta mais que CORDAO
    const dx = x - rastelo.x;
    const dy = y - rastelo.y;
    const d = Math.hypot(dx, dy);
    if (d <= CORDAO) return;
    const andar = d - CORDAO;
    const n = Math.ceil(andar / PASSO);
    for (let k = 0; k < n; k++) {
      const passo = Math.min(PASSO, andar - k * PASSO);
      // a cada passinho a direção é refeita até o dedo — a curva sai redonda
      const ex = x - rastelo.x;
      const ey = y - rastelo.y;
      const el = Math.hypot(ex, ey) || 1;
      const nx = rastelo.x + (ex / el) * passo;
      const ny = rastelo.y + (ey / el) * passo;
      varrer(rastelo.x, rastelo.y, nx, ny);
      rastelo = { x: nx, y: ny };
    }
    iluminar();
  }

  function terminar() {
    rastelo = null; // o rastelo sobe: os sulcos terminam retos, onde pararam
    dirAnt = null;
  }

  // --- salvar / carregar: guarda o RELEVO (cinza 8 bits), não a imagem -----
  function exportar() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const cg = c.getContext('2d');
    const im = cg.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      const v = Math.round(altura[i] * 255);
      im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v;
      im.data[i * 4 + 3] = 255;
    }
    cg.putImageData(im, 0, 0);
    // o relevo (imagem) + as pedras postas (lista), num só texto
    return JSON.stringify({ v: 2, relevo: c.toDataURL('image/png'), pedras: pedrasPostas });
  }

  function carregar(salvo) {
    let dataUrl = salvo;
    if (salvo && salvo.startsWith('{')) {
      try {
        const o = JSON.parse(salvo);
        dataUrl = o.relevo;
        pedrasPostas = (o.pedras || []).slice(0, MAX_PEDRAS);
        ilhas.length = pedras.length;
        for (const p of pedrasPostas) ilhas.push(ilhaPx({ ...p, ilha: contornoIlha(p.r, p.s) }));
        proximoTam = pedrasPostas.length;
        if (aoMudarPedras) aoMudarPedras(pedrasPostas);
      } catch {
        return Promise.resolve(false);
      }
    }
    // salvos antigos (a imagem pintada, em JPEG) não são relevo: ignora
    if (!dataUrl || !dataUrl.startsWith('data:image/png')) return Promise.resolve(false);
    return new Promise((ok) => {
      const im = new Image();
      im.onload = () => {
        if (im.width !== W || im.height !== H) return ok(false);
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const cg = c.getContext('2d');
        cg.drawImage(im, 0, 0);
        const px = cg.getImageData(0, 0, W, H).data;
        for (let i = 0; i < W * H; i++) altura[i] = px[i * 4] / 255;
        marcarSujo(0, 0, W - 1, H - 1);
        iluminar();
        ok(true);
      };
      im.onerror = () => ok(false);
      im.src = dataUrl;
    });
  }

  alisar();
  return {
    canvas,
    comecar,
    mover,
    terminar,
    refazer: alisar,
    carregar,
    exportar,
    ferramentas: FERRAMENTAS,
    get ferramenta() {
      return fer.id;
    },
    set ferramenta(id) {
      escolher(id);
    },
    /** O jardim 3D se inscreve aqui para desenhar as pedras postas. */
    set aoMudarPedras(f) {
      aoMudarPedras = f;
      if (f) f(pedrasPostas);
    },
    pedrasPostas: () => pedrasPostas,
  };
}
