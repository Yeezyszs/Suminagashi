// pergaminho.js — a obra SAI do jogo: compõe a "imagem do pergaminho", um PNG
// alto pronto para postar. É a vitrine do Suminagashi fora dele: cada obra
// compartilhada carrega a marca discreta "pintado no Suminagashi".
//
// Composição (Canvas 2D, fontes do sistema — nada baixado):
//   papel washi → a pintura numa moldura escura entre duas hastes de madeira
//   (o kakemono) → embaixo: nome + data + tradução + autor à esquerda; o haiku
//   em japonês em COLUNAS verticais à direita; o selo hanko (o único vermelho)
//   → a marca no canto.

const LARGURA = 1800; // px do PNG (alto o bastante para tela de celular 3x)
const MARGEM = 130;
const COR_PAPEL = '#efe9dc';
const COR_SUMI = '#1c1c1c';
const COR_SUAVE = '#6b655b';
const COR_SHU = '#b5402e'; // vermelhão — só no hanko
const COR_MOLDURA = '#2b2622';
const COR_HASTE = '#b08d57';
const MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", "Songti SC", Georgia, serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const MARCA = 'pintado no Suminagashi';

function ruido(x, y) {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function papel(ctx, w, h) {
  ctx.fillStyle = COR_PAPEL;
  ctx.fillRect(0, 0, w, h);
  // fibras finas: o washi não é um chapado digital
  for (let i = 0; i < (w * h) / 900; i++) {
    const x = ruido(i, 1) * w;
    const y = ruido(i, 2) * h;
    ctx.strokeStyle = `rgba(140,124,92,${0.03 + 0.05 * ruido(i, 3)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 4 + ruido(i, 4) * 12, y + (ruido(i, 5) - 0.5) * 3);
    ctx.stroke();
  }
}

function carregarImagem(src) {
  return new Promise((ok, erro) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = erro;
    img.src = src;
  });
}

/** Quebra um texto em linhas que cabem em `largura` (para a tradução). */
function quebrar(ctx, texto, largura) {
  const linhas = [];
  for (const bloco of texto) {
    let atual = '';
    for (const palavra of bloco.split(' ')) {
      const tenta = atual ? `${atual} ${palavra}` : palavra;
      if (ctx.measureText(tenta).width > largura && atual) {
        linhas.push(atual);
        atual = palavra;
      } else atual = tenta;
    }
    if (atual) linhas.push(atual);
  }
  return linhas;
}

/** Japonês em colunas verticais, da direita para a esquerda (como o
 *  kakemono): cada verso é uma coluna, cada caractere desce um passo. */
function colunasJa(ctx, linhas, xDireita, yTopo, tam) {
  ctx.font = `${tam}px ${MINCHO}`;
  ctx.fillStyle = COR_SUMI;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const passoY = tam * 1.12;
  const passoX = tam * 1.5;
  linhas.forEach((linha, c) => {
    const x = xDireita - c * passoX - tam / 2;
    [...linha].forEach((ch, i) => ctx.fillText(ch, x, yTopo + i * passoY));
  });
  ctx.textAlign = 'left';
}

function hanko(ctx, x, y, lado) {
  ctx.save();
  ctx.fillStyle = COR_SHU;
  ctx.globalAlpha = 0.92;
  ctx.fillRect(x, y, lado, lado);
  ctx.globalAlpha = 1;
  ctx.fillStyle = COR_PAPEL; // hakubun: o caractere "em branco" no vermelho
  ctx.font = `${Math.round(lado * 0.62)}px ${MINCHO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('印', x + lado / 2, y + lado / 2 + lado * 0.03);
  ctx.restore();
}

/**
 * Compõe o pergaminho de uma obra e devolve um Blob PNG.
 * @param {{ imagem:string, nome:string, data:Date, ja:string[], pt:string[],
 *           autor?:string }} obra - ja: versos em japonês (colunas);
 *           pt: a tradução (um item por verso)
 */
export async function comporPergaminho({ imagem, nome, data, ja, pt, autor }) {
  const img = await carregarImagem(imagem);

  // --- medidas da pintura (o kakemono) ---
  const larguraUtil = LARGURA - MARGEM * 2;
  const maxPintura = { w: larguraUtil - 60, h: 1350 };
  const escala = Math.min(maxPintura.w / img.naturalWidth, maxPintura.h / img.naturalHeight);
  const pw = Math.round(img.naturalWidth * escala);
  const ph = Math.round(img.naturalHeight * escala);
  const borda = 26; // moldura escura em volta da pintura
  const haste = 34; // altura de cada haste de madeira

  // --- medidas do bloco de texto ---
  const tamJa = 66;
  const maxChars = Math.max(1, ...ja.map((l) => [...l].length));
  const alturaJa = ja.length ? maxChars * tamJa * 1.12 : 0;
  const larguraJa = ja.length ? ja.length * tamJa * 1.5 : 0;

  const ladoHanko = 104;
  const medidor = document.createElement('canvas').getContext('2d');
  medidor.font = `38px ${MINCHO}`;
  // o texto não invade a faixa do selo nem as colunas em japonês
  const larguraTexto = larguraUtil - larguraJa - ladoHanko - 110;
  const linhasPt = quebrar(medidor, pt, larguraTexto);
  const alturaTexto = 76 + 18 + 34 + 46 + linhasPt.length * 56 + (autor ? 60 : 0);
  const alturaBloco = Math.max(alturaJa, alturaTexto) + 40;

  const topoPintura = MARGEM + haste;
  const fimPintura = topoPintura + ph + borda * 2;
  const topoBloco = fimPintura + haste + 110;
  const altura = Math.round(topoBloco + alturaBloco + 150);

  const tela = document.createElement('canvas');
  tela.width = LARGURA;
  tela.height = altura;
  const ctx = tela.getContext('2d');
  papel(ctx, LARGURA, altura);

  // --- o kakemono: hastes + moldura + pintura ---
  const xMoldura = (LARGURA - (pw + borda * 2)) / 2;
  ctx.fillStyle = 'rgba(40,30,20,0.18)'; // sombra suave atrás
  ctx.fillRect(xMoldura + 10, topoPintura + 14, pw + borda * 2, ph + borda * 2);
  ctx.fillStyle = COR_MOLDURA;
  ctx.fillRect(xMoldura, topoPintura, pw + borda * 2, ph + borda * 2);
  ctx.drawImage(img, xMoldura + borda, topoPintura + borda, pw, ph);
  ctx.fillStyle = COR_HASTE;
  const larguraHaste = pw + borda * 2 + 70;
  const xHaste = (LARGURA - larguraHaste) / 2;
  for (const y of [topoPintura - haste, fimPintura]) {
    ctx.beginPath();
    ctx.roundRect(xHaste, y, larguraHaste, haste, haste / 2);
    ctx.fill();
  }

  // --- texto à esquerda: nome, data, tradução, autor ---
  let y = topoBloco;
  ctx.textBaseline = 'top';
  ctx.fillStyle = COR_SUMI;
  ctx.font = `70px ${MINCHO}`;
  ctx.fillText(nome, MARGEM, y);
  y += 76 + 18;
  ctx.fillStyle = COR_SUAVE;
  ctx.font = `30px ${SANS}`;
  ctx.fillText(data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }), MARGEM, y);
  y += 34 + 46;
  ctx.fillStyle = '#3d3832';
  ctx.font = `38px ${MINCHO}`;
  for (const l of linhasPt) {
    ctx.fillText(l, MARGEM, y);
    y += 56;
  }
  if (autor) {
    y += 14;
    ctx.fillStyle = COR_SUAVE;
    ctx.font = `30px ${SANS}`;
    ctx.fillText(`— ${autor}`, MARGEM, y);
  }

  // --- o haiku em japonês (colunas à direita) + o selo ---
  if (ja.length) colunasJa(ctx, ja, LARGURA - MARGEM, topoBloco, tamJa);
  const xHanko = LARGURA - MARGEM - Math.max(larguraJa, ladoHanko) - 30 - ladoHanko;
  hanko(ctx, Math.max(MARGEM + 20, xHanko), topoBloco + Math.max(alturaJa, alturaTexto) - ladoHanko, ladoHanko);

  // --- a marca, discreta, no canto ---
  ctx.fillStyle = 'rgba(28,28,28,0.42)';
  ctx.font = `28px ${SANS}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(MARCA, LARGURA - MARGEM, altura - 70);

  return new Promise((ok) => tela.toBlob(ok, 'image/png'));
}
