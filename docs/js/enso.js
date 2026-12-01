// enso.js — o círculo zen (円相): UM traço de pincel, sem retoque.
//
// O papel na mesa do pavilhão É este canvas (vira a textura dele). Só se faz
// um traço por folha: soltou, está pronto — o ensō é sobre aceitar o gesto
// como ele saiu. "Nova folha" recomeça.
//
// O pincel é feito de CERDAS: cada uma deixa sua linha fina, e juntas formam o
// traço largo. A tinta vai acabando ao longo do caminho e as cerdas secam em
// momentos diferentes — por isso o fim do círculo se abre em fios (o kasure,
// o "pincel seco"), que é a assinatura do ensō. A velocidade afina o traço.

const LADO = 1024; // px do papel
const CERDAS = 22;
const LARG_BASE = 54; // px: espessura do traço em velocidade média
const LARG_MIN = 22;
const LARG_MAX = 74;
const VEL_REF = 2200; // px/s em que o traço chega ao mais fino
const ALCANCE_TINTA = 2600; // px de traço até a tinta acabar de vez
const COR_SUMI = '22,18,14';

function ruido(i, j) {
  const n = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

export function criarEnso() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LADO;
  const g = canvas.getContext('2d');

  // cada cerda: posição através do pincel, quando seca, quanto pesa, e o
  // seu "ritmo" de falhar (falhas longas e suaves, não um tracejado)
  const cerdas = Array.from({ length: CERDAS }, (_, i) => ({
    o: i / (CERDAS - 1) - 0.5,
    seca: 0.12 + 0.75 * ruido(i, 3), // fração de tinta em que a cerda seca
    peso: 0.7 + 0.6 * ruido(i, 7),
    freq: 0.012 + 0.03 * ruido(i, 11), // por px de traço: fios de ~30–90 px
    fase: ruido(i, 13) * 6.28,
  }));
  const SUBPASSO = 4; // px: o traço é desenhado em passinhos (sem emendas)

  let pronto = false; // já houve o traço desta folha
  let ultimo = null; // { x, y, t, w }
  let pontas = null; // posição de cada cerda no passo anterior
  let percorrido = 0;
  let passo = 0;

  /** Papel washi: off-white quente, fibras finas, leve vinheta. */
  function papel() {
    g.fillStyle = '#f1ebdc';
    g.fillRect(0, 0, LADO, LADO);
    for (let i = 0; i < 2600; i++) {
      const x = ruido(i, 1) * LADO;
      const y = ruido(i, 2) * LADO;
      g.strokeStyle = `rgba(150,132,100,${0.04 + 0.06 * ruido(i, 4)})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 4 + ruido(i, 5) * 14, y + (ruido(i, 6) - 0.5) * 4);
      g.stroke();
    }
    const v = g.createRadialGradient(LADO / 2, LADO / 2, LADO * 0.3, LADO / 2, LADO / 2, LADO * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(120,96,60,0.12)');
    g.fillStyle = v;
    g.fillRect(0, 0, LADO, LADO);
  }

  function novaFolha() {
    papel();
    pronto = false;
    ultimo = null;
    pontas = null;
  }

  function comecar(x, y) {
    if (pronto) return; // um traço por folha
    ultimo = { x, y, t: performance.now(), w: LARG_BASE };
    pontas = null;
    percorrido = 0;
    passo = 0;
    // o pincel pousa: uma mancha macia onde a tinta encosta primeiro
    g.fillStyle = `rgba(${COR_SUMI},0.82)`;
    g.beginPath();
    g.arc(x, y, LARG_BASE * 0.42, 0, Math.PI * 2);
    g.fill();
  }

  function mover(x, y) {
    if (!ultimo || pronto) return;
    const dx = x - ultimo.x;
    const dy = y - ultimo.y;
    const d = Math.hypot(dx, dy);
    if (d < 3) return;
    const agora = performance.now();
    const vel = (d / Math.max(1, agora - ultimo.t)) * 1000;
    // espessura: lento engrossa, rápido afina (suavizada p/ não tremer)
    const alvo = Math.max(LARG_MIN, Math.min(LARG_MAX, LARG_MAX - (vel / VEL_REF) * (LARG_MAX - LARG_MIN)));
    const w1 = ultimo.w + (alvo - ultimo.w) * 0.35;
    const nx = -dy / d;
    const ny = dx / d;
    // o segmento vira passinhos curtos (a curva flui); cada cerda risca UM
    // caminho contínuo por eles — traços separados sobrepunham as pontas e
    // deixavam emendas/listras
    const n = Math.max(1, Math.ceil(d / SUBPASSO));
    const pts = [];
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      percorrido += d / n;
      pts.push({
        x: ultimo.x + dx * t,
        y: ultimo.y + dy * t,
        w: ultimo.w + (w1 - ultimo.w) * t,
        tinta: Math.max(0, 1 - percorrido / ALCANCE_TINTA),
        perc: percorrido,
      });
    }
    const tintaMeio = pts[pts.length >> 1].tinta;
    const novas = [];
    // ponta RETA: os caminhos de dois movimentos seguidos se encontram sem
    // sobrepor (pontas redondas dobravam a tinta na emenda → "escadinha")
    g.lineCap = 'butt';
    g.lineJoin = 'round';
    for (let i = 0; i < CERDAS; i++) {
      const c = cerdas[i];
      let ant = pontas ? pontas[i] : null;
      let aberto = false;
      g.beginPath();
      for (const q of pts) {
        const px = q.x + nx * c.o * q.w;
        const py = q.y + ny * c.o * q.w;
        // a cerda seca quando a tinta cai abaixo do seu limiar; perto disso,
        // falha em trechos LONGOS e suaves (um ritmo por cerda) — daí nascem
        // os fios do pincel seco, em vez de um tracejado
        const quaseSeca = q.tinta < c.seca + 0.14;
        const ritmo = 0.5 + 0.5 * Math.sin(q.perc * c.freq + c.fase);
        const tinge = q.tinta >= c.seca && !(quaseSeca && ritmo < 0.55);
        if (tinge) {
          if (!aberto) g.moveTo(ant ? ant.x : px, ant ? ant.y : py);
          g.lineTo(px, py);
          aberto = true;
        } else aberto = false;
        ant = { x: px, y: py };
      }
      novas.push(ant);
      const alfa = (0.3 + 0.5 * Math.min(1, tintaMeio * 1.6)) * c.peso;
      g.strokeStyle = `rgba(${COR_SUMI},${Math.min(0.85, alfa)})`;
      g.lineWidth = (pts[0].w / CERDAS) * 1.9;
      g.stroke();
    }
    pontas = novas;
    passo++;
    ultimo = { x, y, t: agora, w: w1 };
  }

  function terminar() {
    if (!ultimo) return;
    ultimo = null;
    pontas = null;
    pronto = true; // a folha tem o seu ensō
  }

  function carregar(dataUrl) {
    return new Promise((ok) => {
      const img = new Image();
      img.onload = () => {
        g.drawImage(img, 0, 0, LADO, LADO);
        pronto = true;
        ok(true);
      };
      img.onerror = () => ok(false);
      img.src = dataUrl;
    });
  }

  novaFolha();
  return {
    canvas,
    comecar,
    mover,
    terminar,
    refazer: novaFolha,
    carregar,
    exportar: () => canvas.toDataURL('image/png'),
    get pronto() {
      return pronto;
    },
  };
}
