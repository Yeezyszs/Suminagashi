// karesansui.js — o jardim seco: rastelar a areia (枯山水).
//
// A areia do canteiro no jardim 3D É este canvas (vira a textura dele, e
// também o "relevo" via bumpMap). Rastelar desenha sulcos paralelos — os
// dentes do rastelo — que seguem a direção do gesto. Passar o rastelo apaga o
// que havia embaixo (como na areia de verdade) e deixa o novo desenho.
//
// O padrão inicial é o clássico: linhas retas no comprimento do canteiro e
// anéis concêntricos em volta de cada pedra. "Alisar" volta a ele.
//
// Coordenadas: o canvas cobre o canteiro inteiro, 256 px por metro. x do
// canvas = +X do mundo; y do canvas = +Z do mundo (a câmera de cima olha com
// o −Z para o alto da tela, então o canvas aparece sem girar).

const PX_POR_M = 256;
const DENTES = 5; // dentes do rastelo
const ESPACO = 15; // px entre dentes (~6 cm)
const PASSO_MIN = 5; // px: amostra o gesto a cada passo (tira o tremor)
const COR_AREIA = '#d9d2c2';
const COR_SULCO = 'rgba(122,110,90,0.62)'; // o fundo do sulco (sombra)
const COR_CRISTA = 'rgba(252,249,242,0.75)'; // a crista iluminada
const ANEIS = 5; // anéis em volta de cada pedra

/**
 * @param {number} largM - largura do canteiro (m, eixo X)
 * @param {number} profM - profundidade (m, eixo Z)
 * @param {{x:number, z:number, r:number}[]} pedras - posições locais (m,
 *   relativas ao centro do canteiro) e raio aproximado de cada pedra
 */
export function criarKaresansui(largM, profM, pedras) {
  const W = Math.round(largM * PX_POR_M);
  const H = Math.round(profM * PX_POR_M);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');

  const paraPx = (p) => ({
    x: (p.x / largM + 0.5) * W,
    y: (p.z / profM + 0.5) * H,
    r: p.r * PX_POR_M,
  });

  /** Um sulco: a sombra embaixo + a crista iluminada deslocada para a luz. */
  function sulco(x0, y0, x1, y1) {
    g.lineCap = 'round';
    g.strokeStyle = COR_SULCO;
    g.lineWidth = 3.2;
    g.beginPath();
    g.moveTo(x0 + 0.8, y0 + 0.8);
    g.lineTo(x1 + 0.8, y1 + 0.8);
    g.stroke();
    g.strokeStyle = COR_CRISTA;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(x0 - 1.4, y0 - 1.4);
    g.lineTo(x1 - 1.4, y1 - 1.4);
    g.stroke();
  }

  function anel(cx, cy, r) {
    g.strokeStyle = COR_SULCO;
    g.lineWidth = 3.2;
    g.beginPath();
    g.arc(cx + 0.8, cy + 0.8, r, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = COR_CRISTA;
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(cx - 1.4, cy - 1.4, r, 0, Math.PI * 2);
    g.stroke();
  }

  /** Areia lisa com grão fino (determinístico: o mesmo grão sempre). */
  function areiaLisa() {
    g.fillStyle = COR_AREIA;
    g.fillRect(0, 0, W, H);
    let s = 12345;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < (W * H) / 60; i++) {
      const c = rnd() < 0.5 ? '255,252,245' : '150,140,120';
      g.fillStyle = `rgba(${c},${0.05 + rnd() * 0.08})`;
      g.fillRect(rnd() * W, rnd() * H, 1.2, 1.2);
    }
  }

  /** O padrão clássico: linhas retas + anéis em volta das pedras. */
  function alisar() {
    areiaLisa();
    for (let y = ESPACO * 0.75; y < H; y += ESPACO) sulco(0, y, W, y);
    for (const p of pedras) {
      const c = paraPx(p);
      const raioExt = c.r + 16 + ANEIS * ESPACO;
      g.fillStyle = COR_AREIA; // limpa as retas onde entram os anéis
      g.beginPath();
      g.arc(c.x, c.y, raioExt, 0, Math.PI * 2);
      g.fill();
      for (let k = 0; k < ANEIS; k++) anel(c.x, c.y, c.r + 16 + k * ESPACO);
    }
  }

  // --- o rastelo ------------------------------------------------------------
  let ultimo = null; // centro do rastelo no último passo
  let dentesAnt = null; // posição de cada dente no último passo

  function comecar(x, y) {
    ultimo = { x, y };
    dentesAnt = null;
  }

  function mover(x, y) {
    if (!ultimo) return;
    const dx = x - ultimo.x;
    const dy = y - ultimo.y;
    const d = Math.hypot(dx, dy);
    if (d < PASSO_MIN) return;
    const nx = -dy / d; // normal: os dentes se espalham de lado ao gesto
    const ny = dx / d;
    const meio = (DENTES - 1) / 2;
    const largura = DENTES * ESPACO + 4;

    // 1. o rastelo alisa a faixa por onde passa (apaga o desenho antigo)
    g.strokeStyle = COR_AREIA;
    g.lineCap = 'butt';
    g.lineWidth = largura;
    g.beginPath();
    g.moveTo(ultimo.x, ultimo.y);
    g.lineTo(x, y);
    g.stroke();

    // 2. e deixa um sulco por dente, emendado com o passo anterior
    const dentes = [];
    for (let k = 0; k < DENTES; k++) {
      const o = (k - meio) * ESPACO;
      const px = x + nx * o;
      const py = y + ny * o;
      const ant = dentesAnt ? dentesAnt[k] : { x: ultimo.x + nx * o, y: ultimo.y + ny * o };
      sulco(ant.x, ant.y, px, py);
      dentes.push({ x: px, y: py });
    }
    dentesAnt = dentes;
    ultimo = { x, y };
  }

  function terminar() {
    ultimo = null;
    dentesAnt = null;
  }

  /** Restaura um rastelado salvo (dataURL). */
  function carregar(dataUrl) {
    return new Promise((ok) => {
      const img = new Image();
      img.onload = () => {
        g.drawImage(img, 0, 0, W, H);
        ok(true);
      };
      img.onerror = () => ok(false);
      img.src = dataUrl;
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
    exportar: () => canvas.toDataURL('image/jpeg', 0.9),
  };
}
