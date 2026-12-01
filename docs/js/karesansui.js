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
const DENTES = 5; // dentes do rastelo de madeira
const ESPACO = 16; // px entre dentes (8 cm: sulcos largos e fundos)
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
  const ilhas = pedras.map((p) => ({
    x: (p.x / largM + 0.5) * W,
    y: (p.z / profM + 0.5) * H,
    raio: (a) => (p.ilha ? p.ilha(a) : p.r) * PX_POR_M,
    max: p.r * 1.35 * PX_POR_M,
  }));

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
  const MEIA = ((DENTES - 1) / 2 + 0.5) * ESPACO; // meia largura útil
  const ALCANCE = MEIA + BORDA_RASTELO;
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
        const u = lateral / ESPACO + (DENTES - 1) / 2;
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
    rastelo = { x, y };
    dirAnt = null;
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
    return c.toDataURL('image/png');
  }

  function carregar(dataUrl) {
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
  return { canvas, comecar, mover, terminar, refazer: alisar, carregar, exportar };
}
