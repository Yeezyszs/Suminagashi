// galeria.js — O Templo: a galeria 3D (Three.js vendorado localmente).
//
// MUDANÇA DE NATUREZA (consciente): este é o único lugar do projeto que usa
// uma dependência (Three.js). Ela é VENDORADA em js/vendor/three.module.js e
// resolvida por import map — o site continua abrindo offline, com a versão
// congelada no repo. O ateliê (a água) segue vanilla e intocado: pintar é
// vanilla, expor é 3D.
//
// DIREÇÃO DE ARTE acima de tudo: em 3D, o bonito vem da LUZ e do MATERIAL,
// não do código. A assinatura é a luz entrando pelos shoji (paredes de
// papel) e correndo pela madeira. Tudo o mais fica quieto a serviço disso:
// luz suave (direcional fazendo o sol + ambiente baixo e quente), sombras
// macias, materiais foscos e críveis, e vazio (ma 間) generoso.

import * as THREE from 'three';
import { criarJardim, X_SHOJI } from './jardim.js';

// ---------------------------------------------------------------------------
// Constantes de calibração (ajustar no tato, com screenshots)
// ---------------------------------------------------------------------------

// Dimensões do cômodo (metros). Proporção de tatami: baixo, largo, íntimo.
const LARGURA = 6.0; // X (esquerda↔direita)
const PROFUND = 5.0; // Z (frente↔fundo)
const ALTURA = 2.6; // Y (chão↔teto)

// Materiais (tokens do brief).
const COR_MADEIRA = 0xc9a66b; // hinoki claro
const COR_MADEIRA_ESC = 0x7a5c3a; // vigas, molduras
const COR_TATAMI = 0xc7be94; // palha fosca
const COR_SHOJI = 0xf2ecdd; // papel translúcido (a luz passa por aqui)
const COR_PAREDE = 0xe8e2d2; // reboco claro
const COR_SHU = 0xb5402e; // vermelhão — só o selo (Fase 4)

// Luz (Fase 1: dia neutro-quente; o ciclo por hora vem na Fase 3).
const LUZ_COR = 0xfff1da; // sol quente-suave
const LUZ_INTENSIDADE = 2.1;
const AMBIENTE_COR = 0xf0e8d6;
const AMBIENTE_INTENSIDADE = 1.05; // preenchimento alto: nada de cantos pretos
const FOG_COR = 0xcdbfa6;
const FOG_DENSIDADE = 0.035; // dentro da casa: a névoa dá profundidade à sala
const FOG_FORA = 0.0035; // lá fora: a cidade some aos poucos (~400 m)

const DPR_MAXIMO = 2;

// ---------------------------------------------------------------------------
// Texturas procedurais (canvas → CanvasTexture). Nada baixado em runtime.
// ---------------------------------------------------------------------------

/** Pequeno ruído determinístico p/ variação de tom (sem Math.random no loop). */
function ruido(x, y) {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

/** Desenha uma esteira de tatami numa região do canvas: palha trançada numa
 *  direção (horizontal OU vertical, alternada entre esteiras vizinhas, como
 *  no assentamento real) + a borda de tecido (heri) que a contorna. */
function desenharEsteira(g, x, y, w, h, vertical, semente) {
  // base de palha com leve variação de tom por esteira (envelhecimento)
  const tom = 0.94 + 0.06 * ruido(semente, 21);
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = `rgb(${Math.round(199 * tom)},${Math.round(190 * tom)},${Math.round(148 * tom)})`;
  g.fillRect(x, y, w, h);
  // trama: fios finos paralelos (igusa). A direção alterna por esteira.
  const passo = 3;
  if (vertical) {
    for (let xx = x; xx < x + w; xx += passo) {
      const t = 0.5 + 0.5 * Math.sin(xx * 0.6);
      g.strokeStyle = `rgba(150,140,98,${0.10 + 0.07 * t})`;
      g.beginPath(); g.moveTo(xx + 0.5, y); g.lineTo(xx + 0.5, y + h); g.stroke();
    }
  } else {
    for (let yy = y; yy < y + h; yy += passo) {
      const t = 0.5 + 0.5 * Math.sin(yy * 0.6);
      g.strokeStyle = `rgba(150,140,98,${0.10 + 0.07 * t})`;
      g.beginPath(); g.moveTo(x, yy + 0.5); g.lineTo(x + w, yy + 0.5); g.stroke();
    }
  }
  // manchas suaves de uso
  for (let i = 0; i < 90; i++) {
    const rx = x + ruido(i + semente, 1) * w;
    const ry = y + ruido(i + semente, 2) * h;
    g.fillStyle = `rgba(120,110,75,${0.03 + 0.04 * ruido(i + semente, 3)})`;
    g.fillRect(rx, ry, 2, 2);
  }
  g.restore();
  // heri: a faixa de tecido escuro que emoldura a esteira (fina, discreta).
  g.strokeStyle = 'rgba(58,52,38,0.6)';
  g.lineWidth = 4;
  g.strokeRect(x + 2, y + 2, w - 4, h - 4);
}

/** Tatami da SALA inteira: várias esteiras 2:1 lado a lado, com a trama
 *  alternando 90° entre vizinhas (o xadrez característico) e o heri de cada
 *  uma. Mapeada 1:1 no chão (sem repetição), então o assentamento é real,
 *  não um ladrilho repetido. */
function texturaTatami(cols, linhas) {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 1000;
  const g = c.getContext('2d');
  g.fillStyle = '#bcb389';
  g.fillRect(0, 0, c.width, c.height);
  const cw = c.width / cols;
  const ch = c.height / linhas;
  for (let r = 0; r < linhas; r++) {
    for (let col = 0; col < cols; col++) {
      // a trama alterna em xadrez (esteiras vizinhas a 90°)
      desenharEsteira(g, col * cw, r * ch, cw, ch, (col + r) % 2 === 0, col * 7 + r * 13 + 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8; // a trama em ângulo raso não vira borrão
  return tex;
}

/** Parede de reboco (terra/argila): off-white quente com um mosqueado fino e
 *  irregular, para não ser um chapado liso digital. */
function texturaParede() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e6e0cf';
  g.fillRect(0, 0, 256, 256);
  // mosqueado de argila: manchas claras e escuras muito sutis
  for (let i = 0; i < 1400; i++) {
    const x = ruido(i, 31) * 256;
    const y = ruido(i, 32) * 256;
    const d = ruido(i, 33);
    const claro = d > 0.5;
    const a = 0.04 + 0.05 * ruido(i, 34);
    g.fillStyle = claro ? `rgba(255,250,238,${a})` : `rgba(150,138,112,${a})`;
    g.fillRect(x, y, 1 + ruido(i, 35) * 2, 1 + ruido(i, 36) * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Madeira: veios horizontais orgânicos com variação de tom, alguns nós e um
 *  leve desgaste — fosca, nada plástica. */
function texturaMadeira(claraHex) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = claraHex;
  g.fillRect(0, 0, 256, 256);
  // manchas largas de tom (a madeira não é de cor uniforme)
  for (let i = 0; i < 24; i++) {
    const y = ruido(i, 41) * 256;
    g.fillStyle = `rgba(90,66,38,${0.03 + 0.04 * ruido(i, 42)})`;
    g.fillRect(0, y, 256, 8 + ruido(i, 43) * 40);
  }
  // veios: linhas onduladas, densidade e fase variadas
  for (let i = 0; i < 90; i++) {
    const y = ruido(i, 7) * 256;
    const esc = 0.05 + 0.16 * ruido(i, 9);
    g.strokeStyle = `rgba(86,62,34,${esc})`;
    g.lineWidth = 0.4 + ruido(i, 11) * 1.8;
    const amp = 1 + ruido(i, 12) * 3;
    g.beginPath();
    g.moveTo(0, y);
    for (let xx = 0; xx <= 256; xx += 12) g.lineTo(xx, y + Math.sin(xx * 0.05 + i) * amp);
    g.stroke();
  }
  // alguns nós (olhos da madeira): elipses concêntricas discretas
  for (let k = 0; k < 3; k++) {
    const nx = ruido(k, 51) * 256;
    const ny = ruido(k, 52) * 256;
    for (let r = 1; r < 5; r++) {
      g.strokeStyle = `rgba(70,48,26,${0.16 - r * 0.02})`;
      g.lineWidth = 0.8;
      g.beginPath();
      g.ellipse(nx, ny, r * 2.2, r * 3.4, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Papel shoji: off-white quente com fibras finíssimas. Brilha de leve
 *  (emissivo) porque a luz do lado de fora o atravessa. */
function texturaShoji() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f2ecdd';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 200; i++) {
    const x = ruido(i, 5) * 256;
    const y = ruido(i, 6) * 256;
    const l = 4 + ruido(i, 8) * 14;
    g.strokeStyle = `rgba(210,200,178,${0.15 * ruido(i, 4)})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + l, y + (ruido(i, 10) - 0.5) * 3);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Construção do cômodo
// ---------------------------------------------------------------------------

function criarCena(renderer) {
  const cena = new THREE.Scene();
  cena.background = new THREE.Color(FOG_COR);
  cena.fog = new THREE.FogExp2(FOG_COR, FOG_DENSIDADE);

  // --- materiais (reusados; foscos, não-metálicos) -----------------------
  // Tatami da sala: 3×5 esteiras de 2,0×1,0 m (proporção real 2:1), trama
  // alternada e heri — mapeado 1:1 (sem repetição de ladrilho).
  const matTatami = new THREE.MeshStandardMaterial({
    map: texturaTatami(3, 5),
    roughness: 0.96,
    metalness: 0,
  });

  const matMadeira = new THREE.MeshStandardMaterial({
    map: texturaMadeira('#c9a66b'),
    roughness: 0.8,
    metalness: 0,
  });
  const matMadeiraEsc = new THREE.MeshStandardMaterial({
    map: texturaMadeira('#7a5c3a'),
    color: 0x9b7a4f,
    roughness: 0.75,
    metalness: 0,
  });
  // Teto: ripado de madeira CLARA (sukiya) — não pode virar void no topo.
  const matTeto = new THREE.MeshStandardMaterial({
    map: texturaMadeira('#dccba6'),
    color: 0xd9cdac,
    roughness: 0.9,
    metalness: 0,
  });
  matTeto.map.repeat.set(7, 1);
  matTeto.map.wrapS = matTeto.map.wrapT = THREE.RepeatWrapping;
  // DoubleSide: com a porta do jardim, a casa também é vista DE FORA.
  const matParede = new THREE.MeshStandardMaterial({
    map: texturaParede(), roughness: 1, metalness: 0, side: THREE.DoubleSide,
  });
  matParede.map.repeat.set(3, 1.5); // o mosqueado de argila repete fino na parede
  const matShoji = new THREE.MeshStandardMaterial({
    map: texturaShoji(),
    emissive: new THREE.Color(0xfff4e0),
    emissiveIntensity: 0.72, // brilha como papel iluminado por trás
    roughness: 1,
    metalness: 0,
    side: THREE.DoubleSide, // o papel brilha dos dois lados (da varanda também)
  });

  // --- chão (tatami) ------------------------------------------------------
  const chao = new THREE.Mesh(new THREE.PlaneGeometry(LARGURA, PROFUND), matTatami);
  chao.rotation.x = -Math.PI / 2;
  chao.receiveShadow = true;
  cena.add(chao);

  // --- teto (ripado de madeira clara) ------------------------------------
  const teto = new THREE.Mesh(new THREE.PlaneGeometry(LARGURA, PROFUND), matTeto);
  teto.rotation.x = Math.PI / 2;
  teto.position.y = ALTURA;
  cena.add(teto);

  // --- paredes ------------------------------------------------------------
  // Direita (+X): reboco claro.
  const direita = new THREE.Mesh(new THREE.PlaneGeometry(PROFUND, ALTURA), matParede);
  direita.rotation.y = -Math.PI / 2;
  direita.position.set(LARGURA / 2, ALTURA / 2, 0);
  direita.receiveShadow = true;
  cena.add(direita);

  // Frente (+Z): reboco — fecha a sala (antes era aberta; agora a casa
  // também é vista de fora, do jardim).
  const frente = new THREE.Mesh(new THREE.PlaneGeometry(LARGURA, ALTURA), matParede);
  frente.rotation.y = Math.PI;
  frente.position.set(0, ALTURA / 2, PROFUND / 2);
  frente.receiveShadow = true;
  cena.add(frente);

  // Esquerda (-X): SHOJI — a parede de papel por onde o sol entra. É também a
  // PORTA DO JARDIM: os painéis do meio deslizam.
  const shoji = criarParedeShoji(matShoji, matMadeira);
  cena.add(shoji.grupo);

  // O jardim (lá fora): lago, ponte, caminho, karesansui, pavilhão do ensō...
  const jardim = criarJardim({ matMadeira, matMadeiraEsc });
  cena.add(jardim.grupo);

  // --- vigas (estrutura): rodapé/rodateto de madeira ---------------------
  cena.add(criarVigas(matMadeira));

  // --- tokonoma (nicho de honra) -----------------------------------------
  cena.add(criarTokonoma(matMadeira, matMadeiraEsc, matParede));
  // ...vestido: um arranjo (vaso + galho) na plataforma, sob o pergaminho.
  const arranjo = criarArranjoTokonoma();
  arranjo.position.set(-0.05, 0.1, -2.7);
  cena.add(arranjo);

  // --- andon (luminária de papel) no canto do fundo, à esquerda ----------
  const andon = criarAndon(matMadeiraEsc);
  andon.grupo.position.set(-2.15, 0, -1.7);
  cena.add(andon.grupo);

  // --- mesa baixa + almofada + bacia (preparada para a v9) ---------------
  // Canto frente-esquerda, aberto: não tapa obras nem bloqueia a caminhada.
  const mesa = criarMesaBaixa(matMadeira, matMadeiraEsc);
  mesa.position.set(-0.9, 0, 0.7);
  cena.add(mesa);

  // Devolve a cena + os materiais que a Fase 4 reusa (shoji p/ a luz por
  // hora; madeiras p/ as molduras dos kakemono) + o andon (luz/papel) que a
  // luz por hora modula.
  return {
    cena, matShoji, matMadeira, matMadeiraEsc,
    andonLuz: andon.luz, andonMat: andon.mat,
    paineis: shoji.paineis, jardim,
  };
}

// ---------------------------------------------------------------------------
// Fase 4 — as obras como kakemono (pergaminhos pendurados)
// ---------------------------------------------------------------------------

// Onde as obras ficam: a fundação no nicho de honra (元), as demais nas
// paredes de reboco (NUNCA no shoji — ele é a janela de luz). A PAREDE DO
// FUNDO (-Z), que ladeia o tokonoma, é a parede principal de quadros e enche
// PRIMEIRO — antes ficava vazia porque era a última na ordem. Os quadros
// evitam a abertura do nicho (x ≈ -0.35 a 1.25). Capacidade ~8 por cômodo
// (a Fase 5 ramifica em novos cômodos quando enche).
const SLOT_NICHO = { pos: [0.45, 1.2, -PROFUND / 2 - 0.5], ry: 0 };
const Z_FUNDO = -PROFUND / 2 + 0.04;
const X_DIR = LARGURA / 2 - 0.04;
const SLOTS_PAREDE = [
  // Parede do fundo (-Z): à esquerda do nicho (2) e à direita dele (1).
  { pos: [-2.3, 1.5, Z_FUNDO], ry: 0 },
  { pos: [-1.1, 1.5, Z_FUNDO], ry: 0 },
  { pos: [2.2, 1.5, Z_FUNDO], ry: 0 },
  // Parede direita (+X, reboco): a profundidade toda, bem espaçada.
  { pos: [X_DIR, 1.5, -2.0], ry: -Math.PI / 2 },
  { pos: [X_DIR, 1.5, -0.7], ry: -Math.PI / 2 },
  { pos: [X_DIR, 1.5, 0.6], ry: -Math.PI / 2 },
  { pos: [X_DIR, 1.5, 1.9], ry: -Math.PI / 2 },
];

const FOCO_DIST = 2.4; // a esta distância (e olhando p/ ela) a obra "foca"

/** Carrega um dataURL como textura (assíncrono). */
function carregarTextura(dataUrl) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(
      dataUrl,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        resolve(t);
      },
      undefined,
      () => resolve(null)
    );
  });
}

/** Monta um kakemono: a obra (proporção da imagem) numa moldura escura, com
 *  as hastes de madeira em cima e embaixo, como um pergaminho pendurado. A
 *  obra é levemente emissiva — legível de dia e à noite, como um quadro
 *  iluminado. */
function criarKakemono(textura, matMadeira, matMadeiraEsc, destaque) {
  const grupo = new THREE.Group();
  const aspecto = textura.image ? textura.image.width / textura.image.height : 1.6;
  const w = destaque ? 0.86 : 0.72; // a fundação um pouco maior
  const h = w / aspecto;

  // moldura/fundo de madeira escura
  const moldura = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.07, h + 0.07), matMadeiraEsc);
  grupo.add(moldura);

  // a obra
  const matObra = new THREE.MeshStandardMaterial({
    map: textura,
    emissive: 0xffffff,
    emissiveMap: textura,
    emissiveIntensity: 0.35,
    roughness: 0.95,
    metalness: 0,
  });
  const obra = new THREE.Mesh(new THREE.PlaneGeometry(w, h), matObra);
  obra.position.z = 0.012;
  grupo.add(obra);

  // hastes (rolos) de madeira clara em cima e embaixo
  const haste = new THREE.CylinderGeometry(0.018, 0.018, w + 0.14, 8);
  for (const dy of [h / 2 + 0.05, -h / 2 - 0.05]) {
    const r = new THREE.Mesh(haste, matMadeira);
    r.rotation.z = Math.PI / 2;
    r.position.set(0, dy, 0.012);
    r.castShadow = true;
    grupo.add(r);
  }
  // Guarda o tamanho da OBRA (sem moldura) — o foco usa a altura para
  // calcular a que distância a câmera a enquadra na tela.
  grupo.userData.tamanho = { w, h };
  return grupo;
}

/** Parede shoji = a PORTA DO JARDIM. Quatro painéis de papel em trilhos (como
 *  numa casa de verdade): os dois do meio correm por trás dos das pontas e
 *  abrem uma passagem de 2,5 m. Acima da viga kamoi (altura de porta), uma
 *  faixa fixa de papel vai até o teto. A treliça (kumiko) de cada painel
 *  CASTA sombra — é a grade de luz no tatami, a assinatura da sala.
 *  Devolve { grupo, paineis } — cada painel sabe onde fica fechado/aberto. */
const ALTURA_PORTA = 2.1;
const LARG_PAINEL = PROFUND / 4;

function criarPainelShoji(matShoji, matMadeira) {
  // construído no plano local XY (x = largura, y = altura), papel virado
  // para +Z; o grupo é girado para o papel olhar para dentro da sala
  const g = new THREE.Group();
  const papel = new THREE.Mesh(new THREE.PlaneGeometry(LARG_PAINEL, ALTURA_PORTA), matShoji);
  papel.position.y = ALTURA_PORTA / 2;
  g.add(papel);
  const ripa = (w, h, x, y, grossa) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, grossa ? 0.04 : 0.025), matMadeira);
    m.position.set(x, y, 0.015);
    m.castShadow = true;
    g.add(m);
  };
  const meia = LARG_PAINEL / 2;
  ripa(0.045, ALTURA_PORTA, -meia + 0.022, ALTURA_PORTA / 2, true); // montantes
  ripa(0.045, ALTURA_PORTA, meia - 0.022, ALTURA_PORTA / 2, true);
  ripa(LARG_PAINEL, 0.05, 0, 0.025, true); // travessas de baixo e de cima
  ripa(LARG_PAINEL, 0.045, 0, ALTURA_PORTA - 0.022, true);
  for (const x of [-meia / 3, meia / 3]) ripa(0.022, ALTURA_PORTA, x, ALTURA_PORTA / 2); // kumiko
  for (let j = 1; j <= 4; j++) ripa(LARG_PAINEL, 0.022, 0, (ALTURA_PORTA * j) / 5);
  g.userData.porta = true; // tocar num painel abre/fecha a porta
  return g;
}

function criarParedeShoji(matShoji, matMadeira) {
  const grupo = new THREE.Group();
  const x0 = -LARGURA / 2;

  // os 4 painéis: pontas no trilho de FORA, os do meio no de DENTRO (para
  // poderem correr por trás das pontas sem se atravessar)
  const zs = [-1.5, -0.5, 0.5, 1.5].map((k) => k * LARG_PAINEL);
  const paineis = zs.map((z, i) => {
    const pontas = i === 0 || i === 3;
    const g = criarPainelShoji(matShoji, matMadeira);
    g.rotation.y = Math.PI / 2; // papel virado para +X (para dentro)
    g.position.set(x0 + (pontas ? -0.03 : 0.03), 0, z);
    grupo.add(g);
    // aberto: o painel do meio vai para trás do painel da ponta do seu lado
    const zAberto = i === 1 ? zs[0] : i === 2 ? zs[3] : z;
    return { grupo: g, zFechado: z, zAberto };
  });

  // kamoi (a viga de cima dos trilhos) e shikii (o trilho do chão)
  const kamoi = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, PROFUND), matMadeira);
  kamoi.position.set(x0, ALTURA_PORTA + 0.045, 0);
  kamoi.castShadow = true;
  grupo.add(kamoi);
  const shikii = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, PROFUND), matMadeira);
  shikii.position.set(x0, 0.01, 0);
  grupo.add(shikii);

  // faixa fixa de papel acima da porta, com a sua treliça
  const hFaixa = ALTURA - ALTURA_PORTA - 0.09;
  const faixa = new THREE.Mesh(new THREE.PlaneGeometry(PROFUND, hFaixa), matShoji);
  faixa.rotation.y = Math.PI / 2;
  faixa.position.set(x0, ALTURA_PORTA + 0.09 + hFaixa / 2, 0);
  grupo.add(faixa);
  for (let i = 1; i < 8; i++) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.025, hFaixa, 0.025), matMadeira);
    v.position.set(x0 + 0.02, ALTURA_PORTA + 0.09 + hFaixa / 2, -PROFUND / 2 + (i * PROFUND) / 8);
    v.castShadow = true;
    grupo.add(v);
  }
  const topo = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, PROFUND), matMadeira);
  topo.position.set(x0 + 0.02, ALTURA - 0.04, 0);
  topo.castShadow = true;
  grupo.add(topo);

  return { grupo, paineis };
}

/** Vigas de madeira no encontro parede/teto (nageshi) — dão linha e escala. */
function criarVigas(matMadeira) {
  const grupo = new THREE.Group();
  const h = 0.12;
  const y = ALTURA - 0.5; // viga corrida abaixo do teto
  const fazer = (w, x, z, ry) => {
    const v = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), matMadeira);
    v.position.set(x, y, z);
    v.rotation.y = ry;
    v.castShadow = true;
    grupo.add(v);
  };
  fazer(LARGURA, 0, -PROFUND / 2 + 0.03, 0); // fundo
  fazer(PROFUND, LARGURA / 2 - 0.03, 0, -Math.PI / 2); // direita
  return grupo;
}

/** Tokonoma: o nicho de honra na parede do fundo. Plataforma de madeira
 *  elevada, painel ao fundo levemente recuado, o toko-bashira (pilar
 *  característico) de um lado e a viga rebaixada (otoshigake) por cima. O
 *  vazio do nicho É o protagonista (à la bonsai sozinho). */
function criarTokonoma(matMadeira, matMadeiraEsc, matParede) {
  const grupo = new THREE.Group();
  const lar = 1.6; // largura do nicho
  const prof = 0.55; // profundidade do RECUO (é isto que dá o nicho)
  const cx = 0.45; // deslocado do centro (assimetria japonesa)
  const zParede = -PROFUND / 2; // plano da parede do fundo
  const zNicho = zParede - prof; // o fundo recuado da alcova
  const aAb = ALTURA - 0.5; // altura da abertura (até a viga otoshigake)
  const xE = cx - lar / 2; // borda esquerda da abertura
  const xD = cx + lar / 2; // borda direita

  // helper: plano vertical de parede (normal +Z por padrão)
  const parede = (w, h, x, y, z, ry, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    return m;
  };

  // --- parede do fundo, RECORTADA ao redor da abertura do nicho ----------
  const larEsq = xE + LARGURA / 2; // painel à esquerda da abertura
  grupo.add(parede(larEsq, ALTURA, -LARGURA / 2 + larEsq / 2, ALTURA / 2, zParede, 0, matParede));
  const larDir = LARGURA / 2 - xD; // painel à direita
  grupo.add(parede(larDir, ALTURA, xD + larDir / 2, ALTURA / 2, zParede, 0, matParede));
  // painel acima da abertura (até o teto)
  grupo.add(parede(lar, ALTURA - aAb, cx, aAb + (ALTURA - aAb) / 2, zParede, 0, matParede));

  // --- interior da alcova (recuada) --------------------------------------
  const matNicho = matParede.clone();
  matNicho.color = new THREE.Color(0xd8ccb4); // um tom mais quente lá dentro
  // fundo recuado
  grupo.add(parede(lar, aAb, cx, aAb / 2, zNicho + 0.01, 0, matNicho));
  // laterais da alcova (ligam a abertura ao fundo recuado)
  grupo.add(parede(prof, aAb, xE + 0.005, aAb / 2, zParede - prof / 2, Math.PI / 2, matNicho));
  grupo.add(parede(prof, aAb, xD - 0.005, aAb / 2, zParede - prof / 2, -Math.PI / 2, matNicho));
  // teto da alcova (sob a viga)
  const tetoNicho = new THREE.Mesh(new THREE.PlaneGeometry(lar, prof), matMadeira);
  tetoNicho.rotation.x = Math.PI / 2;
  tetoNicho.position.set(cx, aAb - 0.005, zParede - prof / 2);
  grupo.add(tetoNicho);

  // plataforma elevada (toko) de madeira, no piso da alcova
  const plat = new THREE.Mesh(new THREE.BoxGeometry(lar, 0.1, prof), matMadeira);
  plat.position.set(cx, 0.05, zParede - prof / 2);
  plat.castShadow = true;
  plat.receiveShadow = true;
  grupo.add(plat);

  // toko-bashira: o pilar característico na borda da abertura, do chão até
  // a viga. Fica À FRENTE do plano da parede (z + 0.06) — se ficasse NO
  // plano, atravessava a parede e brigava por pixel (z-fighting no batente).
  const pilar = new THREE.Mesh(new THREE.BoxGeometry(0.1, aAb, 0.1), matMadeiraEsc);
  pilar.position.set(xE, aAb / 2, zParede + 0.06);
  pilar.castShadow = true;
  grupo.add(pilar);

  // otoshigake: a viga rebaixada que coroa a abertura — também à frente da
  // parede e do painel de cima, para não brigar com eles.
  const viga = new THREE.Mesh(new THREE.BoxGeometry(lar + 0.22, 0.16, 0.12), matMadeiraEsc);
  viga.position.set(cx, aAb + 0.01, zParede + 0.07);
  viga.castShadow = true;
  grupo.add(viga);

  return grupo;
}

/**
 * Arranjo do tokonoma: um vaso de cerâmica escura com um galho (ikebana
 * mínima, à moda do inverno — pouca folha, muito vazio). Fica na plataforma
 * do nicho, ao lado e abaixo do pergaminho da fundação.
 *
 * PREPARAÇÃO (feature futura): este é um arranjo-PADRÃO provisório. A ideia é
 * que o usuário possa, mais adiante, "cultivar" o próprio bonsai/ikebana —
 * então isto é uma VAGA DE HONRA já montada (vaso + suporte), com um galho
 * genérico que será trocado pelo arranjo do usuário. Nada aqui é definitivo.
 */
function criarArranjoTokonoma() {
  const grupo = new THREE.Group();

  // Vaso: cerâmica escura fosca, ligeiramente cônica.
  const matCeramica = new THREE.MeshStandardMaterial({ color: 0x3c3a3b, roughness: 0.6, metalness: 0 });
  const vaso = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.28, 18), matCeramica);
  vaso.position.y = 0.14;
  vaso.castShadow = true;
  vaso.receiveShadow = true;
  grupo.add(vaso);

  // Galhos: cilindros finos orientados de A→B (madeira escura).
  const matGalho = new THREE.MeshStandardMaterial({ color: 0x4b3a2a, roughness: 0.9, metalness: 0 });
  const galho = (ax, ay, az, bx, by, bz, r) => {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const comp = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r, comp, 6), matGalho);
    m.position.copy(a).lerp(b, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.castShadow = true;
    grupo.add(m);
  };
  galho(0, 0.27, 0, -0.14, 0.64, -0.04, 0.012); // tronco subindo e pendendo à esquerda
  galho(-0.07, 0.46, -0.02, 0.05, 0.68, 0.05, 0.008); // ramo secundário à direita

  // Poucas folhas: planos verdes pequenos (o toque de natureza).
  const matFolha = new THREE.MeshStandardMaterial({
    color: 0x5f7048, roughness: 0.85, metalness: 0, side: THREE.DoubleSide,
  });
  const folha = (x, y, z, s, ry) => {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(s, s * 1.9), matFolha);
    f.position.set(x, y, z);
    f.rotation.set(-0.4, ry, 0.35);
    grupo.add(f);
  };
  folha(-0.14, 0.62, -0.04, 0.06, 0.4);
  folha(0.05, 0.66, 0.05, 0.05, -0.6);
  folha(-0.05, 0.52, 0.0, 0.045, 1.2);

  return grupo;
}

/**
 * Andon: a luminária de papel washi com armação de madeira escura. Emite um
 * brilho quente e ÍNTIMO — um segundo foco de luz além do sol pelos shoji,
 * lindo à noite. Devolve { grupo, luz, mat } para que a luz por hora module
 * sua intensidade (forte à noite, quase apagada de dia).
 */
function criarAndon(matMadeiraEsc) {
  const grupo = new THREE.Group();
  const larg = 0.28;
  const alt = 0.46;
  const yBase = 0.1; // levanta a caixa sobre uma basezinha

  // papel washi (emissivo): a "tela" da luz
  const matPapel = new THREE.MeshStandardMaterial({
    map: texturaShoji(),
    color: 0xfff0d6,
    emissive: new THREE.Color(0xffb867),
    emissiveIntensity: 0.6,
    roughness: 1,
    metalness: 0,
  });
  const papel = new THREE.Mesh(new THREE.BoxGeometry(larg, alt, larg), matPapel);
  papel.position.y = yBase + alt / 2;
  grupo.add(papel);

  // base e tampa de madeira escura
  const base = new THREE.Mesh(new THREE.BoxGeometry(larg + 0.07, 0.06, larg + 0.07), matMadeiraEsc);
  base.position.y = yBase - 0.01;
  base.castShadow = true;
  base.receiveShadow = true;
  grupo.add(base);
  const tampa = new THREE.Mesh(new THREE.BoxGeometry(larg + 0.07, 0.045, larg + 0.07), matMadeiraEsc);
  tampa.position.y = yBase + alt + 0.02;
  tampa.castShadow = true;
  grupo.add(tampa);

  // 4 montantes nos cantos (a armação)
  const montante = new THREE.BoxGeometry(0.022, alt, 0.022);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(montante, matMadeiraEsc);
      m.position.set((sx * larg) / 2, yBase + alt / 2, (sz * larg) / 2);
      m.castShadow = true;
      grupo.add(m);
    }
  }

  // a luz dentro do papel: quente, curta, sem sombra (barata)
  const luz = new THREE.PointLight(0xffb267, 0.6, 3.0, 2.0);
  luz.position.set(0, yBase + alt / 2, 0);
  grupo.add(luz);

  return { grupo, luz, mat: matPapel };
}

/**
 * Mesa baixa (chabudai) + almofada (zabuton) + bacia (suiban). PEÇA PREPARADA
 * para a v9: este será o lugar de onde se PINTA — a bacia de suminagashi
 * sobre a mesa, em POV sentado ("sentar é pintar, levantar é contemplar"). A
 * almofada marca onde o pintor senta (de costas para a entrada, o shoji à sua
 * esquerda — a luz da pintura entra pelo papel, como no ateliê).
 *
 * A superfície da água é um PLACEHDER estático (um plano com a cor do papel/
 * água parada). NÃO há simulação nem integração 2D↔3D aqui — isso é a
 * "costura" da v9 (render-to-texture do motor de fluido sobre este plano).
 */
function criarMesaBaixa(matMadeira, matMadeiraEsc) {
  const grupo = new THREE.Group();

  // tampo
  const tampo = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.04, 0.54), matMadeira);
  tampo.position.y = 0.28;
  tampo.castShadow = true;
  tampo.receiveShadow = true;
  grupo.add(tampo);
  // 4 pernas curtas
  const perna = new THREE.BoxGeometry(0.045, 0.28, 0.045);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(perna, matMadeiraEsc);
      p.position.set(sx * 0.35, 0.14, sz * 0.22);
      p.castShadow = true;
      grupo.add(p);
    }
  }

  // bacia (suiban): moldura de laca escura + a superfície d'água (placeholder)
  const matLaca = new THREE.MeshStandardMaterial({ color: 0x241f1b, roughness: 0.45, metalness: 0 });
  const bacia = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.34), matLaca);
  bacia.position.y = 0.33;
  bacia.castShadow = true;
  grupo.add(bacia);
  // PLACEHOLDER da água: plano com cor de papel/água parada (sem simulação).
  // A v9 troca este map por uma textura render-to-texture do motor de fluido.
  const matAgua = new THREE.MeshStandardMaterial({ color: 0xdbe0db, roughness: 0.25, metalness: 0 });
  const agua = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.28), matAgua);
  agua.rotation.x = -Math.PI / 2;
  agua.position.set(0, 0.355, 0);
  grupo.add(agua);

  // zabuton (almofada): tecido índigo fosco, onde o pintor senta.
  const matTecido = new THREE.MeshStandardMaterial({ color: 0x3f4b66, roughness: 0.95, metalness: 0 });
  const zabuton = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.52), matTecido);
  zabuton.position.set(0, 0.04, 0.62); // do lado da entrada (POV sentado da v9)
  zabuton.castShadow = true;
  zabuton.receiveShadow = true;
  grupo.add(zabuton);

  return grupo;
}

// ---------------------------------------------------------------------------
// Luz (a alma do espaço)
// ---------------------------------------------------------------------------

function criarLuz(cena) {
  // Sol: luz direcional vinda de FORA do shoji (esquerda, alto), entrando
  // em ângulo e correndo pelo tatami. Sombras longas e MACIAS.
  const sol = new THREE.DirectionalLight(LUZ_COR, LUZ_INTENSIDADE);
  sol.position.set(-7, 6, 3); // atrás/acima do shoji esquerdo
  sol.target.position.set(1.5, 0, -1);
  sol.castShadow = true;
  // Mapa de sombra 1024 com frustum JUSTO à sala (s=5): mesma densidade de
  // textel que um 2048 frouxo, por metade do custo. A sombra é recalculada
  // só algumas vezes por segundo (autoUpdate=false; ver criarGaleria) — a
  // cena é estática e o sol anda devagar, então não precisa refazer a 60fps.
  sol.shadow.mapSize.set(1024, 1024);
  // Penumbra ampla (VSM): raio + amostras de blur = sombra macia, sem o
  // serrilhado da grade. normalBias afasta o acne das superfícies.
  sol.shadow.radius = 9;
  sol.shadow.blurSamples = 16;
  sol.shadow.bias = -0.0004;
  sol.shadow.normalBias = 0.04;
  const s = 5;
  sol.shadow.camera.left = -s;
  sol.shadow.camera.right = s;
  sol.shadow.camera.top = s;
  sol.shadow.camera.bottom = -s;
  sol.shadow.camera.near = 0.5;
  sol.shadow.camera.far = 24;
  cena.add(sol);
  cena.add(sol.target);

  // Ambiente: hemisférica baixa e quente preenchendo as sombras (sem
  // estourar). Céu quente, chão da palha refletindo de volta.
  const ceu = new THREE.HemisphereLight(AMBIENTE_COR, COR_TATAMI, AMBIENTE_INTENSIDADE);
  cena.add(ceu);

  return { sol, ceu };
}

// ---------------------------------------------------------------------------
// O céu: uma cúpula com degradê (horizonte → zênite) que acompanha a câmera.
// O horizonte tem a MESMA cor da névoa — os prédios distantes se dissolvem
// nele sem emenda. Passa pelo mesmo tone mapping dos materiais.
// ---------------------------------------------------------------------------

function criarCeu() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      horizonte: { value: new THREE.Color(FOG_COR) },
      zenite: { value: new THREE.Color(0x8fa6bf) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // sempre no fundo (profundidade máxima)
      }`,
    fragmentShader: `
      uniform vec3 horizonte;
      uniform vec3 zenite;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(horizonte, zenite, pow(h, 0.55));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const ceu = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat);
  ceu.frustumCulled = false;
  ceu.renderOrder = -1;
  return ceu;
}

// ---------------------------------------------------------------------------
// Luz viva: o ciclo do dia (color grading 3D real, não filtro 2D)
//
// Reaproveita o conceito do ciclo da v3, mas agora como LUZ de verdade: a
// cor e a intensidade do sol, o ambiente, o fundo/fog, a exposição e até o
// brilho do papel shoji mudam com a hora REAL. É o coração poético — de
// madrugada a sala é luar azul e sombras longas; ao meio-dia, neutra e
// clara; ao entardecer, a madeira doura.
// ---------------------------------------------------------------------------

/** Quadros-chave da luz, de 3 em 3 horas (cíclicos: 24h volta ao 0h). Cada
 *  um descreve a luz daquele instante. Chutes iniciais — calibrar no tato. */
const QUADROS_LUZ = [
  // h,  corSol,    intSol, corAmb,    intAmb, corFundo,  elevSol, expo, shoji, corShoji
  [0, 0x8fa9d8, 0.5, 0x2b3a5a, 0.36, 0x121a2e, 0.34, 0.88, 0.32, 0x9fb8ec], // meia-noite (luar azul)
  [3, 0x88a0d0, 0.46, 0x283655, 0.34, 0x101626, 0.3, 0.88, 0.3, 0x9ab2ea], //  madrugada
  [6, 0xccd2e2, 1.2, 0xb7c1d2, 0.82, 0xc4c8cb, 0.16, 1.0, 0.55, 0xe7edf6], //  amanhecer (frio, claro)
  [9, 0xffeccf, 2.1, 0xe6dcc6, 1.0, 0xd6cdba, 0.46, 1.0, 0.78, 0xfff1da], //   manhã
  [12, 0xfff4e6, 2.5, 0xeae2cf, 1.1, 0xd9d3c2, 0.7, 1.0, 0.9, 0xfff6ea], //    meio-dia (neutro, claro)
  [15, 0xffe7c2, 2.25, 0xe9dabf, 1.0, 0xd8ccac, 0.5, 1.0, 0.85, 0xffe9c8], //  tarde (começa a dourar)
  [18, 0xffc887, 1.95, 0xdcc299, 0.86, 0xddc196, 0.15, 1.02, 0.7, 0xffce93], // dourada (âmbar, sombras longas)
  [21, 0xc88e58, 0.95, 0x5e4d3a, 0.5, 0x352a1e, 0.28, 0.92, 0.42, 0xe2a875], // anoitecer
];

const suave3 = (t) => t * t * (3 - 2 * t);

/** Interpola componente a componente um canal hex (sRGB simples). */
function lerpHex(a, b, t) {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (
    ((Math.round(ar + (br - ar) * t) << 16) |
      (Math.round(ag + (bg - ag) * t) << 8) |
      Math.round(ab + (bb - ab) * t)) >>>
    0
  );
}

/**
 * A luz numa hora qualquer (função pura): interpola ciclicamente entre os
 * quadros-chave com smoothstep. A virada da meia-noite é tão suave quanto
 * qualquer outra (0h e 24h são o mesmo ponto).
 *
 * @param {Date} date
 * @returns {{ corSol, intSol, corAmb, intAmb, corFundo, elevSol, expo, shoji }}
 */
export function luzDaHora(date) {
  const hora = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const passo = 24 / QUADROS_LUZ.length; // 3h
  const i = Math.floor(hora / passo) % QUADROS_LUZ.length;
  const j = (i + 1) % QUADROS_LUZ.length;
  let frac = (hora - QUADROS_LUZ[i][0]) / passo;
  if (frac < 0) frac += 24 / passo;
  const t = suave3(Math.min(Math.max(frac, 0), 1));
  const a = QUADROS_LUZ[i];
  const b = QUADROS_LUZ[j];
  const num = (k) => a[k] + (b[k] - a[k]) * t;
  return {
    corSol: lerpHex(a[1], b[1], t),
    intSol: num(2),
    corAmb: lerpHex(a[3], b[3], t),
    intAmb: num(4),
    corFundo: lerpHex(a[5], b[5], t),
    elevSol: num(6),
    expo: num(7),
    shoji: num(8),
    corShoji: lerpHex(a[9], b[9], t),
  };
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

/**
 * Cria a galeria 3D dentro de um <canvas>. Retorna { render, redimensionar,
 * dispose, camera, cena, luz } — Fase 1 só precisa render/redimensionar.
 */
export function criarGaleria(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  let tetoDPR = DPR_MAXIMO; // teto do pixelRatio (a qualidade adaptativa baixa)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tetoDPR));
  renderer.shadowMap.enabled = true;
  // VSM (variance shadow map): sombras de penumbra LARGA e macia — a luz que
  // entra por papel é difusa, não cria a grade dura de "3D de jogo". O blur é
  // controlado por shadow.radius + shadow.blurSamples (ver criarLuz).
  renderer.shadowMap.type = THREE.VSMShadowMap;
  // A sombra NÃO se refaz a cada quadro (autoUpdate=false): a cena é estática
  // e o sol anda devagar, então recalcular a 60fps era desperdício — o
  // segundo render (mapa de sombra + blur VSM) dobrava o custo do quadro.
  // Em vez disso, marcamos needsUpdate algumas vezes por segundo (atualizarLuz).
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true; // gera a primeira sombra
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const { cena, matShoji, matMadeira, matMadeiraEsc, andonLuz, andonMat, paineis, jardim } = criarCena(renderer);
  const luz = criarLuz(cena);
  const ceu = criarCeu();
  cena.add(ceu);

  // Grupo das obras penduradas (limpo e remontado a cada abertura).
  const grupoObras = new THREE.Group();
  cena.add(grupoObras);
  const penduradas = []; // { dados, pos: Vector3 }

  /**
   * Pendura a coleção: a fundação no nicho de honra, as demais nas paredes
   * (com vazio entre elas). Cada obra: { id, nome, haiku, ehFundacao,
   * imagem(dataURL) }. Async (carrega as texturas).
   */
  async function pendurarObras(lista) {
    grupoObras.clear();
    penduradas.length = 0;
    let iParede = 0;
    for (const o of lista) {
      if (!o.imagem) continue;
      const slot = o.ehFundacao ? SLOT_NICHO : SLOTS_PAREDE[iParede++];
      if (!slot) continue; // excedeu a capacidade do cômodo (Fase 5: novo cômodo)
      const tex = await carregarTextura(o.imagem);
      if (!tex) continue;
      const km = criarKakemono(tex, matMadeira, matMadeiraEsc, o.ehFundacao);
      km.position.set(slot.pos[0], slot.pos[1], slot.pos[2]);
      km.rotation.y = slot.ry;
      grupoObras.add(km);
      // Dados que o clique-para-focar lê (subindo a árvore do mesh atingido):
      // a obra, o centro no mundo e a NORMAL da parede (para onde a obra
      // "olha"), além do tamanho já guardado no userData do kakemono.
      const centro = new THREE.Vector3(slot.pos[0], slot.pos[1], slot.pos[2]);
      const normal = new THREE.Vector3(Math.sin(slot.ry), 0, Math.cos(slot.ry));
      km.userData.obra = o;
      km.userData.centro = centro;
      km.userData.normal = normal;
      penduradas.push({ dados: o, pos: centro.clone() });
    }
  }

  const _fwd = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  /** A obra "em foco" (perto e na direção do olhar), ou null — para o
   *  rótulo de nome+haiku da camada 2D. */
  function obraEmFoco() {
    camera.getWorldDirection(_fwd);
    let melhor = null;
    let melhorDist = FOCO_DIST;
    for (const p of penduradas) {
      const d = p.pos.distanceTo(camera.position);
      if (d > FOCO_DIST) continue;
      _dir.subVectors(p.pos, camera.position).normalize();
      if (_fwd.dot(_dir) < 0.6) continue; // só conta se estiver olhando p/ ela
      if (d < melhorDist) {
        melhorDist = d;
        melhor = p.dados;
      }
    }
    return melhor;
  }

  // far longo: lá fora se vê a cidade até o horizonte (a névoa esconde o fim)
  const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 1000);
  // Olho humano perto da entrada, olhando para o tokonoma (fundo).
  camera.position.set(1.6, 1.45, 1.8);
  camera.lookAt(-0.8, 1.1, -PROFUND / 2);

  // Estado de luz ATUAL (suavizado): transiciona para luzDaHora a cada
  // quadro, então a virada minuto a minuto é imperceptível (e mudanças
  // forçadas para teste levam ~2s).
  const atual = {
    corSol: new THREE.Color(LUZ_COR),
    corAmb: new THREE.Color(AMBIENTE_COR),
    corFundo: new THREE.Color(FOG_COR),
    intSol: LUZ_INTENSIDADE,
    intAmb: AMBIENTE_INTENSIDADE,
    elevSol: 0.5,
    expo: 1.0,
    shoji: matShoji.emissiveIntensity,
    corShoji: matShoji.emissive.clone(),
    andonI: andonLuz.intensity, // intensidade da luz do andon
    andonE: andonMat.emissiveIntensity, // brilho do papel do andon
  };

  const tmpCor = new THREE.Color();
  const _dirSol = new THREE.Vector3();
  let acumSombra = 1; // força um recálculo de sombra logo no 1º quadro

  /** Aplica luzDaHora(date), interpolando suavemente o estado atual. */
  function atualizarLuz(date, dt) {
    const alvo = luzDaHora(date);
    const k = Math.min(1, dt * 0.6); // ~2s p/ acomodar uma troca brusca
    const lerp = (a, b) => a + (b - a) * k;

    atual.corSol.lerp(tmpCor.setHex(alvo.corSol), k);
    atual.corAmb.lerp(tmpCor.setHex(alvo.corAmb), k);
    atual.corFundo.lerp(tmpCor.setHex(alvo.corFundo), k);
    atual.corShoji.lerp(tmpCor.setHex(alvo.corShoji), k);
    atual.intSol = lerp(atual.intSol, alvo.intSol);
    atual.intAmb = lerp(atual.intAmb, alvo.intAmb);
    atual.elevSol = lerp(atual.elevSol, alvo.elevSol);
    atual.expo = lerp(atual.expo, alvo.expo);
    atual.shoji = lerp(atual.shoji, alvo.shoji);

    luz.sol.color.copy(atual.corSol);
    luz.sol.intensity = atual.intSol;
    // Elevação do sol: baixo = sombras longas (amanhecer/entardecer); alto
    // = sombras curtas (meio-dia). Azimute fixo (vem de fora do shoji).
    luz.sol.position.set(-8, 1.4 + atual.elevSol * 9, 3);
    luz.ceu.color.copy(atual.corAmb);
    luz.ceu.intensity = atual.intAmb;
    cena.background.copy(atual.corFundo);
    cena.fog.color.copy(atual.corFundo);
    // o céu: horizonte = névoa; zênite mais fundo — azulado de dia, quase
    // preto-azul à noite
    const claro = Math.min(1, Math.max(0, (atual.intSol - 0.6) / 1.7));
    ceu.material.uniforms.horizonte.value.copy(atual.corFundo);
    ceu.material.uniforms.zenite.value
      .copy(atual.corFundo)
      .multiplyScalar(0.55 + claro * 0.2)
      .lerp(tmpCor.setHex(0x6e8fb8), claro * 0.42);
    renderer.toneMappingExposure = atual.expo;
    matShoji.emissiveIntensity = atual.shoji;
    matShoji.emissive.copy(atual.corShoji); // papel quente de dia, azul-lunar à noite

    // Andon: acende ao anoitecer e quase apaga de dia (não compete com o sol).
    // 'dia' ∈ [0,1] a partir da intensidade-alvo do sol (0.46 noite → 2.5 meio-dia).
    const dia = Math.min(1, Math.max(0, (alvo.intSol - 0.6) / 1.7));
    atual.andonI = lerp(atual.andonI, 0.12 + (1 - dia) * 1.05);
    atual.andonE = lerp(atual.andonE, 0.2 + (1 - dia) * 0.75);
    andonLuz.intensity = atual.andonI;
    andonMat.emissiveIntensity = atual.andonE;
    jardim.matLuz.emissiveIntensity = atual.andonE * 1.2; // as lanternas do jardim também
    jardim.cidade.noite((1 - dia) * (1 - dia)); // janelas e postes acendem
    // a água reflete o mesmo céu e brilha com o mesmo sol
    jardim.agua.luz({
      corCeu: tmpCor.copy(ceu.material.uniforms.horizonte.value).lerp(ceu.material.uniforms.zenite.value, 0.35),
      corSol: atual.corSol,
      intSol: atual.intSol,
      dirSol: _dirSol.copy(luz.sol.position).sub(luz.sol.target.position),
    });

    // Recalcula a sombra ~4×/s (o sol mudou um tiquinho): imperceptível, mas
    // poupa o segundo render na maioria dos quadros.
    acumSombra += dt;
    if (acumSombra >= 0.25) {
      renderer.shadowMap.needsUpdate = true;
      acumSombra = 0;
    }
  }

  function redimensionar() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  }

  /**
   * Qualidade adaptativa: chamada pelo monitor de FPS quando o quadro pesa.
   * Nível 0 = cheio; cada nível baixa o custo sem mudar a composição —
   * primeiro o pixelRatio (preenchimento, o gargalo no retina do celular),
   * depois o tamanho do mapa de sombra. Só desce numa sessão (sobe de novo
   * ao reabrir o templo).
   */
  function definirQualidade(nivel) {
    const tetos = [DPR_MAXIMO, 1.5, 1.0, 0.75];
    tetoDPR = tetos[Math.min(nivel, tetos.length - 1)];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tetoDPR));
    const lado = nivel >= 3 ? 512 : 1024;
    if (luz.sol.shadow.mapSize.x !== lado) {
      luz.sol.shadow.mapSize.set(lado, lado);
      if (luz.sol.shadow.map) {
        luz.sol.shadow.map.dispose();
        luz.sol.shadow.map = null; // três recria no tamanho novo
      }
    }
    renderer.shadowMap.needsUpdate = true;
    jardim.agua.definirQualidade(nivel); // nível ≥ 2: o lago reflete só o céu
    redimensionar();
  }

  function render() {
    // o lago reflete a cena (uma passada extra, em meia resolução) só quando
    // o jardim está à vista
    if (jardim.grupo.visible) jardim.agua.refletir(renderer, cena, camera);
    renderer.render(cena, camera);
  }

  function dispose() {
    renderer.dispose();
  }

  // --- a PORTA DO JARDIM ------------------------------------------------------
  // 0 = fechada, 1 = aberta. Os painéis do meio correm suavemente (~0,8 s).
  let portaAlvo = 0;
  let portaAtual = 0;
  const suave = (t) => t * t * (3 - 2 * t);

  function alternarPorta() {
    portaAlvo = portaAlvo ? 0 : 1;
  }

  /** Anima a porta e decide se o jardim existe para a GPU: com a porta
   *  fechada e a câmera dentro, ele é invisível (o papel não deixa ver) e
   *  não custa nada. Chamado a cada quadro pela navegação. */
  let relogio = 0; // tempo do jardim (vento, água)
  function animar(dt, reduz) {
    relogio += reduz ? dt * 0.25 : dt; // movimento reduzido: brisa bem mansa
    jardim.atualizar(relogio);
    if (portaAtual !== portaAlvo) {
      const passo = reduz ? 1 : dt * 1.25;
      portaAtual = portaAlvo > portaAtual ? Math.min(portaAlvo, portaAtual + passo) : Math.max(portaAlvo, portaAtual - passo);
      const e = suave(portaAtual);
      for (const p of paineis) p.grupo.position.z = p.zFechado + (p.zAberto - p.zFechado) * e;
      renderer.shadowMap.needsUpdate = true; // a sombra do kumiko acompanha
    }
    const fora = camera.position.x < X_SHOJI;
    jardim.grupo.visible = portaAtual > 0 || fora;
    // a névoa abre quando a porta abre (ou quando se está lá fora): dentro,
    // a sala tem a sua bruma; fora, a cidade vai sumindo até o horizonte
    const abertura = fora ? 1 : suave(portaAtual);
    cena.fog.density = FOG_DENSIDADE + (FOG_FORA - FOG_DENSIDADE) * abertura;
    ceu.visible = jardim.grupo.visible;
    ceu.position.copy(camera.position);
  }

  redimensionar();
  return {
    render,
    redimensionar,
    dispose,
    camera,
    cena,
    luz,
    renderer,
    atualizarLuz,
    pendurarObras,
    obraEmFoco,
    definirQualidade,
    // jardim
    animar,
    alternarPorta,
    portaAberta: () => portaAtual > 0.98,
    portaFechando: () => portaAlvo === 0,
    jardim,
    superficies: jardim.superficies,
    aoAlterarSuperficie: null, // (id) => …  — o main salva a areia/o papel
  };
}

// ---------------------------------------------------------------------------
// Navegação em primeira pessoa (contemplativa, à prova de enjoo)
//
// Dois gestos só, iguais no mouse e no toque:
//   - ARRASTAR  → olhar ao redor (gira yaw/pitch; pitch limitado, sem rolar)
//   - TOCAR/CLICAR (sem arrastar) → se for numa OBRA, FOCA nela (aproxima até
//     quase tela cheia, de frente, com o poema embaixo); senão, caminha
//     suavemente até aquele ponto (raycast no chão/parede).
//
// Em FOCO, a vista trava de frente para a obra e o gesto vira ZOOM:
//   - roda do mouse (desktop) ou pinça de dois dedos (celular) aproxima/afasta.
// Sair do foco (botão 墨 / Esc) devolve o controle de caminhar e olhar de onde
// a câmera parou — sem teleporte.
//
// Não há WASD nem corrida: é uma "caminhada assistida", mais quieta e sem
// balanço de câmera (a metáfora do templo pede contemplação, não FPS).
// ---------------------------------------------------------------------------

const ALTURA_OLHO = 1.5; // altura dos olhos (m)
const SENS_OLHAR = 0.0010; // rad por pixel arrastado
const PITCH_LIMITE = 0.5; // ~28°: não dá para olhar o teto/chão por inteiro
const LIMIAR_ARRASTE = 6; // px: abaixo disso, é um toque (caminhar/focar)
const VEL_OLHAR = 18; // amortecimento do olhar (maior = mais responsivo)
const VEL_CAMINHAR = 2.2; // suavização do deslocamento (maior = mais rápido)
const DIST_PARADA = 1.9; // para a esta distância do ponto clicado (m)
const MARGEM_PAREDE = 0.8; // não encosta nas paredes

// Foco numa obra
const VEL_FOCO = 5; // suavização da aproximação ao focar (maior = mais rápido)
const FOCO_FILL = 0.66; // fração da ALTURA da tela que a obra ocupa ao focar
const FOCO_BOOM = 0.16; // abaixa a câmera (sobe a obra na tela; sobra p/ o poema)
const FOCO_MIN = 0.45; // zoom máximo de aproximação (m)
const FOCO_MAX = 2.4; // zoom máximo de afastamento (m)

const trava = (v, a, b) => Math.max(a, Math.min(b, v));
// Amortecimento INDEPENDENTE de FPS: fração a interpolar neste quadro para um
// tempo-resposta ~1/k, igual a 30 ou 60fps (1−e^(−k·dt) ≈ k·dt para dt pequeno,
// mas estável quando o quadro engasga). É o que faz a câmera continuar macia
// mesmo na queda de FPS — em vez de pular ou arrastar.
const amort = (k, dt) => 1 - Math.exp(-k * dt);

/**
 * Instala a navegação num canvas sobre uma galeria. Retorna
 * { atualizar(dt), focoAtual(), sairFoco(), atividadeAtual(), sairAtividade() }
 * — atualizar() roda uma vez por quadro antes de render; focoAtual() devolve a
 * obra focada (ou null) p/ a camada 2D montar o poema; atividadeAtual() devolve
 * o id da superfície em que se está pintando (karesansui/enso) ou null.
 *
 * Três modos:
 *   LIVRE     — arrastar olha; tocar caminha / foca obra / abre a porta /
 *               entra numa atividade do jardim.
 *   FOCO      — de frente para uma obra, com zoom (roda/pinça).
 *   ATIVIDADE — a câmera desce sobre a areia ou o papel e o gesto PINTA nele.
 */
const VEL_MAX = 2.6; // m/s: teto da caminhada (no jardim as distâncias são longas)
// móveis da sala para o teclado não atravessar: [x, z, raio] (andon e mesa
// baixa — ver criarCena)
const OBSTACULOS_SALA = [
  [-2.15, -1.7, 0.5],
  [-0.9, 0.7, 0.75],
];
const ZONA_BORDA_X = 0.13; // fração da largura, de cada lado, que gira a vista
const ZONA_BORDA_Y = 0.1; // fração da altura (em cima/embaixo) que inclina
const VEL_BORDA_YAW = 1.5; // rad/s no fundo da borda
const VEL_BORDA_PITCH = 0.7; // rad/s
const VEL_TECLADO = 1.7; // m/s: andar com WASD (passo calmo)
const VEL_PORTA = 2.2; // m/s nos trechos intermediários da rota (sem frear)
const DUR_ATIVIDADE = 1.1; // s: descida da câmera até a superfície (e volta)
const ATIVIDADE_FILL = 0.84; // fração da tela que a superfície ocupa

export function instalarNavegacao(canvas, galeria, reduzMovimento) {
  const { camera } = galeria;

  // Estado: yaw=0 olha para o fundo (−Z, o tokonoma); pitch levemente baixo.
  // O arrasto move o ALVO (yawAlvo/pitchAlvo); a vista (yaw/pitch) persegue o
  // alvo com amortecimento — o olhar fica buttery, sem trepidar.
  let yaw = 0;
  let pitch = -0.04;
  let yawAlvo = 0;
  let pitchAlvo = -0.04;
  const pos = new THREE.Vector3(camera.position.x, ALTURA_OLHO, camera.position.z);
  // A caminhada segue uma ROTA (lista de pontos): para sair ou entrar na casa
  // ela passa pela porta, em vez de atravessar a parede.
  let rota = [];
  const raycaster = new THREE.Raycaster();
  const dir = new THREE.Vector3();
  const _v = new THREE.Vector3();
  const _m = new THREE.Matrix4();
  const CIMA = new THREE.Vector3(0, 1, 0);

  /** Altura do chão onde se está: tatami (0) dentro; varanda/jardim fora. */
  const alturaChao = (x, z) => (x > X_SHOJI ? 0 : galeria.jardim.alturaDoChao(x, z));

  // --- estado de FOCO ------------------------------------------------------
  let focado = false;
  let focoObra = null;
  const focoCentro = new THREE.Vector3();
  const focoNormal = new THREE.Vector3();
  let focoH = 0.5; // altura da obra (m)
  let distFoco = 0.9; // distância câmera→obra em foco (zoom)

  // --- estado de ATIVIDADE (pintar na areia / no papel do jardim) ----------
  // { sup, fase: 'entrando'|'ativa'|'saindo', t, de:{p,q}, para:{p,q},
  //   salvo: { p, yaw, pitch } } — salvo = onde se estava em pé, para voltar.
  let atividade = null;
  let pintando = false;

  // --- ponteiros (1 = arrastar/tocar; 2 = pinça p/ zoom em foco) -----------
  const ponteiros = new Map(); // id → {x, y}
  let idArraste = null;
  let ultimoX = 0;
  let ultimoY = 0;
  let andouX = 0;
  let andouY = 0;
  let distPinca = 0;

  function distanciaPonteiros() {
    const v = [...ponteiros.values()];
    if (v.length < 2) return 0;
    return Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y);
  }

  function raioDaTela(e) {
    const r = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1),
      camera
    );
  }

  /** Ponto do gesto na superfície da atividade → pixel do canvas dela. */
  function pixelNaSuperficie(e) {
    raioDaTela(e);
    const h = raycaster.intersectObject(atividade.sup.mesh, false)[0];
    if (!h || !h.uv) return null;
    const c = atividade.sup.motor.canvas;
    return { x: h.uv.x * c.width, y: (1 - h.uv.y) * c.height };
  }

  // --- OLHAR PELAS BORDAS (mouse) -------------------------------------------
  // No computador, levar o cursor até a borda da tela gira a vista para
  // aquele lado — quanto mais fundo na borda, mais rápido (entrada suave).
  // Em cima/embaixo inclina o olhar. Some ao sair do canvas (ex.: ao passar
  // sobre um botão) ou com o botão do mouse apertado (aí é o arrasto).
  const borda = { x: 0, y: 0 };
  const intensidade = (n, zona) => {
    const t = (Math.abs(n) - (1 - 2 * zona)) / (2 * zona);
    return t <= 0 ? 0 : Math.sign(n) * Math.min(1, t) * Math.min(1, t);
  };
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.buttons) {
      borda.x = borda.y = 0;
      return;
    }
    const r = canvas.getBoundingClientRect();
    borda.x = intensidade(((e.clientX - r.left) / r.width) * 2 - 1, ZONA_BORDA_X);
    borda.y = intensidade(((e.clientY - r.top) / r.height) * 2 - 1, ZONA_BORDA_Y);
    const lado = borda.x < 0 ? 'w-resize' : borda.x > 0 ? 'e-resize' : '';
    const alto = borda.y < 0 ? 'n-resize' : borda.y > 0 ? 's-resize' : '';
    canvas.style.cursor = focado || atividade ? '' : lado || alto;
  });
  const zerarBorda = () => {
    borda.x = borda.y = 0;
    canvas.style.cursor = '';
  };
  canvas.addEventListener('pointerleave', zerarBorda);
  window.addEventListener('blur', zerarBorda);

  canvas.addEventListener('pointerdown', (e) => {
    ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    if (idArraste === null) {
      idArraste = e.pointerId;
      ultimoX = e.clientX;
      ultimoY = e.clientY;
      andouX = andouY = 0;
    }
    if (ponteiros.size === 2) distPinca = distanciaPonteiros();
    // ATIVIDADE: o toque começa um traço na areia / no papel
    if (atividade && atividade.fase === 'ativa' && e.pointerId === idArraste) {
      const px = pixelNaSuperficie(e);
      if (px) {
        pintando = true;
        atividade.sup.motor.comecar(px.x, px.y);
        atividade.sup.textura.needsUpdate = true;
      }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = ponteiros.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;

    if (pintando && e.pointerId === idArraste) {
      // os eventos "coalescidos" trazem TODOS os pontos que o dedo/mouse
      // passou desde o último quadro (o navegador junta vários num só) —
      // mais pontos = traço mais fiel e fluido
      const eventos = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of eventos.length ? eventos : [e]) {
        const px = pixelNaSuperficie(ev);
        if (px) atividade.sup.motor.mover(px.x, px.y);
      }
      atividade.sup.textura.needsUpdate = true;
      return;
    }

    // Dois dedos: em foco, vira ZOOM (pinça). Fora de foco, ignora.
    if (ponteiros.size >= 2) {
      if (focado) {
        const d = distanciaPonteiros();
        if (distPinca > 0 && d > 0) distFoco = trava(distFoco * (distPinca / d), FOCO_MIN, FOCO_MAX);
        distPinca = d;
      }
      return;
    }

    if (e.pointerId !== idArraste) return;
    const dx = e.clientX - ultimoX;
    const dy = e.clientY - ultimoY;
    ultimoX = e.clientX;
    ultimoY = e.clientY;
    andouX += Math.abs(dx);
    andouY += Math.abs(dy);
    if (focado || atividade) return; // em foco/atividade a vista fica travada
    // Arrastar move o ALVO do olhar (a vista persegue com amortecimento).
    yawAlvo -= dx * SENS_OLHAR;
    pitchAlvo = trava(pitchAlvo + dy * SENS_OLHAR, -PITCH_LIMITE, PITCH_LIMITE);
  });

  function terminar(e) {
    if (!ponteiros.has(e.pointerId)) return;
    ponteiros.delete(e.pointerId);
    if (ponteiros.size < 2) distPinca = 0;
    if (e.pointerId !== idArraste) return;
    idArraste = null;

    if (pintando) {
      pintando = false;
      atividade.sup.motor.terminar();
      atividade.sup.textura.needsUpdate = true;
      if (galeria.aoAlterarSuperficie) galeria.aoAlterarSuperficie(atividade.sup.id);
    } else if (andouX + andouY < LIMIAR_ARRASTE && ponteiros.size === 0 && !focado && !atividade) {
      // Foi um TOQUE: o que há sob o dedo decide o que acontece.
      tocar(e);
    }
    // Se ainda há um dedo (fim de pinça), ele reassume o arraste.
    if (ponteiros.size >= 1) {
      const [id, p] = [...ponteiros][0];
      idArraste = id;
      ultimoX = p.x;
      ultimoY = p.y;
      andouX = andouY = 0;
    }
  }
  canvas.addEventListener('pointerup', terminar);
  canvas.addEventListener('pointercancel', terminar);

  // Roda do mouse: zoom enquanto em foco (desktop).
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!focado) return;
      e.preventDefault();
      distFoco = trava(distFoco + e.deltaY * 0.0016 * distFoco, FOCO_MIN, FOCO_MAX);
    },
    { passive: false }
  );

  /** O objeto está visível (ele e todos os pais)? O jardim fica invisível com
   *  a porta fechada — e o raycaster, sozinho, não sabe disso. */
  function visivel(o) {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  /** Sobe a árvore do mesh atingido procurando um "papel" (userData). */
  function marcado(o, chave) {
    for (; o; o = o.parent) if (o.userData && o.userData[chave] !== undefined) return o;
    return null;
  }

  /** Um TOQUE: obra → foco; areia/papel → atividade; shoji → porta; o resto
   *  → caminhar até ali. */
  function tocar(e) {
    raioDaTela(e);
    const hit = raycaster.intersectObjects(galeria.cena.children, true).find((h) => visivel(h.object));
    if (!hit) return;
    const obra = marcado(hit.object, 'obra');
    if (obra) return focar(obra);
    const sup = marcado(hit.object, 'superficie');
    if (sup) return entrarAtividade(galeria.superficies[sup.userData.superficie]);
    if (marcado(hit.object, 'porta')) return galeria.alternarPorta();
    // no computador anda-se com o teclado (WASD); tocar para andar fica só
    // no toque (celular/tablet), onde não há teclado
    if (e.pointerType !== 'mouse') caminharPara(hit);
  }

  // --- TECLADO: WASD / setas -------------------------------------------------
  // W/S anda para frente/trás na direção do olhar (só o yaw: olhar para o chão
  // não faz afundar); A/D anda de lado. Shift anda devagar (para contemplar).
  // A velocidade sobe e desce com amortecimento — começar e parar são macios.
  const teclas = new Set();
  const vel = new THREE.Vector2(); // m/s no plano (x, z)
  const MAPA_TECLAS = {
    KeyW: 'f', ArrowUp: 'f', KeyS: 't', ArrowDown: 't',
    KeyA: 'e', ArrowLeft: 'e', KeyD: 'd', ArrowRight: 'd',
  };
  window.addEventListener('keydown', (e) => {
    if (canvas.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.shiftKey) teclas.add('devagar');
    const k = MAPA_TECLAS[e.code];
    if (!k) return;
    e.preventDefault();
    teclas.add(k);
    rota = []; // o teclado assume (cancela uma caminhada por toque)
  });
  window.addEventListener('keyup', (e) => {
    if (!e.shiftKey) teclas.delete('devagar');
    const k = MAPA_TECLAS[e.code];
    if (k) teclas.delete(k);
  });
  window.addEventListener('blur', () => teclas.clear());

  /** Leva um passo do teclado para onde dá para estar: paredes da sala, o
   *  shoji (só se passa pelo vão da porta aberta) e os limites do jardim. */
  const RAIO_CORPO = 0.3;
  const MEIO_VAO = LARG_PAINEL - RAIO_CORPO; // a porta aberta tem 2 painéis de vão
  function passoValido(x0, z0, x, z) {
    const dentroAntes = x0 > X_SHOJI;
    const noVao = galeria.portaAberta() && Math.abs(z) < MEIO_VAO;
    if (!noVao) {
      // a parede de shoji: fica-se do lado em que se estava
      if (dentroAntes) x = Math.max(x, X_SHOJI + RAIO_CORPO);
      else x = Math.min(x, X_SHOJI - RAIO_CORPO);
    }
    // atravessando o vão: o batente segura de lado
    if (Math.abs(x - X_SHOJI) < RAIO_CORPO + 0.02) z = trava(z, -MEIO_VAO, MEIO_VAO);
    if (x > X_SHOJI) {
      x = Math.min(x, LARGURA / 2 - MARGEM_PAREDE);
      z = trava(z, -PROFUND / 2 + MARGEM_PAREDE, PROFUND / 2 - MARGEM_PAREDE);
      // os móveis da sala (círculos simples): desliza-se em volta deles
      for (const [ox, oz, r] of OBSTACULOS_SALA) {
        const dx = x - ox;
        const dz = z - oz;
        const d = Math.hypot(dx, dz);
        if (d < r && d > 1e-4) {
          x = ox + (dx / d) * r;
          z = oz + (dz / d) * r;
        }
      }
      return { x, z };
    }
    if (x > X_SHOJI - RAIO_CORPO) return { x, z }; // dentro do vão
    return galeria.jardim.restringir(x, z);
  }

  function andarTeclado(dt) {
    let f = 0;
    let l = 0;
    if (!focado && !atividade) {
      if (teclas.has('f')) f += 1;
      if (teclas.has('t')) f -= 1;
      if (teclas.has('d')) l += 1;
      if (teclas.has('e')) l -= 1;
    }
    const n = Math.hypot(f, l) || 1;
    const v = (teclas.has('devagar') ? VEL_TECLADO * 0.45 : VEL_TECLADO) / n;
    // frente = direção do olhar no chão; direita = perpendicular
    const sx = Math.sin(yaw);
    const cz = -Math.cos(yaw);
    const alvoX = (sx * f - cz * l) * v;
    const alvoZ = (cz * f + sx * l) * v;
    const k = reduzMovimento ? 1 : amort(f || l ? 7 : 9, dt);
    vel.x += (alvoX - vel.x) * k;
    vel.y += (alvoZ - vel.y) * k;
    if (Math.abs(vel.x) + Math.abs(vel.y) < 1e-4) return;
    const p = passoValido(pos.x, pos.z, pos.x + vel.x * dt, pos.z + vel.y * dt);
    pos.x = p.x;
    pos.z = p.z;
  }

  /** Entra em FOCO numa obra: trava de frente para ela e calcula a distância
   *  que a enquadra ocupando ~FOCO_FILL da altura da tela. */
  function focar(grupo) {
    focado = true;
    rota = [];
    focoObra = grupo.userData.obra;
    focoCentro.copy(grupo.userData.centro);
    focoNormal.copy(grupo.userData.normal);
    focoH = (grupo.userData.tamanho && grupo.userData.tamanho.h) || 0.5;
    const fov = (camera.fov * Math.PI) / 180;
    distFoco = trava(focoH / (2 * FOCO_FILL * Math.tan(fov / 2)), FOCO_MIN, FOCO_MAX);
  }

  /** Sai do foco devolvendo o controle de caminhar/olhar de onde a câmera
   *  ficou (sem teleporte): reconstrói yaw/pitch a partir da orientação atual. */
  function sairFoco() {
    if (!focado) return;
    focado = false;
    focoObra = null;
    pos.set(camera.position.x, camera.position.y, camera.position.z);
    rota = [];
    camera.getWorldDirection(dir);
    yaw = yawAlvo = Math.atan2(dir.x, -dir.z);
    pitch = pitchAlvo = trava(Math.asin(trava(dir.y, -1, 1)), -PITCH_LIMITE, PITCH_LIMITE);
  }

  /** Orientação (quaternion) de uma câmera em `olho` olhando para `alvo`. */
  function orientacao(olho, alvo, cima) {
    _m.lookAt(olho, alvo, cima);
    return new THREE.Quaternion().setFromRotationMatrix(_m);
  }

  /** ATIVIDADE: a câmera desce sobre a superfície (vista de cima, o −Z para o
   *  alto da tela) enquadrando-a inteira; o gesto passa a pintar nela. */
  function entrarAtividade(sup) {
    if (!sup) return;
    rota = [];
    const vf = (camera.fov * Math.PI) / 180;
    const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
    const dist =
      Math.max(sup.profundidade / 2 / Math.tan(vf / 2), sup.largura / 2 / Math.tan(hf / 2)) / ATIVIDADE_FILL;
    const olho = sup.centro.clone();
    olho.y += dist;
    atividade = {
      sup,
      fase: 'entrando',
      t: 0,
      de: { p: camera.position.clone(), q: camera.quaternion.clone() },
      para: { p: olho, q: orientacao(olho, sup.centro, new THREE.Vector3(0, 0, -1)) },
      salvo: { p: pos.clone(), yaw, pitch },
    };
  }

  /** Volta de onde se estava em pé (a câmera sobe e se endireita). */
  function sairAtividade() {
    if (!atividade || atividade.fase === 'saindo') return;
    if (pintando) {
      pintando = false;
      atividade.sup.motor.terminar();
    }
    const s = atividade.salvo;
    const olhar = new THREE.Vector3(
      Math.sin(s.yaw) * Math.cos(s.pitch),
      Math.sin(s.pitch),
      -Math.cos(s.yaw) * Math.cos(s.pitch)
    ).add(s.p);
    atividade.fase = 'saindo';
    atividade.t = 0;
    atividade.de = { p: camera.position.clone(), q: camera.quaternion.clone() };
    atividade.para = { p: s.p.clone(), q: orientacao(s.p, olhar, CIMA) };
  }

  /** Leva o destino para onde dá para estar. Com a porta fechada, fica-se do
   *  mesmo lado do shoji em que se está (anda-se até a porta, não através). */
  function restringirDestino(x, z) {
    const dentroAgora = pos.x > X_SHOJI;
    let dentro = x > X_SHOJI;
    if (dentro !== dentroAgora && !galeria.portaAberta()) dentro = dentroAgora;
    if (dentro) {
      return {
        x: trava(x, X_SHOJI + 0.5, LARGURA / 2 - MARGEM_PAREDE),
        z: trava(z, -PROFUND / 2 + MARGEM_PAREDE, PROFUND / 2 - MARGEM_PAREDE),
      };
    }
    return galeria.jardim.restringir(Math.min(x, X_SHOJI - 0.31), z);
  }

  /** Define a rota até o ponto tocado. No chão (tatami, varanda, grama,
   *  ponte) vai-se até o ponto; numa parede/objeto, para-se antes dele. */
  function caminharPara(hit) {
    const p = hit.point;
    let x = p.x;
    let z = p.z;
    if (!marcado(hit.object, 'chao')) {
      const dx = p.x - pos.x;
      const dz = p.z - pos.z;
      const dist = Math.hypot(dx, dz);
      const avanco = Math.max(0, dist - DIST_PARADA);
      x = pos.x + (dist > 0.001 ? (dx / dist) * avanco : 0);
      z = pos.z + (dist > 0.001 ? (dz / dist) * avanco : 0);
    }
    const d = restringirDestino(x, z);
    const destino = new THREE.Vector3(d.x, 0, d.z);
    const dentroAgora = pos.x > X_SHOJI;
    const dentroDepois = destino.x > X_SHOJI;
    rota = [];
    if (dentroAgora !== dentroDepois) {
      // atravessa PELA PORTA: um ponto de cada lado do vão
      const zp = trava((pos.z + destino.z) / 2, -0.85, 0.85);
      const dentroPorta = new THREE.Vector3(X_SHOJI + 0.5, 0, zp);
      const foraPorta = new THREE.Vector3(X_SHOJI - 0.45, 0, zp);
      rota.push(...(dentroAgora ? [dentroPorta, foraPorta] : [foraPorta, dentroPorta]));
    }
    rota.push(destino);
  }

  /** Anda pela rota: velocidade com teto; só o último trecho desacelera. */
  function caminhar(dt) {
    if (reduzMovimento && rota.length) {
      const fim = rota[rota.length - 1];
      pos.x = fim.x;
      pos.z = fim.z;
      rota = [];
    }
    while (rota.length) {
      const alvo = rota[0];
      const dx = alvo.x - pos.x;
      const dz = alvo.z - pos.z;
      const d = Math.hypot(dx, dz);
      const ultimo = rota.length === 1;
      if (d < (ultimo ? 0.005 : 0.06)) {
        if (ultimo) {
          pos.x = alvo.x;
          pos.z = alvo.z;
        }
        rota.shift();
        continue;
      }
      let passo = ultimo ? d * amort(VEL_CAMINHAR, dt) : VEL_PORTA * dt;
      passo = Math.min(passo, VEL_MAX * dt, d);
      pos.x += (dx / d) * passo;
      pos.z += (dz / d) * passo;
      break;
    }
    // os olhos acompanham o chão (degrau da varanda, arco da ponte...)
    const olhoAlvo = alturaChao(pos.x, pos.z) + ALTURA_OLHO;
    pos.y += (olhoAlvo - pos.y) * (reduzMovimento ? 1 : amort(7, dt));
  }

  function atualizar(dt) {
    galeria.animar(dt, reduzMovimento);

    if (atividade) {
      const a = atividade;
      if (a.fase !== 'ativa') {
        a.t = reduzMovimento ? 1 : Math.min(1, a.t + dt / DUR_ATIVIDADE);
        const e = suave3(a.t);
        camera.position.lerpVectors(a.de.p, a.para.p, e);
        camera.quaternion.slerpQuaternions(a.de.q, a.para.q, e);
        if (a.t >= 1) {
          if (a.fase === 'entrando') a.fase = 'ativa';
          else {
            // de volta em pé, exatamente onde se estava
            pos.copy(a.salvo.p);
            yaw = yawAlvo = a.salvo.yaw;
            pitch = pitchAlvo = a.salvo.pitch;
            atividade = null;
          }
        }
      } else {
        camera.position.copy(a.para.p);
        camera.quaternion.copy(a.para.q);
      }
      return;
    }

    if (focado) {
      // Câmera de frente para a obra, à distância do zoom, levemente
      // ABAIXADA (FOCO_BOOM) para a obra subir na tela e sobrar espaço
      // embaixo para o poema. A vista é horizontal e perpendicular ao
      // quadro (sem keystone): olha para o ponto na MESMA altura da câmera.
      const k = reduzMovimento ? 1 : amort(VEL_FOCO, dt);
      _v.copy(focoNormal).multiplyScalar(distFoco).add(focoCentro);
      _v.y -= FOCO_BOOM * distFoco;
      camera.position.lerp(_v, k);
      camera.lookAt(focoCentro.x, camera.position.y, focoCentro.z);
      return;
    }
    // as bordas da tela giram/inclinam o alvo do olhar
    if (borda.x || borda.y) {
      yawAlvo += borda.x * VEL_BORDA_YAW * dt;
      pitchAlvo = trava(pitchAlvo - borda.y * VEL_BORDA_PITCH * dt, -PITCH_LIMITE, PITCH_LIMITE);
    }
    // Olhar: a vista persegue o alvo com amortecimento (buttery, sem trepidar).
    const kOlhar = reduzMovimento ? 1 : amort(VEL_OLHAR, dt);
    yaw += (yawAlvo - yaw) * kOlhar;
    pitch += (pitchAlvo - pitch) * kOlhar;
    andarTeclado(dt);
    caminhar(dt);
    camera.position.copy(pos);
    // Aplica yaw/pitch (sem roll).
    dir.set(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch)
    );
    camera.lookAt(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z);
  }

  return {
    atualizar,
    focoAtual: () => focoObra,
    sairFoco,
    atividadeAtual: () => (atividade ? atividade.sup.id : null),
    sairAtividade,
  };
}
