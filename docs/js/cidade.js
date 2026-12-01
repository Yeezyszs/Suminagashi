// cidade.js — o mundo em volta: o jardim dentro de Tóquio.
//
// O lote (a casa + o jardim) é cercado por um MURO tradicional — o tsuiji-bei:
// base de pedra, corpo de reboco claro e um telhadinho de telhas cinza em
// cima. Do lado de fora, uma viela estreita de asfalto com as linhas brancas
// nas bordas e os POSTES com a fiação aérea (a imagem mais "Tóquio" que há).
// Depois, o bairro residencial: casas de 2–3 andares coladas umas nas outras,
// telhados de duas águas ou lajes; mais longe, prédios de apartamento; e no
// horizonte, as torres da cidade sumindo na névoa.
//
// Desempenho: tudo é gerado por código (determinístico — o mesmo bairro
// sempre) e JUNTADO em poucas malhas: todas as fachadas numa geometria só
// (uma chamada de desenho), todos os telhados em outra. As janelas são uma
// textura que se repete (4 vãos × 4 andares) e acendem à noite pelo
// emissiveMap — sem nenhuma luz extra na cena.

import * as THREE from 'three';

const ANDAR = 2.9; // m por andar
const VAO = 3.0; // m por vão de janela
const BLOCO_X = 41; // quadra: 4 lotes de 9 m + rua de 5 m
const BLOCO_Z = 27; // quadra: 2 lotes de 11 m + rua de 5 m
const RUA = 5;

/** Gerador pseudoaleatório com semente (mulberry32): o bairro é sempre igual. */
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

// ---------------------------------------------------------------------------
// Texturas: fachadas (cor × janelas) e a máscara das janelas acesas
// ---------------------------------------------------------------------------

/** Fachada que se repete: 4 vãos × 4 andares. `tipo` muda o desenho das
 *  janelas (casa: janelas de correr e varandas; prédio: grade regular com
 *  as lajes das varandas). Devolve { mapa, acesas }. */
function texturaFachada(tipo, semente) {
  const T = 512;
  const C = T / 4; // célula (1 vão × 1 andar)
  const rnd = aleatorio(semente);
  const cor = document.createElement('canvas');
  const luz = document.createElement('canvas');
  cor.width = cor.height = luz.width = luz.height = T;
  const g = cor.getContext('2d');
  const l = luz.getContext('2d');
  // reboco/revestimento claro (a cor de cada prédio vem da cor do vértice)
  g.fillStyle = '#f3f1ec';
  g.fillRect(0, 0, T, T);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(90,85,75,${0.03 + rnd() * 0.05})`;
    g.fillRect(rnd() * T, rnd() * T, 2, 2);
  }
  l.fillStyle = '#000';
  l.fillRect(0, 0, T, T);
  for (let andar = 0; andar < 4; andar++) {
    for (let vao = 0; vao < 4; vao++) {
      const x = vao * C;
      const y = andar * C; // y do canvas desce; v da UV sobe — tanto faz: repete
      let jx, jy, jw, jh, varanda = false;
      if (tipo === 'casa') {
        const r = rnd();
        if (r < 0.18) continue; // parede cega
        if (r < 0.55) [jx, jy, jw, jh] = [x + 18, y + 30, C - 36, 56]; // janela de correr
        else if (r < 0.8) [jx, jy, jw, jh] = [x + 40, y + 34, 48, 40]; // janela pequena
        else {
          [jx, jy, jw, jh] = [x + 14, y + 16, C - 28, C - 26]; // porta de varanda
          varanda = true;
        }
      } else {
        [jx, jy, jw, jh] = [x + 12, y + 20, C - 24, C - 44];
        varanda = rnd() < 0.5;
      }
      // vidro: escuro, com reflexo do céu em cima
      const vidro = g.createLinearGradient(0, jy, 0, jy + jh);
      vidro.addColorStop(0, '#6d7a86');
      vidro.addColorStop(1, '#2a3038');
      g.fillStyle = vidro;
      g.fillRect(jx, jy, jw, jh);
      // caixilho de alumínio e o meio da janela de correr
      g.strokeStyle = '#b9bcbd';
      g.lineWidth = 3;
      g.strokeRect(jx, jy, jw, jh);
      g.beginPath();
      g.moveTo(jx + jw / 2, jy);
      g.lineTo(jx + jw / 2, jy + jh);
      g.stroke();
      if (varanda) {
        // grade da varanda na frente da metade de baixo
        g.fillStyle = 'rgba(205,205,200,0.92)';
        g.fillRect(x + 6, jy + jh * 0.55, C - 12, jh * 0.45 + 6);
        g.strokeStyle = 'rgba(120,120,118,0.8)';
        g.lineWidth = 2;
        for (let k = x + 10; k < x + C - 8; k += 7) {
          g.beginPath();
          g.moveTo(k, jy + jh * 0.55);
          g.lineTo(k, jy + jh + 6);
          g.stroke();
        }
      }
      if (tipo !== 'casa') {
        // a laje do andar (a faixa clara das varandas dos prédios)
        g.fillStyle = 'rgba(225,223,216,1)';
        g.fillRect(x, y + C - 10, C, 10);
      }
      // à noite: umas janelas acesas (quente ou fria), outras escuras
      const p = rnd();
      if (p < 0.42) {
        l.fillStyle = p < 0.3 ? '#ffd29a' : '#dfe8ff';
        const meia = varanda ? jh * 0.55 : jh;
        l.fillRect(jx + 2, jy + 2, jw - 4, meia - 4);
      }
    }
  }
  const mapa = new THREE.CanvasTexture(cor);
  mapa.colorSpace = THREE.SRGBColorSpace;
  const acesas = new THREE.CanvasTexture(luz);
  acesas.colorSpace = THREE.SRGBColorSpace;
  for (const t of [mapa, acesas]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }
  return { mapa, acesas };
}

/** Reboco do muro: claro, levemente manchado pela chuva perto da base. */
function texturaReboco() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ece5d3';
  g.fillRect(0, 0, 256, 128);
  const rnd = aleatorio(7);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(120,105,80,${rnd() * 0.05})`;
    g.fillRect(rnd() * 256, rnd() * 128, 3 + rnd() * 6, 2 + rnd() * 4);
  }
  const chuva = g.createLinearGradient(0, 90, 0, 128);
  chuva.addColorStop(0, 'rgba(110,100,80,0)');
  chuva.addColorStop(1, 'rgba(110,100,80,0.25)');
  g.fillStyle = chuva;
  g.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Telhas (kawara): fileiras onduladas cinza-escuro. */
function texturaTelhas() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#4d5055';
  g.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 16) {
    const gr = g.createLinearGradient(x, 0, x + 16, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.35)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    gr.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = gr;
    g.fillRect(x, 0, 16, 128);
  }
  for (let y = 0; y < 128; y += 32) {
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(0, y, 128, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// Construtor de geometria: junta muitos quadriláteros numa malha só
// ---------------------------------------------------------------------------

class Malha {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.cor = [];
  }

  /** Triângulo com normal plana (a, b, c no sentido anti-horário de fora). */
  tri(a, b, c, uvs, cor) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const n = Math.hypot(nx, ny, nz) || 1;
    nx /= n; ny /= n; nz /= n;
    for (const p of [a, b, c]) this.pos.push(p[0], p[1], p[2]);
    for (let k = 0; k < 3; k++) this.nor.push(nx, ny, nz);
    for (const t of uvs || [[0, 0], [0, 0], [0, 0]]) this.uv.push(t[0], t[1]);
    for (let k = 0; k < 3; k++) this.cor.push(cor.r, cor.g, cor.b);
  }

  quad(a, b, c, d, uvs, cor) {
    const u = uvs || [[0, 0], [1, 0], [1, 1], [0, 1]];
    this.tri(a, b, c, [u[0], u[1], u[2]], cor);
    this.tri(a, c, d, [u[0], u[2], u[3]], cor);
  }

  /** As 4 paredes de um bloco, com UV em metros (vãos × andares) para a
   *  textura de janelas repetir na escala certa. */
  paredes(x0, x1, y0, y1, z0, z1, cor, du = 0, dv = 0) {
    const U = (m) => m / (VAO * 4) + du;
    const V = (m) => m / (ANDAR * 4) + dv;
    const h = y1 - y0;
    const lado = (a, b, c, d, len, desl) =>
      this.quad(a, b, c, d, [[U(desl), V(0)], [U(desl + len), V(0)], [U(desl + len), V(h)], [U(desl), V(h)]], cor);
    const w = x1 - x0;
    const p = z1 - z0;
    lado([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], w, 0);
    lado([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], p, w);
    lado([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], w, w + p);
    lado([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], p, 2 * w + p);
  }

  /** Caixa inteira (sem textura): topo + lados. */
  caixa(x0, x1, y0, y1, z0, z1, cor) {
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], null, cor);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], null, cor);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], null, cor);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], null, cor);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], null, cor);
  }

  /** Telhado de duas águas sobre o retângulo, cumeeira no eixo mais longo,
   *  com beiral `o`; os oitões (triângulos) na cor da parede. */
  duasAguas(x0, x1, z0, z1, y, alt, o, corTelhado, corParede) {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const yr = y + alt;
    if (x1 - x0 >= z1 - z0) {
      this.quad([x0 - o, y, z1 + o], [x1 + o, y, z1 + o], [x1 + o, yr, cz], [x0 - o, yr, cz], null, corTelhado);
      this.quad([x1 + o, y, z0 - o], [x0 - o, y, z0 - o], [x0 - o, yr, cz], [x1 + o, yr, cz], null, corTelhado);
      this.tri([x0, y, z0], [x0, y, z1], [x0, yr, cz], null, corParede);
      this.tri([x1, y, z1], [x1, y, z0], [x1, yr, cz], null, corParede);
    } else {
      this.quad([x1 + o, y, z1 + o], [x1 + o, y, z0 - o], [cx, yr, z0 - o], [cx, yr, z1 + o], null, corTelhado);
      this.quad([x0 - o, y, z0 - o], [x0 - o, y, z1 + o], [cx, yr, z1 + o], [cx, yr, z0 - o], null, corTelhado);
      this.tri([x0, y, z1], [x1, y, z1], [cx, yr, z1], null, corParede);
      this.tri([x1, y, z0], [x0, y, z0], [cx, yr, z0], null, corParede);
    }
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

// paletas (sRGB → linear pela THREE.Color)
// Tóquio residencial: brancos, cinzas claros, bege discreto, um marrom de
// revestimento aqui e ali
const CORES_CASA = [0xeeeeea, 0xdfdedb, 0xd2d2cf, 0xe8e4da, 0xc4c2bd, 0xd9dcdc, 0xcfccc4, 0xa7a29a, 0xe3e1dc, 0xbfc4c6];
const CORES_PREDIO = [0xdcdcd8, 0xcac9c4, 0xbab9b4, 0xe4e3df, 0xaeb0b0, 0xcfccc5];
const CORES_TORRE = [0x9aa1a8, 0xb3b7ba, 0x8d949b, 0xc2c4c4, 0x7f878f];
const CORES_TELHADO = [0x4a5058, 0x5a4b3f, 0x5f6266, 0x3f4a4a, 0x6b5a4a, 0x55595e];

/**
 * Cria o mundo em volta do lote.
 * @param {{x0:number,x1:number,z0:number,z1:number}} lote - retângulo do muro
 * @param {number} chao - altura do chão do jardim
 * @returns {{ grupo, noite(n:number) }}
 */
export function criarCidade(lote, chao) {
  const grupo = new THREE.Group();
  grupo.name = 'cidade';
  const rnd = aleatorio(2024);
  const cor = (hex) => new THREE.Color(hex);
  const escolher = (lista) => lista[Math.floor(rnd() * lista.length)];

  // --- chão da cidade, a viela e as ruas ------------------------------------
  const chaoCidade = new THREE.Mesh(
    new THREE.PlaneGeometry(1800, 1800),
    new THREE.MeshStandardMaterial({ color: 0x77746e, roughness: 1, metalness: 0 })
  );
  chaoCidade.rotation.x = -Math.PI / 2;
  chaoCidade.position.y = chao - 0.12;
  grupo.add(chaoCidade);

  const asfalto = new Malha();
  const linhas = new Malha();
  const corAsfalto = cor(0x4e4f51);
  const corLinha = cor(0xe8e6df);
  const faixa = (x0, x1, z0, z1, y, m, c) =>
    m.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], null, c);

  // a viela em volta do muro (5 m), com as linhas brancas nas duas bordas
  const E = 0.45; // espessura do muro
  const L = { x0: lote.x0 - E, x1: lote.x1 + E, z0: lote.z0 - E, z1: lote.z1 + E };
  const V = { x0: L.x0 - RUA, x1: L.x1 + RUA, z0: L.z0 - RUA, z1: L.z1 + RUA };
  const yA = chao - 0.06;
  faixa(V.x0, V.x1, V.z0, L.z0, yA, asfalto, corAsfalto);
  faixa(V.x0, V.x1, L.z1, V.z1, yA, asfalto, corAsfalto);
  faixa(V.x0, L.x0, L.z0, L.z1, yA, asfalto, corAsfalto);
  faixa(L.x1, V.x1, L.z0, L.z1, yA, asfalto, corAsfalto);
  const yL = chao - 0.05;
  for (const d of [0.35, RUA - 0.35]) {
    const a = { x0: L.x0 - d, x1: L.x1 + d, z0: L.z0 - d, z1: L.z1 + d };
    faixa(a.x0, a.x1, a.z0 - 0.06, a.z0 + 0.06, yL, linhas, corLinha);
    faixa(a.x0, a.x1, a.z1 - 0.06, a.z1 + 0.06, yL, linhas, corLinha);
    faixa(a.x0 - 0.06, a.x0 + 0.06, a.z0, a.z1, yL, linhas, corLinha);
    faixa(a.x1 - 0.06, a.x1 + 0.06, a.z0, a.z1, yL, linhas, corLinha);
  }

  // área reservada ao lote + viela (nada da cidade entra aqui)
  const R = { x0: V.x0 - 1, x1: V.x1 + 1, z0: V.z0 - 1, z1: V.z1 + 1 };
  const cruza = (x0, x1, z0, z1) => x1 > R.x0 && x0 < R.x1 && z1 > R.z0 && z0 < R.z1;
  const centro = { x: (lote.x0 + lote.x1) / 2, z: (lote.z0 + lote.z1) / 2 };
  const dist = (x, z) => Math.hypot(x - centro.x, z - centro.z);

  // --- o bairro: quadras de lotes, casas perto, prédios mais longe -----------
  const fachCasa = texturaFachada('casa', 11);
  const fachPredio = texturaFachada('predio', 23);
  const casas = new Malha();
  const predios = new Malha();
  const telhados = new Malha();
  const RAIO_CASAS = 85;
  const RAIO_PREDIOS = 230;

  for (let bi = -7; bi <= 6; bi++) {
    for (let bj = -9; bj <= 9; bj++) {
      const bx0 = bi * BLOCO_X;
      const bz0 = bj * BLOCO_Z;
      const bx1 = bx0 + BLOCO_X - RUA;
      const bz1 = bz0 + BLOCO_Z - RUA;
      const dBloco = dist((bx0 + bx1) / 2, (bz0 + bz1) / 2);
      if (dBloco > RAIO_PREDIOS) continue;
      // as ruas da quadra (abaixo e à esquerda dela)
      if (!cruza(bx0, bx1 + RUA, bz1, bz1 + RUA)) faixa(bx0, bx1 + RUA, bz1, bz1 + RUA, chao - 0.08, asfalto, corAsfalto);
      if (!cruza(bx1, bx1 + RUA, bz0, bz1)) faixa(bx1, bx1 + RUA, bz0, bz1, chao - 0.08, asfalto, corAsfalto);

      // perto: só casas; no anel do meio, casas com prédios espalhados
      // (o bairro residencial de Tóquio é baixo, com um "mansion" aqui e ali)
      if (dBloco < RAIO_CASAS || rnd() < 0.6) {
        // 4 × 2 lotes de casa: 2–3 andares, coladas, recuos variados
        for (let li = 0; li < 4; li++) {
          for (let lj = 0; lj < 2; lj++) {
            const px0 = bx0 + li * 9;
            const pz0 = bz0 + lj * 11;
            if (cruza(px0, px0 + 9, pz0, pz0 + 11)) continue;
            if (rnd() < 0.08) continue; // um estacionamento, um terreno vazio
            const w = 6.2 + rnd() * 2.2;
            const d = 7.5 + rnd() * 2.4;
            const x0 = px0 + (9 - w) * rnd();
            const z0 = pz0 + (lj ? 11 - d - 0.3 : 0.3);
            const apto = rnd() < 0.14; // um pequeno "mansion" no meio das casas
            const andares = apto ? 4 + Math.floor(rnd() * 3) : 2 + (rnd() < 0.35 ? 1 : 0);
            const h = andares * ANDAR + 0.3;
            const cParede = cor(escolher(CORES_CASA));
            const m = apto ? predios : casas;
            m.paredes(x0, x0 + w, chao, chao + h, z0, z0 + d, cParede, Math.floor(rnd() * 4) / 4, Math.floor(rnd() * 4) / 4);
            if (!apto && rnd() < 0.72) {
              telhados.duasAguas(x0, x0 + w, z0, z0 + d, chao + h, 1.3 + rnd() * 0.9, 0.45, cor(escolher(CORES_TELHADO)), cParede);
            } else {
              const cTopo = cor(0x8d8a84);
              telhados.quad([x0, chao + h, z0 + d], [x0 + w, chao + h, z0 + d], [x0 + w, chao + h, z0], [x0, chao + h, z0], null, cTopo);
              // a caixa d'água / casa de máquinas no topo
              if (rnd() < 0.6) {
                const bx = x0 + 1 + rnd() * (w - 3);
                const bz = z0 + 1 + rnd() * (d - 3);
                telhados.caixa(bx, bx + 1.6, chao + h, chao + h + 1.2, bz, bz + 1.4, cor(0xb0aca4));
              }
            }
          }
        }
      } else {
        // prédios de apartamento: 1 ou 2 por quadra, 5–12 andares
        const n = 1 + Math.floor(rnd() * 2);
        for (let k = 0; k < n; k++) {
          const w = Math.min(12 + rnd() * 10, (BLOCO_X - RUA) / n - 1.5);
          const d = 9 + rnd() * 6;
          const x0 = bx0 + (k / n) * (BLOCO_X - RUA) + rnd() * 2;
          const z0 = bz0 + rnd() * (BLOCO_Z - RUA - d);
          const x1 = Math.min(x0 + w, bx1);
          if (x1 - x0 < 6) continue;
          const h = (5 + Math.floor(rnd() * 8)) * ANDAR;
          predios.paredes(x0, x1, chao, chao + h, z0, z0 + d, cor(escolher(CORES_PREDIO)), Math.floor(rnd() * 4) / 4, 0);
          telhados.quad([x0, chao + h, z0 + d], [x1, chao + h, z0 + d], [x1, chao + h, z0], [x0, chao + h, z0], null, cor(0x8a8781));
          if (rnd() < 0.7) telhados.caixa(x0 + 2, x0 + 5, chao + h, chao + h + 2.2, z0 + 2, z0 + 5, cor(0xa9a59d));
        }
      }
    }
  }

  // --- o horizonte: torres de escritório no fim da névoa ---------------------
  const torres = new Malha();
  for (let i = 0; i < 150; i++) {
    const a = rnd() * Math.PI * 2;
    const r = RAIO_PREDIOS + 20 + Math.pow(rnd(), 0.7) * 300;
    const cx = centro.x + Math.cos(a) * r;
    const cz = centro.z + Math.sin(a) * r;
    // os distritos de arranha-céus se concentram em alguns lados
    const distrito = Math.max(0, Math.cos(a - 0.6)) + Math.max(0, Math.cos(a + 2.4)) * 0.7;
    const h = (12 + rnd() * 20 + distrito * rnd() * 30) * ANDAR * 0.8;
    const w = 18 + rnd() * 22;
    const d = 16 + rnd() * 18;
    torres.paredes(cx - w / 2, cx + w / 2, chao, chao + h, cz - d / 2, cz + d / 2, cor(escolher(CORES_TORRE)), rnd(), 0);
    telhados.quad([cx - w / 2, chao + h, cz + d / 2], [cx + w / 2, chao + h, cz + d / 2], [cx + w / 2, chao + h, cz - d / 2], [cx - w / 2, chao + h, cz - d / 2], null, cor(0x6e7276));
  }
  // uma torre de transmissão de treliça, branca, lá longe (silhueta)
  const antena = new THREE.Group();
  {
    const matAntena = new THREE.MeshStandardMaterial({ color: 0xd9dcde, roughness: 0.8, metalness: 0.1 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(4, 16, 200, 6, 1, true), matAntena);
    base.position.y = 100;
    const meio = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 4, 180, 6, 1, true), matAntena);
    meio.position.y = 290;
    const obs = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 14, 12), matAntena);
    obs.position.y = 210;
    const ponta = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 2.5, 90, 6), matAntena);
    ponta.position.y = 425;
    antena.add(base, meio, obs, ponta);
    antena.position.set(centro.x + Math.cos(0.75) * 420, chao, centro.z + Math.sin(0.75) * 420);
    grupo.add(antena);
  }

  // materiais: fachada (cor do vértice × janelas) + janelas acesas à noite
  const matFachada = (f) =>
    new THREE.MeshStandardMaterial({
      map: f.mapa,
      vertexColors: true,
      emissive: 0xffffff,
      emissiveMap: f.acesas,
      emissiveIntensity: 0,
      roughness: 0.92,
      metalness: 0,
    });
  const matCasas = matFachada(fachCasa);
  const matPredios = matFachada(fachPredio);
  const matTorres = matFachada(fachPredio);
  const matTelhados = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const matLiso = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  grupo.add(
    new THREE.Mesh(casas.geometria(), matCasas),
    new THREE.Mesh(predios.geometria(), matPredios),
    new THREE.Mesh(torres.geometria(), matTorres),
    new THREE.Mesh(telhados.geometria(), matTelhados),
    new THREE.Mesh(asfalto.geometria(), matLiso),
    new THREE.Mesh(linhas.geometria(), matLiso)
  );

  // --- o MURO (tsuiji-bei) e o portão ---------------------------------------
  const matBase = new THREE.MeshStandardMaterial({ color: 0x7d7a72, roughness: 1, metalness: 0 });
  const texReboco = texturaReboco();
  const texTelha = texturaTelhas();
  const ALT_BASE = 0.4;
  const ALT_REBOCO = 1.75;
  const yTopo = chao + ALT_BASE + ALT_REBOCO;
  const PORTAO = { z0: -1.5, z1: 1.5 }; // vão do portão no lado oeste (x0)

  /** Um trecho reto de muro entre (ax, az) e (bx, bz). */
  function trechoMuro(ax, az, bx, bz) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) return;
    const t = new THREE.Group();
    t.position.set((ax + bx) / 2, 0, (az + bz) / 2);
    t.rotation.y = -Math.atan2(bz - az, bx - ax);
    const base = new THREE.Mesh(new THREE.BoxGeometry(len, ALT_BASE, E + 0.08), matBase);
    base.position.y = chao + ALT_BASE / 2;
    const texR = texReboco.clone();
    texR.needsUpdate = true;
    texR.repeat.set(len / 4, 1);
    const reboco = new THREE.Mesh(
      new THREE.BoxGeometry(len, ALT_REBOCO, E),
      new THREE.MeshStandardMaterial({ map: texR, roughness: 0.95, metalness: 0 })
    );
    reboco.position.y = chao + ALT_BASE + ALT_REBOCO / 2;
    t.add(base, reboco, telhadinho(len, yTopo, E + 0.5, 0.3));
    grupo.add(t);
  }

  /** O telhadinho de telhas sobre o muro (seção triangular + cumeeira). */
  function telhadinho(len, y, larg, alt) {
    const g = new THREE.Group();
    const forma = new THREE.Shape();
    forma.moveTo(-larg / 2, 0);
    forma.lineTo(larg / 2, 0);
    forma.lineTo(0, alt);
    forma.closePath();
    const tex = texTelha.clone();
    tex.needsUpdate = true;
    tex.repeat.set(len / 1.2, 1);
    const geo = new THREE.ExtrudeGeometry(forma, { depth: len, bevelEnabled: false });
    geo.translate(0, 0, -len / 2);
    geo.rotateY(Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 }));
    m.position.y = y;
    const cumeeira = new THREE.Mesh(new THREE.BoxGeometry(len + 0.1, 0.1, 0.16), matBase);
    cumeeira.material = new THREE.MeshStandardMaterial({ color: 0x3c3e42, roughness: 0.8, metalness: 0 });
    cumeeira.position.y = y + alt;
    g.add(m, cumeeira);
    return g;
  }

  const { x0, x1, z0, z1 } = lote;
  trechoMuro(x0, z0, x1, z0);
  trechoMuro(x1, z0, x1, z1);
  trechoMuro(x1, z1, x0, z1);
  trechoMuro(x0, z1, x0, PORTAO.z1);
  trechoMuro(x0, PORTAO.z0, x0, z0);

  // o portão (de madeira escura, com telhado próprio, fechado)
  {
    const matPortao = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.85, metalness: 0 });
    const p = new THREE.Group();
    p.position.set(x0, 0, 0);
    const largura = PORTAO.z1 - PORTAO.z0;
    for (const s of [-1, 1]) {
      const pilar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.75, 0.32), matPortao);
      pilar.position.set(0, chao + 1.375, (s * largura) / 2);
      p.add(pilar);
      // as duas folhas da porta, com tábuas verticais
      const folha = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.2, largura / 2 - 0.18), matPortao);
      folha.position.set(0, chao + 1.15, (s * largura) / 4);
      p.add(folha);
    }
    const viga = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, largura + 0.7), matPortao);
    viga.position.y = chao + 2.62;
    p.add(viga);
    const tel = telhadinho(largura + 1.6, chao + 2.75, 1.9, 0.75);
    tel.rotation.y = Math.PI / 2;
    p.add(tel);
    grupo.add(p);
  }

  // --- postes com a fiação aérea ---------------------------------------------
  const matPoste = new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.9, metalness: 0 });
  const geoPoste = new THREE.CylinderGeometry(0.13, 0.18, 10, 7);
  geoPoste.translate(0, 5, 0);
  const geoBraco = new THREE.BoxGeometry(1.6, 0.1, 0.1);
  const postes = [];
  const pontosPostes = [];
  const lados = [
    [V.x0 + 0.55, V.z0 + 0.55, V.x1 - 0.55, V.z0 + 0.55],
    [V.x1 - 0.55, V.z0 + 0.55, V.x1 - 0.55, V.z1 - 0.55],
    [V.x1 - 0.55, V.z1 - 0.55, V.x0 + 0.55, V.z1 - 0.55],
    [V.x0 + 0.55, V.z1 - 0.55, V.x0 + 0.55, V.z0 + 0.55],
  ];
  for (const [ax, az, bx, bz] of lados) {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 24));
    for (let k = 0; k < n; k++) pontosPostes.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, Math.atan2(bz - az, bx - ax)]);
  }
  const matrizes = [];
  const mt = new THREE.Matrix4();
  for (const [x, z, ang] of pontosPostes) {
    const poste = new THREE.Mesh(geoPoste, matPoste);
    poste.position.set(x, chao, z);
    postes.push(poste);
    mt.makeRotationY(-ang + Math.PI / 2).setPosition(x, chao + 9.2, z);
    matrizes.push(mt.clone());
    mt.makeRotationY(-ang + Math.PI / 2).setPosition(x, chao + 8.4, z);
    matrizes.push(mt.clone());
  }
  const instPostes = new THREE.InstancedMesh(geoPoste, matPoste, postes.length);
  postes.forEach((p, i) => {
    p.updateMatrix();
    instPostes.setMatrixAt(i, p.matrix);
  });
  const instBracos = new THREE.InstancedMesh(geoBraco, matPoste, matrizes.length);
  matrizes.forEach((m, i) => instBracos.setMatrixAt(i, m));
  grupo.add(instPostes, instBracos);

  // os fios: de poste a poste, 4 por vão, com a barriga da gravidade
  const fios = [];
  const ida = pontosPostes.length;
  for (let i = 0; i < ida; i++) {
    const [ax, az] = pontosPostes[i];
    const [bx, bz] = pontosPostes[(i + 1) % ida];
    const len = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / (len || 1);
    const nz = (bx - ax) / (len || 1);
    for (const [y, lado] of [[9.2, -0.7], [9.2, 0.7], [8.4, -0.7], [8.4, 0.5]]) {
      const barriga = 0.35 + len * 0.012;
      let ant = null;
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        const p = [ax + (bx - ax) * t + nx * lado, chao + y - barriga * 4 * t * (1 - t), az + (bz - az) * t + nz * lado];
        if (ant) fios.push(...ant, ...p);
        ant = p;
      }
    }
  }
  const geoFios = new THREE.BufferGeometry();
  geoFios.setAttribute('position', new THREE.Float32BufferAttribute(fios, 3));
  grupo.add(new THREE.LineSegments(geoFios, new THREE.LineBasicMaterial({ color: 0x2a2a2a })));

  // --- luzes da rua: luminária nos postes e uma máquina de bebidas -----------
  const matLuzRua = new THREE.MeshStandardMaterial({ color: 0xdedede, emissive: 0xfff3dc, emissiveIntensity: 0, roughness: 0.6 });
  const geoLum = new THREE.BoxGeometry(0.55, 0.12, 0.25);
  const lums = new THREE.InstancedMesh(geoLum, matLuzRua, Math.ceil(pontosPostes.length / 2));
  let nl = 0;
  pontosPostes.forEach(([x, z], i) => {
    if (i % 2) return;
    // a luminária fica virada para a viela (para dentro, na direção do muro)
    const dx = centro.x - x;
    const dz = centro.z - z;
    const dl = Math.hypot(dx, dz) || 1;
    mt.makeTranslation(x + (dx / dl) * 0.6, chao + 6.2, z + (dz / dl) * 0.6);
    lums.setMatrixAt(nl++, mt);
  });
  lums.count = nl;
  grupo.add(lums);
  const maquina = new THREE.Group();
  {
    const corpo = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.83, 1.0), new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.5 }));
    corpo.position.y = chao + 0.915;
    const vitrine = new THREE.Mesh(
      new THREE.PlaneGeometry(0.85, 0.9),
      new THREE.MeshStandardMaterial({ color: 0xcfd8e2, emissive: 0xe8f1ff, emissiveIntensity: 0.15, roughness: 0.3 })
    );
    vitrine.rotation.y = Math.PI / 2;
    vitrine.position.set(0.41, chao + 1.3, 0);
    maquina.add(corpo, vitrine);
    // do outro lado da viela, em frente ao portão, virada para ele (+X)
    maquina.position.set(V.x0 + 0.9, 0, PORTAO.z1 + 2.2);
    maquina.userData.vitrine = vitrine.material;
    grupo.add(maquina);
  }

  // nada da cidade projeta/recebe a sombra do sol (o mapa de sombra é da casa)
  grupo.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });

  /** n ∈ [0, 1]: 0 = dia, 1 = noite fechada. Acende janelas e a rua. */
  function noite(n) {
    const k = Math.max(0, n);
    matCasas.emissiveIntensity = k * 0.9;
    matPredios.emissiveIntensity = k * 0.9;
    matTorres.emissiveIntensity = k * 1.1;
    matLuzRua.emissiveIntensity = k * 2.2;
    maquina.userData.vitrine.emissiveIntensity = 0.15 + k * 1.6;
  }

  return { grupo, noite };
}
