// jardim.js — o JARDIM do templo: o mundo do lado de fora do shoji.
//
// A casa (o ateliê/templo) abre para uma varanda (engawa) e, dela, para um
// jardim japonês FIXO e "moldado": lago com ponte arqueada, caminho de pedras
// (tobi-ishi), bambuzal, lanternas de pedra (tōrō), árvores — e LUGARES para
// as técnicas de arte. Dois já estão vivos:
//   - o KARESANSUI (jardim seco): o canteiro de areia que se rastela;
//   - o ENSŌ: o papel sobre a mesa do pavilhão, para o círculo de um traço.
// Os outros são VAGAS — plataformas de pedra reservadas, com uma lanterna —
// à espera das próximas técnicas (ver VAGAS). O jardim se preenche aos poucos.
//
// Tudo é geometria simples + materiais foscos, como o resto do templo; o
// bonito vem da luz por hora e da neblina, que dissolve o fundo.
//
// Eixos: a casa ocupa x ∈ [−3, 3]; o shoji é a parede x = −3 e o jardim se
// estende para −X. O chão do jardim fica 40 cm abaixo do assoalho da casa.

import * as THREE from 'three';
import { criarKaresansui, contornoIlha } from './karesansui.js';
import { criarEnso } from './enso.js';
import { criarCidade } from './cidade.js';
import { criarArvores } from './arvores.js';
import { criarAgua } from './agua.js';

export const X_SHOJI = -3.0; // a parede de papel (a porta do jardim)
export const X_ENGAWA = -4.35; // a borda externa da varanda
export const CHAO = -0.4; // altura do chão do jardim

const LAGO = { cx: -13.5, cz: 0, rx: 2.6, rz: 4.6 };
const PONTE = { x0: -10.4, x1: -16.6, z: 0, meia: 0.55, altura: 0.85 };
const KARE = { cx: -9.2, cz: -7.2, larg: 5, prof: 3.5 };
const PAVILHAO = { cx: -9.2, cz: 7.4, lado: 2.6, piso: -0.25 };
const LIMITES = { x0: -25, x1: X_ENGAWA - 0.1, z0: -12.5, z1: 12.5 };
// o LOTE: o retângulo do muro tradicional em volta da casa e do jardim (as
// árvores da moldura ficam dentro dele); do lado de fora, Tóquio
export const LOTE = { x0: -33, x1: 8, z0: -19, z1: 19 };

/** Lugares reservados para as próximas técnicas. Cada um é hoje uma
 *  plataforma de pedra vazia com uma lanterna; quando a técnica chegar, o
 *  pavilhão dela ocupa a vaga. (Ordem e nomes: só uma proposta.) */
export const VAGAS = [
  { id: 'ukiyoe', nome: 'pavilhão de gravura (ukiyo-e)', x: -19.8, z: -5.5 },
  { id: 'kintsugi', nome: 'casa de chá (kintsugi)', x: -19.8, z: 5.5 },
  { id: 'cultivo', nome: 'bonsai e ikebana', x: -23.2, z: 0 },
];
const LADO_VAGA = 2.6;

// --- utilidades ---------------------------------------------------------------

const ruido = (i, j) => {
  const n = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return n - Math.floor(n);
};
const trava = (v, a, b) => Math.max(a, Math.min(b, v));

/** Contorno orgânico do lago (elipse com leves ondulações). */
function contornoLago(escala = 1) {
  const pts = [];
  for (let i = 0; i < 56; i++) {
    const a = (i / 56) * Math.PI * 2;
    const r = escala * (1 + 0.08 * Math.sin(3 * a) + 0.05 * Math.sin(5 * a + 1));
    pts.push({ x: LAGO.cx + LAGO.rx * r * Math.cos(a), z: LAGO.cz + LAGO.rz * r * Math.sin(a) });
  }
  return pts;
}

/** Musgo/grama: verde fosco com manchas (canvas → textura repetida). */
function texturaMusgo() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#6b7748';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const claro = ruido(i, 1) > 0.5;
    g.fillStyle = claro ? `rgba(150,160,98,${0.08 + 0.1 * ruido(i, 2)})` : `rgba(48,60,34,${0.08 + 0.12 * ruido(i, 3)})`;
    const r = 2 + ruido(i, 4) * 9;
    g.beginPath();
    g.arc(ruido(i, 5) * 256, ruido(i, 6) * 256, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.3, 0.3); // a forma do chão tem UV em metros: ~3,3 m por ladrilho
  return t;
}

/** Instancia uma geometria em várias posições/escalas (1 draw call). */
function instanciar(geo, mat, itens) {
  const m = new THREE.InstancedMesh(geo, mat, itens.length);
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  itens.forEach((it, i) => {
    e.set(it.rx || 0, it.ry || 0, it.rz || 0);
    q.setFromEuler(e);
    mtx.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx, it.sy, it.sz));
    m.setMatrixAt(i, mtx);
  });
  m.instanceMatrix.needsUpdate = true;
  return m;
}

/** Pedras ao longo de uma linha (caminho de tobi-ishi). */
function pedrasDoCaminho(pontos, itens) {
  for (let s = 0; s < pontos.length - 1; s++) {
    const [ax, az] = pontos[s];
    const [bx, bz] = pontos[s + 1];
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(d / 0.72));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const i = itens.length;
      const lado = (i % 2 ? 1 : -1) * 0.09;
      const r = 0.26 + 0.08 * ruido(i, 9);
      itens.push({
        x: ax + (bx - ax) * t + lado * (-(bz - az) / d),
        y: CHAO + 0.02,
        z: az + (bz - az) * t + lado * ((bx - ax) / d),
        sx: r, sy: 1, sz: r * (0.8 + 0.2 * ruido(i, 4)),
        ry: ruido(i, 7) * 3,
      });
    }
  }
}

/** Lanterna de pedra (tōrō): base, haste, plataforma, caixa de luz, telhado. */
function criarLanterna(matPedra, matLuz) {
  const g = new THREE.Group();
  const add = (geo, mat, y, ry = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.rotation.y = ry;
    g.add(m);
  };
  add(new THREE.CylinderGeometry(0.2, 0.24, 0.14, 8), matPedra, 0.07);
  add(new THREE.CylinderGeometry(0.08, 0.1, 0.55, 8), matPedra, 0.42);
  add(new THREE.BoxGeometry(0.4, 0.07, 0.4), matPedra, 0.73);
  add(new THREE.BoxGeometry(0.28, 0.24, 0.28), matLuz, 0.88);
  add(new THREE.ConeGeometry(0.36, 0.22, 4), matPedra, 1.11, Math.PI / 4);
  add(new THREE.SphereGeometry(0.05, 8, 6), matPedra, 1.25);
  return g;
}

/** Telhado de quatro águas (yosemune) a partir de uma pirâmide de 4 lados. */
function telhado(hx, hz, altura, mat) {
  const geo = new THREE.ConeGeometry(1, 1, 4);
  geo.rotateY(Math.PI / 4); // cantos nas diagonais → base retangular
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(hx / Math.SQRT1_2, altura, hz / Math.SQRT1_2);
  return m;
}

// --- o jardim -----------------------------------------------------------------

/**
 * Monta o jardim. Devolve:
 *   grupo        — tudo que fica fora da casa (some com a porta fechada)
 *   superficies  — { karesansui, enso }: onde se pinta (canvas = textura)
 *   matLuz       — o material das lanternas (a luz por hora o acende à noite)
 *   alturaDoChao(x, z) e restringir(x, z) — para a caminhada
 */
export function criarJardim({ matMadeira, matMadeiraEsc }) {
  const grupo = new THREE.Group();
  const matPedra = new THREE.MeshStandardMaterial({ color: 0x8b877c, roughness: 0.95, metalness: 0 });
  const matRocha = new THREE.MeshStandardMaterial({ color: 0x6c6a63, roughness: 1, metalness: 0, flatShading: true });
  const matTelha = new THREE.MeshStandardMaterial({ color: 0x48494d, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  const matLuz = new THREE.MeshStandardMaterial({
    color: 0x8b877c, emissive: 0xffc27a, emissiveIntensity: 0.2, roughness: 0.95, metalness: 0,
  });

  // --- chão com o buraco do lago -------------------------------------------
  const forma = new THREE.Shape();
  forma.moveTo(LOTE.x0, -LOTE.z0); // (x, −z): a forma vira o plano XZ ao girar
  forma.lineTo(LOTE.x1, -LOTE.z0);
  forma.lineTo(LOTE.x1, -LOTE.z1);
  forma.lineTo(LOTE.x0, -LOTE.z1);
  forma.closePath();
  const buraco = new THREE.Path();
  contornoLago(1).forEach((p, i) => (i ? buraco.lineTo(p.x, -p.z) : buraco.moveTo(p.x, -p.z)));
  buraco.closePath();
  forma.holes.push(buraco);
  const chao = new THREE.Mesh(
    new THREE.ShapeGeometry(forma, 6),
    new THREE.MeshStandardMaterial({ map: texturaMusgo(), roughness: 1, metalness: 0 })
  );
  chao.rotation.x = -Math.PI / 2;
  chao.position.y = CHAO;
  chao.userData.chao = true; // tocar no chão = caminhar até ali
  grupo.add(chao);

  // --- o lago ---------------------------------------------------------------
  const formaAgua = new THREE.Shape();
  contornoLago(1.02).forEach((p, i) => (i ? formaAgua.lineTo(p.x, -p.z) : formaAgua.moveTo(p.x, -p.z)));
  // a água: espelho escuro com reflexo de verdade (ver agua.js)
  const agua = criarAgua(new THREE.ShapeGeometry(formaAgua, 8));
  agua.mesh.rotation.x = -Math.PI / 2;
  agua.mesh.position.y = CHAO - 0.12;
  grupo.add(agua.mesh);
  // pedras da margem escondem o corte do chão: pedras de rio arredondadas
  // (esfera deformada, sombreado liso), de tamanhos variados
  const geoPedraRio = new THREE.IcosahedronGeometry(1, 2);
  {
    const pos = geoPedraRio.attributes.position;
    const v = new THREE.Vector3();
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k);
      v.multiplyScalar(1 + 0.12 * Math.sin(v.x * 3.3 + 1) * Math.cos(v.z * 2.9) + 0.06 * Math.sin(v.y * 6 + v.x * 4));
      if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.4; // base achatada
      pos.setXYZ(k, v.x, v.y, v.z);
    }
    geoPedraRio.computeVertexNormals();
  }
  const matPedraRio = new THREE.MeshStandardMaterial({ color: 0x6f6c64, roughness: 0.9, metalness: 0 });
  const margem = contornoLago(1.03).map((p, i) => {
    const r = 0.2 + 0.24 * ruido(i, 2);
    return { x: p.x, y: CHAO - 0.04, z: p.z, sx: r * 1.3, sy: r * 0.6, sz: r, ry: ruido(i, 5) * 6, rx: (ruido(i, 6) - 0.5) * 0.4 };
  });
  grupo.add(instanciar(geoPedraRio, matPedraRio, margem));
  // vitórias-régias: folhas redondas com o corte em V, boiando em grupinhos
  {
    const geoFolha = new THREE.CircleGeometry(1, 20, 0.35, Math.PI * 2 - 0.35);
    geoFolha.rotateX(-Math.PI / 2);
    const matFolha = new THREE.MeshStandardMaterial({ color: 0x3f5f2c, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    const folhas = [];
    for (const [gx, gz, n] of [[-14.6, -2.6, 6], [-12.2, 2.9, 5], [-13.9, 3.4, 3]]) {
      for (let k = 0; k < n; k++) {
        const r = 0.13 + ruido(k + gx, 3) * 0.12;
        folhas.push({
          x: gx + (ruido(k, gz) - 0.5) * 1.1, y: CHAO - 0.11, z: gz + (ruido(gz, k) - 0.5) * 0.9,
          sx: r, sy: 1, sz: r, ry: ruido(k, 7) * 6,
        });
      }
    }
    grupo.add(instanciar(geoFolha, matFolha, folhas));
    // umas flores brancas (pétalas em cone aberto)
    const geoFlor = new THREE.ConeGeometry(0.07, 0.06, 8, 1, true);
    geoFlor.rotateX(Math.PI);
    const matFlor = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.6, side: THREE.DoubleSide });
    grupo.add(instanciar(geoFlor, matFlor, [
      { x: -14.4, y: CHAO - 0.07, z: -2.5, sx: 1, sy: 1, sz: 1 },
      { x: -12.0, y: CHAO - 0.07, z: 3.1, sx: 0.8, sy: 0.8, sz: 0.8 },
    ]));
  }

  // --- a ponte arqueada (taiko-bashi), madeira natural ---------------------
  const N = 18;
  const alturaPonte = (x) => {
    const t = (x - PONTE.x0) / (PONTE.x1 - PONTE.x0);
    return CHAO + 0.05 + PONTE.altura * Math.sin(Math.PI * trava(t, 0, 1));
  };
  for (let s = 0; s < N; s++) {
    const xa = PONTE.x0 + ((PONTE.x1 - PONTE.x0) * s) / N;
    const xb = PONTE.x0 + ((PONTE.x1 - PONTE.x0) * (s + 1)) / N;
    const ya = alturaPonte(xa);
    const yb = alturaPonte(xb);
    const comp = Math.hypot(xb - xa, yb - ya);
    const tabua = new THREE.Mesh(new THREE.BoxGeometry(comp + 0.02, 0.08, PONTE.meia * 2), matMadeira);
    tabua.position.set((xa + xb) / 2, (ya + yb) / 2 - 0.04, PONTE.z);
    tabua.rotation.z = Math.atan2(yb - ya, xb - xa);
    tabua.userData.chao = true;
    grupo.add(tabua);
    for (const lado of [-1, 1]) {
      // corrimão acompanhando o arco + um pilarete a cada 3 tábuas
      const trilho = new THREE.Mesh(new THREE.BoxGeometry(comp + 0.02, 0.05, 0.06), matMadeiraEsc);
      trilho.position.set((xa + xb) / 2, (ya + yb) / 2 + 0.62, PONTE.z + lado * (PONTE.meia - 0.03));
      trilho.rotation.z = tabua.rotation.z;
      grupo.add(trilho);
      if (s % 3 === 0) {
        const pilar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.66, 0.07), matMadeiraEsc);
        pilar.position.set(xa, ya + 0.3, PONTE.z + lado * (PONTE.meia - 0.03));
        grupo.add(pilar);
      }
    }
  }

  // --- o caminho de pedras (tobi-ishi) --------------------------------------
  const pedras = [];
  pedrasDoCaminho([[-5.4, 0.1], [-6.4, 0.3], [-7.6, 0], [-9.0, 0.15], [-10.2, 0]], pedras);
  pedrasDoCaminho([[-7.6, 0], [-8.3, -2.3], [-9.0, -4.9]], pedras); // → karesansui
  pedrasDoCaminho([[-7.6, 0], [-8.4, 2.4], [-9.1, 5.7]], pedras); // → pavilhão do ensō
  pedrasDoCaminho([[-16.9, 0], [-18.2, 0.2], [-19.6, 0]], pedras); // depois da ponte
  pedrasDoCaminho([[-19.6, 0], [-19.8, -3.9]], pedras); // → vaga norte
  pedrasDoCaminho([[-19.6, 0], [-19.8, 3.9]], pedras); // → vaga sul
  pedrasDoCaminho([[-19.6, 0], [-21.7, 0]], pedras); // → vaga oeste
  grupo.add(instanciar(new THREE.CylinderGeometry(1, 1, 0.08, 9), matPedra, pedras));

  // --- KARESANSUI: o canteiro de areia --------------------------------------
  // Ilhas de musgo (kokejima) com contorno irregular: o raio varia com o
  // ângulo (duas "ondas" de forma). O MESMO contorno vai para o motor da
  // areia, para os anéis rastelados abraçarem a ilha de verdade.
  const contorno = (r, i) => (a) =>
    r * (1 + 0.13 * Math.sin(2 * a + ruido(i, 21) * 6) + 0.07 * Math.sin(3 * a + ruido(i, 22) * 6));
  // as pedras: uma principal alta e companheiras menores (o trio clássico)
  const rochasKare = [
    { x: -1.2, z: 0.25, r: 0.5, alt: 0.55, comp: [[0.34, 0.12, 0.17]] },
    { x: 0.95, z: -0.55, r: 0.36, alt: 0.38, comp: [[-0.22, 0.16, 0.12]] },
    { x: 1.75, z: 0.75, r: 0.24, alt: 0.2, comp: [] },
  ].map((p, i) => ({ ...p, ilha: contorno(p.r, i) }));
  const motorKare = criarKaresansui(KARE.larg, KARE.prof, rochasKare);
  const texKare = new THREE.CanvasTexture(motorKare.canvas);
  texKare.colorSpace = THREE.SRGBColorSpace;
  texKare.anisotropy = 8;
  // a luz rasante já vem calculada no próprio canvas (relevo → luz), então a
  // areia não precisa de bumpMap
  const areia = new THREE.Mesh(
    new THREE.PlaneGeometry(KARE.larg, KARE.prof),
    new THREE.MeshStandardMaterial({ map: texKare, roughness: 1, metalness: 0 })
  );
  areia.rotation.x = -Math.PI / 2;
  areia.position.set(KARE.cx, CHAO + 0.05, KARE.cz);
  grupo.add(areia);
  // moldura de pedra baixa em volta
  const borda = 0.12;
  for (const [w, d, x, z] of [
    [KARE.larg + borda * 2, borda, KARE.cx, KARE.cz - KARE.prof / 2 - borda / 2],
    [KARE.larg + borda * 2, borda, KARE.cx, KARE.cz + KARE.prof / 2 + borda / 2],
    [borda, KARE.prof, KARE.cx - KARE.larg / 2 - borda / 2, KARE.cz],
    [borda, KARE.prof, KARE.cx + KARE.larg / 2 + borda / 2, KARE.cz],
  ]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, d), matPedra);
    b.position.set(x, CHAO + 0.08, z);
    b.userData.superficie = 'karesansui'; // tocar na moldura também rastela
    grupo.add(b);
  }
  // As pedras: esfera subdividida e deformada por ruído (faces de rocha
  // partida, não um poliedro liso), achatada em cima e meio enterrada.
  const matPedraKare = new THREE.MeshStandardMaterial({ color: 0x67645c, roughness: 0.95, metalness: 0 });
  function rochaNatural(r, alt, semente) {
    const geo = new THREE.IcosahedronGeometry(1, 3);
    const pos = geo.attributes.position;
    const v = new THREE.Vector3();
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k);
      const n =
        0.16 * Math.sin(v.x * 3.1 + semente) * Math.cos(v.z * 2.7 - semente) +
        0.09 * Math.sin(v.y * 5.3 + v.x * 4.1 + semente * 2) +
        0.05 * Math.sin(v.z * 9 + v.y * 7 + semente * 3);
      v.multiplyScalar(1 + n);
      // topo achatado e faces mais retas (rocha de rio/montanha)
      if (v.y > 0.55) v.y = 0.55 + (v.y - 0.55) * 0.35;
      pos.setXYZ(k, v.x * r, v.y * alt, v.z * r * 0.85);
    }
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, matPedraKare);
  }
  const matMusgo = new THREE.MeshStandardMaterial({ color: 0x4f6234, roughness: 1, metalness: 0 });

  /** Uma ilha de musgo com a sua pedra (e companheiras), num grupo marcado
   *  como parte do karesansui (tocar nela entra na atividade). */
  function montarIlha(p, semente) {
    const g = new THREE.Group();
    g.position.set(KARE.cx + p.x, 0, KARE.cz + p.z);
    g.userData.superficie = 'karesansui';
    // a ilha de musgo, levemente abaulada, com o contorno irregular
    const forma = new THREE.Shape();
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      const r = p.ilha(a);
      // Shape está no plano XY; após girar −90° em X, o y vira −Z
      if (k === 0) forma.moveTo(Math.cos(a) * r, -Math.sin(a) * r);
      else forma.lineTo(Math.cos(a) * r, -Math.sin(a) * r);
    }
    const musgo = new THREE.Mesh(
      new THREE.ExtrudeGeometry(forma, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.025, bevelSize: Math.min(0.05, p.r * 0.2), bevelSegments: 3, curveSegments: 40 }),
      matMusgo
    );
    musgo.rotation.x = -Math.PI / 2;
    musgo.position.y = CHAO + 0.03;
    g.add(musgo);
    const rocha = rochaNatural(p.r * 0.72, p.alt, semente * 1.7 + 0.4);
    rocha.rotation.y = semente * 2.3;
    rocha.position.y = CHAO + 0.04;
    g.add(rocha);
    for (const [ox, oz, rr] of p.comp || []) {
      const c = rochaNatural(rr, rr * 0.8, semente * 3.1 + ox * 10);
      c.rotation.y = semente * 1.3;
      c.position.set(ox, CHAO + 0.05, oz);
      g.add(c);
    }
    return g;
  }
  rochasKare.forEach((p, i) => grupo.add(montarIlha(p, i)));

  // As pedras que o jardineiro põe com a ferramenta "pedra": o motor avisa a
  // lista e o grupo é remontado (as geometrias velhas são liberadas).
  const grupoPostas = new THREE.Group();
  grupo.add(grupoPostas);
  motorKare.aoMudarPedras = (lista) => {
    for (const g of [...grupoPostas.children]) {
      g.traverse((o) => o.geometry && o.geometry.dispose());
      grupoPostas.remove(g);
    }
    for (const p of lista) {
      const ilha = montarIlha({ ...p, alt: p.r * 1.05, ilha: contornoIlha(p.r, p.s) }, p.s);
      grupoPostas.add(ilha);
    }
  };

  // --- ENSŌ: o pavilhão (azumaya) com a mesa e o papel ----------------------
  const pav = new THREE.Group();
  pav.position.set(PAVILHAO.cx, 0, PAVILHAO.cz);
  const L = PAVILHAO.lado;
  const piso = new THREE.Mesh(new THREE.BoxGeometry(L, 0.15, L), matMadeira);
  piso.position.y = PAVILHAO.piso - 0.075;
  piso.userData.chao = true;
  pav.add(piso);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.3, 0.12), matMadeiraEsc);
      p.position.set(sx * (L / 2 - 0.1), PAVILHAO.piso + 1.15, sz * (L / 2 - 0.1));
      pav.add(p);
    }
  }
  const tetoPav = telhado(L / 2 + 0.45, L / 2 + 0.45, 1.1, matTelha);
  tetoPav.position.y = PAVILHAO.piso + 2.3 + 0.55;
  pav.add(tetoPav);
  const mesa = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.95), matMadeiraEsc);
  mesa.position.y = PAVILHAO.piso + 0.3;
  pav.add(mesa);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const perna = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.05), matMadeiraEsc);
      perna.position.set(sx * 0.4, PAVILHAO.piso + 0.14, sz * 0.4);
      pav.add(perna);
    }
  }
  const almofada = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.07, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x3f4b66, roughness: 0.95, metalness: 0 })
  );
  almofada.position.set(0.8, PAVILHAO.piso + 0.035, 0);
  pav.add(almofada);
  const motorEnso = criarEnso();
  const texEnso = new THREE.CanvasTexture(motorEnso.canvas);
  texEnso.colorSpace = THREE.SRGBColorSpace;
  texEnso.anisotropy = 8;
  const ladoPapel = 0.72;
  const papel = new THREE.Mesh(
    new THREE.PlaneGeometry(ladoPapel, ladoPapel),
    new THREE.MeshStandardMaterial({ map: texEnso, roughness: 1, metalness: 0 })
  );
  papel.rotation.x = -Math.PI / 2;
  papel.position.y = PAVILHAO.piso + 0.335;
  pav.add(papel);
  grupo.add(pav);

  // --- árvores em volta (pinheiros e bordos) — moldura do jardim -------------
  const arvores = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const R = 13.5 + ruido(i, 1) * 3.5;
    const x = -14 + Math.cos(a) * R;
    const z = Math.sin(a) * R;
    if (x > -6.5) continue; // do lado da casa, deixa a vista aberta
    arvores.push({ x, z, pinho: ruido(i, 2) > 0.45, i });
  }
  // um pinheiro debruçado sobre o lago e um bordo vermelho (o outono) na margem
  arvores.push({ x: -11.2, z: -3.6, pinho: true, i: 90 }, { x: -16.4, z: 3.9, pinho: false, i: 91, vermelho: true });
  // os modelos (pinheiro niwaki, bordo) e o vento estão em arvores.js
  const arvoresJardim = criarArvores(arvores, () => CHAO);
  grupo.add(arvoresJardim.grupo);

  // --- bambuzal atrás do pavilhão (colmos com nós, tufos de folhas, vento) --
  const colmos = [];
  for (let i = 0; i < 60; i++) {
    colmos.push({
      x: -12.6 + ruido(i, 1) * 6.4,
      z: 9.5 + ruido(i, 2) * 3.4,
      h: 4.5 + ruido(i, 3) * 2.8,
      r: 0.035 + ruido(i, 4) * 0.025,
      ix: (ruido(i, 5) - 0.5) * 0.06,
      iz: (ruido(i, 6) - 0.5) * 0.06,
    });
  }
  arvoresJardim.bambuzal(colmos, CHAO);

  // --- as VAGAS: plataformas de pedra à espera das próximas técnicas -------
  for (const v of VAGAS) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(LADO_VAGA, 0.12, LADO_VAGA), matPedra);
    base.position.set(v.x, CHAO + 0.06, v.z);
    base.userData.chao = true;
    base.userData.vaga = v.id;
    grupo.add(base);
  }

  // --- lanternas de pedra (acendem à noite) ---------------------------------
  const posLanternas = [
    [-10.0, 1.3], [-17.0, -1.3], [-7.9, -5.3], [-7.7, 6.0],
    ...VAGAS.map((v) => [v.x + LADO_VAGA / 2 + 0.5, v.z + (v.z >= 0 ? -1 : 1) * 0.9]),
  ];
  for (const [x, z] of posLanternas) {
    const l = criarLanterna(matPedra, matLuz);
    l.position.set(x, CHAO, z);
    grupo.add(l);
  }

  // --- a casa vista de fora: varanda, degrau, base, beirais, telhado -------
  const engawa = new THREE.Mesh(new THREE.BoxGeometry(X_SHOJI - X_ENGAWA, 0.06, 6.6), matMadeira);
  engawa.position.set((X_SHOJI + X_ENGAWA) / 2, -0.045, 0);
  engawa.userData.chao = true;
  grupo.add(engawa);
  const matBase = new THREE.MeshStandardMaterial({ color: 0x5d5044, roughness: 1, metalness: 0 });
  const saiaVaranda = new THREE.Mesh(new THREE.BoxGeometry(X_SHOJI - X_ENGAWA - 0.2, 0.33, 6.4), matBase);
  saiaVaranda.position.set((X_SHOJI + X_ENGAWA) / 2 + 0.1, CHAO + 0.165, 0);
  grupo.add(saiaVaranda);
  const saiaCasa = new THREE.Mesh(new THREE.BoxGeometry(6, 0.39, 5), matBase);
  saiaCasa.position.set(0, CHAO + 0.195 - 0.01, 0);
  grupo.add(saiaCasa);
  const degrau = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.2, 0.75), matPedra); // kutsunugi-ishi
  degrau.position.set(X_ENGAWA - 0.4, CHAO + 0.1, 0);
  degrau.userData.chao = true;
  grupo.add(degrau);
  for (const z of [-3.2, 3.2]) {
    const poste = new THREE.Mesh(new THREE.BoxGeometry(0.13, 3.02, 0.13), matMadeiraEsc);
    poste.position.set(X_ENGAWA + 0.1, CHAO + 1.51, z);
    grupo.add(poste);
  }
  const viga = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 6.7), matMadeiraEsc);
  viga.position.set(X_ENGAWA + 0.1, 2.56, 0);
  grupo.add(viga);
  const tetoCasa = telhado(4.2, 3.6, 1.9, matTelha);
  tetoCasa.position.set(-0.6, 2.64 + 0.95, 0);
  grupo.add(tetoCasa);

  // ninguém no jardim projeta sombra no tatami: a assinatura da sala é a luz
  // do sol atravessando o papel, e a sombra do kumiko — nada a encobre.
  grupo.traverse((o) => {
    o.castShadow = false;
  });

  // --- caminhada -------------------------------------------------------------

  /** Altura do chão em (x, z) do lado de fora da casa. */
  function alturaDoChao(x, z) {
    if (x > X_ENGAWA) return 0; // varanda (no nível do tatami)
    if (Math.abs(z - PONTE.z) <= PONTE.meia && x <= PONTE.x0 && x >= PONTE.x1) return alturaPonte(x);
    if (Math.abs(x - PAVILHAO.cx) <= PAVILHAO.lado / 2 && Math.abs(z - PAVILHAO.cz) <= PAVILHAO.lado / 2) {
      return PAVILHAO.piso;
    }
    for (const v of VAGAS) {
      if (Math.abs(x - v.x) <= LADO_VAGA / 2 && Math.abs(z - v.z) <= LADO_VAGA / 2) return CHAO + 0.12;
    }
    return CHAO;
  }

  /** Leva um destino de caminhada para um lugar onde dá para estar: dentro
   *  dos limites, fora do lago (a não ser sobre a ponte) e fora da areia. */
  function restringir(x, z) {
    if (x > X_ENGAWA - 0.05) {
      // na varanda: a parede da casa segura atrás; pela borda da frente
      // desce-se para o jardim (o passo seguinte já cai no ramo de baixo)
      return { x: Math.min(x, X_SHOJI - 0.3), z: trava(z, -3.0, 3.0) };
    }
    x = trava(x, LIMITES.x0, LIMITES.x1);
    z = trava(z, LIMITES.z0, LIMITES.z1);
    const naPonte = Math.abs(z - PONTE.z) <= PONTE.meia && x <= PONTE.x0 && x >= PONTE.x1;
    const ex = (x - LAGO.cx) / (LAGO.rx * 1.2);
    const ez = (z - LAGO.cz) / (LAGO.rz * 1.2);
    const e2 = ex * ex + ez * ez;
    if (!naPonte && e2 < 1) {
      const k = 1.02 / Math.sqrt(Math.max(e2, 1e-4));
      x = LAGO.cx + ex * k * LAGO.rx * 1.2;
      z = LAGO.cz + ez * k * LAGO.rz * 1.2;
    }
    const mx = KARE.larg / 2 + 0.3;
    const mz = KARE.prof / 2 + 0.3;
    const kx = x - KARE.cx;
    const kz = z - KARE.cz;
    if (Math.abs(kx) < mx && Math.abs(kz) < mz) {
      // empurra para a borda mais próxima do canteiro (não se pisa na areia)
      if (mx - Math.abs(kx) < mz - Math.abs(kz)) x = KARE.cx + Math.sign(kx || 1) * mx;
      else z = KARE.cz + Math.sign(kz || 1) * mz;
    }
    return { x, z };
  }

  const superficies = {
    karesansui: {
      id: 'karesansui',
      titulo: '枯山水',
      nome: 'karesansui',
      dica: 'rastele o cascalho.',
      rotuloRefazer: 'recomeçar',
      mesh: areia,
      motor: motorKare,
      textura: texKare,
      centro: new THREE.Vector3(KARE.cx, CHAO + 0.05, KARE.cz),
      largura: KARE.larg,
      profundidade: KARE.prof,
    },
    enso: {
      id: 'enso',
      titulo: '円相',
      nome: 'ensō',
      dica: 'um só traço. respire, e feche o círculo.',
      rotuloRefazer: 'nova folha',
      mesh: papel,
      motor: motorEnso,
      textura: texEnso,
      centro: new THREE.Vector3(PAVILHAO.cx, PAVILHAO.piso + 0.335, PAVILHAO.cz),
      largura: ladoPapel,
      profundidade: ladoPapel,
    },
  };
  areia.userData.superficie = 'karesansui';
  papel.userData.superficie = 'enso';

  // o mundo em volta: o muro, a viela, o bairro e a cidade no horizonte
  const cidade = criarCidade(LOTE, CHAO);
  grupo.add(cidade.grupo);

  return {
    grupo, superficies, matLuz, alturaDoChao, restringir, cidade, agua,
    /** O relógio do jardim (vento nas árvores, ondinhas na água). */
    atualizar(t) {
      arvoresJardim.atualizar(t);
      agua.atualizar(t);
    },
  };
}
