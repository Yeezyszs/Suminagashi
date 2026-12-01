// arvores.js — as árvores do jardim, geradas por código.
//
// Duas espécies que definem o jardim japonês:
//
//   PINHEIRO (kuromatsu, podado no estilo niwaki): tronco curvo e inclinado,
//   galhos quase horizontais, e a folhagem em "nuvens" achatadas na ponta de
//   cada galho — a poda de séculos que dá ao pinheiro japonês aquele desenho.
//
//   BORDO (momiji): tronco curto que se abre em vários galhos, copa em
//   guarda-chuva feita de muitos cachos de folhas miúdas e recortadas.
//
// Como se faz folhagem leve: cada cacho é um punhado de "cartões" (planos
// pequenos) com uma textura de agulhas/folhas recortada por transparência
// (alphaTest). As normais dos cartões apontam para FORA do centro do cacho,
// então a luz contorna a copa como um volume macio, e não como papel.
//
// Desempenho: geramos poucos MODELOS (3 de cada espécie) e cada árvore do
// jardim é uma instância de um deles (InstancedMesh), com giro e escala
// próprios. O VENTO é um balanço no shader (vértice): quanto mais alto, mais
// balança; as folhas ainda tremulam um pouco — custo zero na CPU.

import * as THREE from 'three';

function aleatorio(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- texturas ---------------------------------------------------------------

/** Tufos de agulhas de pinheiro, saindo de baixo, em leque (fundo transparente). */
function texturaAgulhas() {
  const T = 256;
  const c = document.createElement('canvas');
  c.width = c.height = T;
  const g = c.getContext('2d');
  const rnd = aleatorio(5);
  g.lineCap = 'round';
  for (let tufo = 0; tufo < 14; tufo++) {
    const bx = T * (0.18 + rnd() * 0.64);
    const by = T * (0.45 + rnd() * 0.5);
    for (let i = 0; i < 46; i++) {
      const a = -Math.PI / 2 + (rnd() - 0.5) * 2.2;
      const l = T * (0.12 + rnd() * 0.2);
      const v = 60 + rnd() * 70;
      g.strokeStyle = `rgb(${v * 0.62},${v},${v * 0.55})`;
      g.lineWidth = 1.4 + rnd() * 1.2;
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx + Math.cos(a) * l, by + Math.sin(a) * l);
      g.stroke();
    }
  }
  return finalizar(c);
}

/** Folhinhas de bordo (5 a 7 pontas) espalhadas num círculo. */
function texturaFolhasBordo() {
  const T = 256;
  const c = document.createElement('canvas');
  c.width = c.height = T;
  const g = c.getContext('2d');
  const rnd = aleatorio(9);
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * T * 0.42;
    const x = T / 2 + Math.cos(a) * r;
    const y = T / 2 + Math.sin(a) * r;
    const s = T * (0.035 + rnd() * 0.03);
    const v = 150 + rnd() * 105;
    g.fillStyle = `rgb(${v},${v},${v})`; // a cor vem da instância/vértice
    g.save();
    g.translate(x, y);
    g.rotate(rnd() * Math.PI * 2);
    g.beginPath();
    const pontas = rnd() < 0.5 ? 5 : 7;
    for (let k = 0; k <= pontas * 2; k++) {
      const ang = (k / (pontas * 2)) * Math.PI * 2;
      const rr = k % 2 ? s * 0.42 : s;
      g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
    }
    g.closePath();
    g.fill();
    g.restore();
  }
  return finalizar(c);
}

/** Casca do pinheiro velho: placas irregulares separadas por fendas escuras
 *  (desenhadas em alta resolução e com bordas macias — de perto não pixela). */
function texturaCasca() {
  const W = 128;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#2e2620';
  g.fillRect(0, 0, W, H);
  const rnd = aleatorio(3);
  // placas em fileiras desencontradas, cada uma com um tom
  for (let y = -20; y < H; y += 26 + rnd() * 18) {
    for (let x = -10; x < W; x += 22 + rnd() * 16) {
      const w = 18 + rnd() * 14;
      const h = 24 + rnd() * 26;
      const v = 70 + rnd() * 45;
      g.fillStyle = `rgb(${v},${v * 0.86},${v * 0.74})`;
      g.beginPath();
      g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, (rnd() - 0.5) * 0.3, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,240,220,0.08)'; // a luz pega na borda de cima
      g.beginPath();
      g.ellipse(x + w / 2, y + h * 0.35, w * 0.4, h * 0.2, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // repete a borda esquerda na direita (sem costura ao dar a volta no tronco)
  g.drawImage(c, 0, 0, 8, H, W - 8, 0, 8, H);
  const t = finalizar(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function finalizar(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// --- geometria ----------------------------------------------------------------

/** Acumula triângulos (posição, normal, uv, cor) e vira uma BufferGeometry. */
class Acumulador {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.cor = [];
  }
  vert(p, n, uv, c) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(uv[0], uv[1]);
    this.cor.push(c.r, c.g, c.b);
  }
  geometria() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.cor, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** Um tubo que afina (galho/tronco) ao longo de uma curva. */
function tubo(acc, curva, r0, r1, segs, radial, cor) {
  const quadros = curva.computeFrenetFrames(segs, false);
  const aneis = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curva.getPointAt(t);
    const r = r0 + (r1 - r0) * t;
    const anel = [];
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const n = new THREE.Vector3()
        .addScaledVector(quadros.normals[i], Math.cos(a))
        .addScaledVector(quadros.binormals[i], Math.sin(a))
        .normalize();
      anel.push({ p: p.clone().addScaledVector(n, r), n, uv: [k / radial, t * curva.getLength() * 0.8] });
    }
    aneis.push(anel);
  }
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < radial; k++) {
      const a = aneis[i][k], b = aneis[i][k + 1], c = aneis[i + 1][k + 1], d = aneis[i + 1][k];
      for (const v of [a, d, b, b, d, c]) acc.vert(v.p, v.n, v.uv, cor);
    }
  }
}

/**
 * Um cacho de folhagem: `n` cartões dentro de um elipsoide (centro, raios),
 * mais densos em cima; normais "esféricas" (para fora do centro) para a luz
 * contornar o cacho como volume.
 */
function cacho(acc, rnd, centro, raios, n, tam, corBase, variacao, topo = 0.35) {
  const cor = new THREE.Color();
  const lado = new THREE.Vector3();
  const cima = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    // ponto no elipsoide, puxado para a casca e para o alto
    const u = rnd() * 2 - 1;
    const a = rnd() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const r = 0.55 + 0.45 * Math.cbrt(rnd());
    const dir = new THREE.Vector3(s * Math.cos(a), Math.abs(u) * (rnd() < 0.5 + topo ? 1 : -1), s * Math.sin(a));
    const p = new THREE.Vector3(dir.x * raios.x * r, dir.y * raios.y * r, dir.z * raios.z * r).add(centro);
    const nrm = new THREE.Vector3(dir.x / raios.x, dir.y / raios.y + 0.6, dir.z / raios.z).normalize();
    // cartão virado para um lado qualquer, levemente inclinado para cima
    const giro = rnd() * Math.PI * 2;
    lado.set(Math.cos(giro), 0, Math.sin(giro));
    cima.set(-Math.sin(giro) * 0.35 * (rnd() - 0.5), 1, Math.cos(giro) * 0.35 * (rnd() - 0.5)).normalize();
    const inclina = (rnd() - 0.2) * 1.1; // de pé ↔ deitado
    cima.applyAxisAngle(lado, inclina);
    const h = tam * (0.7 + rnd() * 0.6);
    const L = lado.clone().multiplyScalar(h / 2);
    const U = cima.clone().multiplyScalar(h / 2);
    const v = (rnd() - 0.5) * variacao;
    cor.copy(corBase).offsetHSL(v * 0.08, v * 0.1, v * 0.12 + (dir.y > 0 ? 0.03 : -0.05));
    const p00 = p.clone().sub(L).sub(U), p10 = p.clone().add(L).sub(U);
    const p11 = p.clone().add(L).add(U), p01 = p.clone().sub(L).add(U);
    for (const [q, uv] of [[p00, [0, 0]], [p10, [1, 0]], [p11, [1, 1]], [p00, [0, 0]], [p11, [1, 1]], [p01, [0, 1]]]) {
      acc.vert(q, nrm, uv, cor);
    }
  }
}

const curvaDe = (pts) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));

/** Um modelo de pinheiro niwaki: { tronco, folhas } (geometrias). */
function modeloPinheiro(semente) {
  const rnd = aleatorio(semente);
  const tronco = new Acumulador();
  const folhas = new Acumulador();
  const casca = new THREE.Color(0xffffff);
  const verde = new THREE.Color(0xc4d2b4); // tinge de leve o verde da textura
  const H = 2.8 + rnd() * 1.0;
  const inc = rnd() * Math.PI * 2;
  const lx = Math.cos(inc) * (0.5 + rnd() * 0.5);
  const lz = Math.sin(inc) * (0.5 + rnd() * 0.5);
  // tronco em S, inclinado
  const pts = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    pts.push([lx * t + Math.sin(t * 3 + semente) * 0.18 * t, t * H, lz * t + Math.cos(t * 2.4 + semente) * 0.15 * t]);
  }
  const curva = curvaDe(pts);
  tubo(tronco, curva, 0.2, 0.07, 14, 7, casca);
  // galhos quase horizontais, com a nuvem de agulhas na ponta
  const nGalhos = 5 + Math.floor(rnd() * 3);
  for (let i = 0; i < nGalhos; i++) {
    const t = 0.38 + (i / nGalhos) * 0.55 + rnd() * 0.04;
    const base = curva.getPointAt(Math.min(t, 1));
    const a = i * 2.4 + rnd() * 0.8;
    const L = (1.25 - t * 0.7) * (0.9 + rnd() * 0.5);
    const ponta = new THREE.Vector3(Math.cos(a) * L, 0.1 + rnd() * 0.25, Math.sin(a) * L).add(base);
    const meio = base.clone().lerp(ponta, 0.5);
    meio.y -= 0.12;
    tubo(tronco, new THREE.CatmullRomCurve3([base, meio, ponta]), 0.075, 0.03, 6, 5, casca);
    const raio = 0.55 + L * 0.35;
    cacho(folhas, rnd, ponta.clone().add(new THREE.Vector3(0, 0.1, 0)), new THREE.Vector3(raio, 0.24, raio * 0.85), 30, 0.55, verde, 1);
  }
  // a nuvem do topo
  const topo = curva.getPointAt(1);
  cacho(folhas, rnd, topo.clone().add(new THREE.Vector3(0, 0.15, 0)), new THREE.Vector3(0.75, 0.3, 0.7), 34, 0.55, verde, 1);
  return { tronco: tronco.geometria(), folhas: folhas.geometria() };
}

/** Um modelo de bordo: tronco curto, galhos abertos, copa em guarda-chuva. */
function modeloBordo(semente) {
  const rnd = aleatorio(semente);
  const tronco = new Acumulador();
  const folhas = new Acumulador();
  const casca = new THREE.Color(0xc8c0b8); // bordo: casca mais lisa e clara
  const verde = new THREE.Color(0xffffff); // a cor da folha vem da instância
  const H = 1.2 + rnd() * 0.5;
  const tr = curvaDe([[0, 0, 0], [0.05, H * 0.5, -0.03], [0.02, H, 0.04]]);
  tubo(tronco, tr, 0.14, 0.09, 6, 7, casca);
  const topoTronco = tr.getPointAt(1);
  const raioCopa = 2.0 + rnd() * 0.6;
  const altCopa = H + 1.6 + rnd() * 0.6;
  const nGalhos = 4 + Math.floor(rnd() * 2);
  for (let i = 0; i < nGalhos; i++) {
    const a = (i / nGalhos) * Math.PI * 2 + rnd() * 0.5;
    const r = raioCopa * (0.55 + rnd() * 0.25);
    const ponta = new THREE.Vector3(Math.cos(a) * r, altCopa + rnd() * 0.4 - r * 0.15, Math.sin(a) * r);
    const meio = topoTronco.clone().lerp(ponta, 0.45);
    meio.y += 0.35;
    tubo(tronco, new THREE.CatmullRomCurve3([topoTronco, meio, ponta]), 0.08, 0.025, 8, 5, casca);
    // sub-galhos com cachos
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Vector3(
        ponta.x + (rnd() - 0.5) * 1.1,
        ponta.y + (rnd() - 0.3) * 0.5,
        ponta.z + (rnd() - 0.5) * 1.1
      );
      cacho(folhas, rnd, b, new THREE.Vector3(0.75, 0.42, 0.75), 18, 0.62, verde, 1, 0.3);
    }
  }
  // o miolo da copa (para não ficar oco visto de baixo)
  cacho(folhas, rnd, new THREE.Vector3(0, altCopa + 0.25, 0), new THREE.Vector3(raioCopa * 0.8, 0.6, raioCopa * 0.8), 40, 0.7, verde, 1, 0.2);
  return { tronco: tronco.geometria(), folhas: folhas.geometria() };
}

// --- o vento (shader) ---------------------------------------------------------

/** Injeta o balanço do vento no shader do material (uniform compartilhado). */
function comVento(mat, tempo, forca, tremor) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTempo = tempo;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTempo;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          // fase própria de cada árvore (pela posição da instância; nas
          // malhas juntadas, pela posição do próprio vértice)
          #ifdef USE_INSTANCING
          float fase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
          #else
          float fase = position.x * 0.37 + position.z * 0.23;
          #endif
          float h = max(position.y, 0.0);
          float k = h * h * ${forca.toFixed(4)};
          float rajada = 0.6 + 0.4 * sin(uTempo * 0.31 + fase * 0.5);
          transformed.x += sin(uTempo * 1.1 + fase) * k * rajada;
          transformed.z += sin(uTempo * 0.83 + fase * 1.7) * k * 0.6 * rajada;
          // as folhas tremulam (cada cartão com a sua fase)
          transformed += normal * sin(uTempo * 4.3 + position.x * 3.1 + position.z * 2.7) * ${tremor.toFixed(4)};
        }`
      );
  };
  mat.customProgramCacheKey = () => `vento-${forca}-${tremor}`;
}

// --- o bambuzal ---------------------------------------------------------------------

/** Colmo de bambu: verde-amarelado com os NÓS (anel escuro + faixa clara). */
function texturaColmo() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 32, 0);
  gr.addColorStop(0, '#6f8a3e');
  gr.addColorStop(0.45, '#9db45a');
  gr.addColorStop(1, '#61793a');
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 128);
  g.fillStyle = 'rgba(60,70,30,0.8)';
  g.fillRect(0, 120, 32, 4); // o nó
  g.fillStyle = 'rgba(230,235,210,0.45)';
  g.fillRect(0, 112, 32, 6); // o pó branco logo abaixo do nó
  const t = finalizar(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 2.2);
  return t;
}

/** Folhas de bambu: lanças finas pendendo de raminhos, em leque. */
function texturaFolhasBambu() {
  const T = 256;
  const c = document.createElement('canvas');
  c.width = c.height = T;
  const g = c.getContext('2d');
  const rnd = aleatorio(13);
  for (let r = 0; r < 7; r++) {
    const bx = T * (0.2 + rnd() * 0.6);
    const by = T * (0.15 + rnd() * 0.3);
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (0.15 + rnd() * 0.7); // para baixo, em leque
      const L = T * (0.22 + rnd() * 0.16);
      const W = L * 0.13;
      const v = 120 + rnd() * 90;
      g.fillStyle = `rgb(${v * 0.7},${v},${v * 0.5})`;
      g.save();
      g.translate(bx, by);
      g.rotate(a - Math.PI / 2);
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(W, L * 0.4, 0, L);
      g.quadraticCurveTo(-W, L * 0.4, 0, 0);
      g.fill();
      g.restore();
    }
  }
  return finalizar(c);
}

/**
 * O bambuzal: colmos altos e finos (levemente inclinados) com tufos de
 * folhas no alto; tudo junto em duas malhas, balançando com o vento — o
 * bambu é o que mais se mexe no jardim.
 * @param {{x:number,z:number,h:number,r:number,ix:number,iz:number}[]} lista
 * @param {number} chao
 * @param {{value:number}} tempo
 */
function montarBambuzal(lista, chao, tempo) {
  const rnd = aleatorio(77);
  const colmos = new Acumulador();
  const folhas = new Acumulador();
  const branco = new THREE.Color(0xffffff);
  const verde = new THREE.Color(0xd8e2bf);
  for (const b of lista) {
    const topo = new THREE.Vector3(b.x + b.ix * b.h, b.h, b.z + b.iz * b.h);
    const meio = new THREE.Vector3(b.x + b.ix * b.h * 0.45, b.h * 0.5, b.z + b.iz * b.h * 0.45);
    const curva = new THREE.CatmullRomCurve3([new THREE.Vector3(b.x, 0, b.z), meio, topo]);
    tubo(colmos, curva, b.r, b.r * 0.6, 6, 6, branco);
    for (let k = 0; k < 4; k++) {
      const p = curva.getPointAt(0.58 + k * 0.12);
      p.x += (rnd() - 0.5) * 0.5;
      p.z += (rnd() - 0.5) * 0.5;
      cacho(folhas, rnd, p, new THREE.Vector3(0.55, 0.4, 0.55), 9, 0.7, verde, 1, 0.1);
    }
  }
  const matColmo = new THREE.MeshStandardMaterial({ map: texturaColmo(), vertexColors: true, roughness: 0.55, metalness: 0 });
  comVento(matColmo, tempo, 0.0011, 0);
  const matFolhas = new THREE.MeshStandardMaterial({
    map: texturaFolhasBambu(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, metalness: 0,
  });
  comVento(matFolhas, tempo, 0.0011, 0.02);
  const g = new THREE.Group();
  g.position.y = chao;
  g.add(new THREE.Mesh(colmos.geometria(), matColmo), new THREE.Mesh(folhas.geometria(), matFolhas));
  return g;
}

// --- API -----------------------------------------------------------------------

// cores das copas (os bordos variam: verde-claro, verde-amarelado, um vermelho)
const CORES_BORDO = [0x8a9f4e, 0x9aab52, 0x7f9a4a, 0xa4ad58];
const COR_BORDO_OUTONO = 0xb4472e;

/**
 * @param {{x:number,z:number,pinho:boolean,i:number,vermelho?:boolean}[]} lista
 * @param {(x:number,z:number)=>number} alturaChao
 * @returns {{ grupo: THREE.Group, atualizar(t:number): void }}
 */
export function criarArvores(lista, alturaChao) {
  const grupo = new THREE.Group();
  const tempo = { value: 0 };
  const texAgulhas = texturaAgulhas();
  const texBordo = texturaFolhasBordo();
  const texCasca = texturaCasca();

  const matCasca = new THREE.MeshStandardMaterial({ map: texCasca, vertexColors: true, roughness: 1, metalness: 0 });
  comVento(matCasca, tempo, 0.0016, 0);
  const matAgulhas = new THREE.MeshStandardMaterial({
    map: texAgulhas, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, metalness: 0,
  });
  comVento(matAgulhas, tempo, 0.0016, 0.006);
  const matBordo = new THREE.MeshStandardMaterial({
    map: texBordo, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, metalness: 0,
  });
  comVento(matBordo, tempo, 0.0022, 0.012);

  const modelos = {
    pinho: [11, 23, 37].map(modeloPinheiro),
    bordo: [5, 17, 29].map(modeloBordo),
  };

  // agrupa as árvores por modelo → uma InstancedMesh por (modelo × parte)
  const porModelo = new Map();
  for (const t of lista) {
    const tipo = t.pinho ? 'pinho' : 'bordo';
    const k = `${tipo}:${t.i % 3}`;
    if (!porModelo.has(k)) porModelo.set(k, { tipo, var: t.i % 3, itens: [] });
    porModelo.get(k).itens.push(t);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const cor = new THREE.Color();
  for (const { tipo, var: v, itens } of porModelo.values()) {
    const mod = modelos[tipo][v];
    const troncos = new THREE.InstancedMesh(mod.tronco, matCasca, itens.length);
    const folhas = new THREE.InstancedMesh(mod.folhas, tipo === 'pinho' ? matAgulhas : matBordo, itens.length);
    itens.forEach((t, i) => {
      const esc = 0.85 + ((t.i * 0.618) % 1) * 0.35;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.i * 2.39);
      s.set(esc, esc, esc);
      p.set(t.x, alturaChao(t.x, t.z) - 0.02, t.z);
      m.compose(p, q, s);
      troncos.setMatrixAt(i, m);
      folhas.setMatrixAt(i, m);
      if (tipo === 'bordo') {
        cor.setHex(t.vermelho ? COR_BORDO_OUTONO : CORES_BORDO[t.i % CORES_BORDO.length]);
        folhas.setColorAt(i, cor);
      }
    });
    if (folhas.instanceColor) folhas.instanceColor.needsUpdate = true;
    troncos.castShadow = folhas.castShadow = false;
    grupo.add(troncos, folhas);
  }

  return {
    grupo,
    /** Acrescenta o bambuzal (mesmo vento das árvores). */
    bambuzal(lista, chao) {
      grupo.add(montarBambuzal(lista, chao, tempo));
    },
    atualizar(t) {
      tempo.value = t;
    },
  };
}
