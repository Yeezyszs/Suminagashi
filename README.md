# 墨流し — suminagashi

Site interativo de *suminagashi* (marmorização japonesa: tinta pingada sobre
água, movida com um estilete). Uma simulação de fluido de verdade rodando na
GPU — em HTML, CSS e JavaScript vanilla, **zero dependências, zero build,
zero framework** (os shaders são escritos à mão dentro do projeto).

## Como rodar

Sirva a pasta com qualquer servidor estático e abra no navegador
(requer WebGL2, presente em todo navegador moderno):

```sh
npx serve docs
# ou: python3 -m http.server -d docs
```

> É preciso um servidor (não abrir o arquivo direto) porque o projeto usa
> ES Modules nativos, e navegadores bloqueiam `import` via `file://`.

### Deploy (GitHub Pages)

O site vive na pasta **`docs/`** e não há build, então **os dois modos**
do Pages funcionam:

- **Deploy from a branch** → branch `main`, pasta `/docs` (o
  `docs/.nojekyll` pula o processamento Jekyll); ou
- **GitHub Actions** → o workflow `.github/workflows/pages.yml` publica
  `docs/` a cada push na `main`.

Todos os caminhos são relativos, então funciona em
`usuario.github.io/repositorio/` sem configuração extra.

Funciona com mouse e com toque:

- **toque/clique rápido** — pinga uma gota da cor selecionada, que se
  espalha e empurra a tinta vizinha;
- **arrastar** — estilete: cria correnteza que carrega a tinta, com
  momentum e redemoinhos de verdade;
- **água** (swatch da cor do papel) — gota que só empurra, sem pintar;
  alterne tinta e água no mesmo ponto para os anéis clássicos;
- **lavar** — dissolve a obra com um fade suave.

## A física (stable fluids, na GPU)

A água é simulada pelas equações de **Navier-Stokes** para um fluido
incompressível, pelo método *stable fluids* de Jos Stam (1999). Duas grades
vivem em texturas WebGL — a **velocidade** da correnteza (grade grossa,
ela é suave por natureza) e a **tinta** (grade fina, é onde o olho repara)
— e cada passo da física é um shader que reescreve uma grade inteira, uma
célula por thread da GPU. Por quadro:

1. **Advecção semi-lagrangiana** — em vez de empurrar valores para frente
   (instável), cada célula recua pela correnteza e pergunta "que valor
   estava aqui há um instante?". Nunca explode, só amacia.
2. **Confinamento de vorticidade** — a advecção numérica borra os
   redemoinhos pequenos; este passo os detecta (pelo rotacional) e os
   realimenta. É o que mantém as espirais finas vivas.
3. **Ondulação** — a "respiração" da água: uma aceleração derivada de uma
   função de corrente `ψ(x, y, t)` (incompressível por construção) mantém
   a bacia em movimento perpétuo e sutil, como uma superfície real.
4. **Projeção de pressão** — calcula a divergência da correnteza, resolve
   `∇²p = div` por iterações de Jacobi e subtrai o gradiente: o que sobra
   é incompressível — água que circula sem se acumular nem rarefazer.
5. A correnteza **carrega a tinta** (advecção de novo, agora do corante).

Os gestos viram *splats* gaussianos: a gota deposita pigmento e injeta um
empurrão radial (o anel que abre espaço); o estilete injeta correnteza na
direção do movimento — e a física faz o resto.

## As cores (Beer-Lambert: pigmento de verdade)

A textura de tinta não guarda cor — guarda **densidade óptica**: quanto
pigmento absorvendo luz existe em cada ponto. A cor que você vê é a luz do
papel atravessando esse pigmento:

```
cor = papel · exp(−densidade)
```

É a lei de Beer-Lambert, a física da tinta real (mistura **subtrativa**):
pigmento azul absorve o vermelho da luz, pigmento amarelo absorve o azul —
onde os dois se encontram, sobra o **verde**. Em RGB comum, azul + amarelo
daria um cinza lavado. E como misturar é *somar densidades*, muitas camadas
escurecem naturalmente, como tinta saturando o papel. A "água" subtrai
densidade (dispersante abrindo a tinta) — é ela que desenha os anéis claros
do suminagashi clássico.

Na barra: 10 tintas + água, e **segurar um swatch (~450ms)** abre um seletor
para personalizá-lo (persiste no navegador).

## Os modos de pintura (motores irmãos)

Modos sob a mesma casca (mesma estante, mesmo guardar, mesmo tokonoma, mesmo
batismo). **A alma é a mesma — criar com o gesto —, os materiais são
opostos.** Na **v1** só a água está ativa: ukiyo-e e cosmos estão inteiros no
código, mas no "congelador" (`MODOS_ATIVOS` em `modos.js`) até a v1 provar
demanda — com um modo só, o alternador some da barra.

- **água** — tinta escura que se ESPALHA sobre o claro (subtrativo). É a
  simulação de fluido (Navier-Stokes) descrita acima — soltar o controle.
- **ukiyo-e** — o OPOSTO: **controle**. Um motor de pintura de **linha**
  (Canvas 2D, `ukiyoe.js`), no espírito da xilogravura japonesa. Três pincéis:
  **contorno** (linha de tinta sumi de espessura modulada pela velocidade —
  lento engrossa, rápido afina), **preenchimento** (cor chapada, paleta
  histórica: azul de Prússia, índigo, areia, vermelho-tijolo) e **padrão**
  (carimba motivos — garra de espuma, linhas de chuva). Composto em camadas
  como a estampa real (cor por baixo, contorno por cima), sobre papel washi,
  com **desfazer**. Arte *no estilo*, não cópia de obra.
- **cosmos** (arquivado) — luz clara que se ACUMULA sobre o escuro (aditivo).
  **Não é fluido**: é um motor de *pintura de luz*. Uma tela preta, parada como
  um quadro, onde os pincéis depositam, concentram, espalham e apagam luz.
  Continua no código (`modos.js`), fora do alternador atual.

Os pincéis do cosmos:
- **poeira** (as cores) — arrastar deposita névoa de luz que *acumula em
  camadas*: passar de novo no mesmo lugar clareia, como impasto.
- **estrela** — você **não pinga** uma estrela. Onde a poeira acumula além de
  um limiar, a luz *floresce* numa estrela (núcleo + halo), herdando a cor.
  A estrela é consequência de pintar luz, não um clique.
- **∿ sopro** — esfumaça a luz já pintada na direção do gesto (véus, caudas).
- **○ vazio** — apaga luz, esculpe espaço negativo.

A tela é quieta: sem o usuário, só as estrelas cintilam de leve. De madrugada
o cosmos brilha de verdade; ao meio-dia, fica lavado (segue o ciclo de luz).

> Nota: o BRIEF-v4 dizia "cosmos = o mesmo fluido no espelho". Estava errado e
> rendeu um céu estático e genérico. O v5 corrigiu: cosmos é pintura de luz.

## O batismo (nomes e haiku locais)

Cada obra nasce batizada — sem digitar nada, sem rede, sem IA. O nome (e um
**haiku** opcional) vêm de léxicos em PT-BR por modo, combinados com a hora
e a cor dominante, e **semeados por um hash da própria obra**: a mesma obra
gera sempre o mesmo nome. O haiku é combinatória honesta (versos-molde com
lacunas) — com bons fragmentos, soa bonito e quase nunca repete. Renomeável
na estante. Ex.: "Maré da Meia-Noite" (água), "Constelação da Madrugada"
(cosmos).

## O tokonoma (a sala)

O site não é "um canvas com uma barra de cores" — é um **tokonoma** (床の間),
o nicho de exposição da casa japonesa: madeira, vazio que respira, UMA obra
em foco. A UI quase desaparece e a água é tudo. Três estados:

- **ocioso** — só a água viva respira em tela cheia; um título vertical num
  canto e a "lombada" da estante espiando na margem. Nada mais.
- **pintando** — ao tocar, as ferramentas (gotas-cor + guardar) emergem;
  recuam sozinhas após alguns segundos parados.
- **estante** — puxada pela aba lateral, expõe **uma obra por vez** como um
  pergaminho (kakemono), com navegação horizontal entre as obras guardadas.

**A luz da sala (atmosfera).** Uma camada de luz banha a tela inteira,
combinando duas fontes (ver `luz.js`, funções puras):

1. *o ciclo* — o relógio do dispositivo vira luz contínua, minuto a minuto:
   luar frio de madrugada, meio-dia neutro, tarde dourada.
2. *o tom da fundação* — a **primeira pintura** define a temperatura base da
   sala. O relógio dá o movimento; a fundação dá o tom. Dois usuários às 18h
   veem entardeceres diferentes porque fundaram salas diferentes.

**Guardar** é o único momento "alto" do site (e o único vermelho): a água
assenta, o **selo hanko** (印) carimba a obra, ela se **enrola em pergaminho**
e é recolhida para a estante. Nesse gesto o site também **escolhe um haiku
clássico** que combina com a obra (revelado depois, ao aproximar dela no
templo). Cada obra ganha um nome em PT-BR gerado da hora + temperatura (ex.:
"Maré da Noite", "Âmbar das Três"), renomeável depois. Na estante, **exportar**
baixa a obra em PNG **4K**, pronta para wallpaper.

**A obra sai do jogo.** No foco de uma obra no templo:
- **pergaminho** — um PNG alto pronto para postar: a pintura como kakemono,
  nome, data, o haiku em colunas + tradução + autor, o hanko e a marca
  discreta *"pintado no Suminagashi"* (`pergaminho.js`). No celular, abre a
  folha de compartilhar.
- **semente** — um link que faz a obra **se pintar de novo** em qualquer
  navegador (`semente.js`). Não é um número de PRNG: a obra vem dos gestos,
  então o ateliê grava os gestos (enxutos, quantizados e comprimidos com o
  `deflate` nativo do navegador) e os leva no `#fragmento` da URL — que nem
  chega ao servidor. Uma pintura típica vira poucos centenas de caracteres a
  alguns KB. O fluido refaz o resto: a mesma obra *em espírito*, não pixel a
  pixel. Quem recebe pode pintar por cima — a nova semente carrega as duas mãos.

**Primeira visita:** uma única dica — *"toque a água."* — que some no primeiro
toque. O resto se descobre pintando.

**Demo e métricas:** `metricas.js` conta, sem identificar ninguém, quem guarda
a 1ª e a 2ª obra, quem volta outro dia e quem compartilha. Vem **desligada**
(`ENDPOINT = null` → nada sai do navegador); ligada, o jogador é avisado.

A **resolução é adaptativa**: o detalhe de uma exportação é o detalhe com
que a simulação rodou (ampliar não cria nitidez), então desktops potentes
rodam a grade de tinta bem mais fina (até ~3640px nativos) e celulares
ficam leves. As imagens das obras (1–3MB) ficam no **IndexedDB**; só os
metadados leves no localStorage. A exportação sai na **proporção exata da
sua tela** (preenchendo, com recorte central) — o wallpaper encaixa sem o
sistema operacional ter de esticar ou recortar.

**Ritual de entrada (primeira visita).** A sala nasce neutra e convida:
*"pinte. esta sala vai nascer das suas cores."* Você pinta; após alguns
gestos e ~10s de quietude a água assenta, a sala ganha alma (o tom da
fundação) e a obra vira o primeiro pergaminho da estante. Tudo fica só no
seu navegador (`localStorage`); nada sai dele.

## O Templo (galeria 3D) e o haiku

A aba da estante abre **O Templo**: uma galeria 3D em primeira pessoa (um
cômodo de tatami com shoji, tokonoma e mobília) onde as obras ficam
**penduradas como kakemono**. A luz muda com a **hora real** (luar de
madrugada → âmbar de entardecer). No computador, **W A S D** (ou as setas)
anda e **levar o mouse às bordas da tela** vira o olhar (arrastar também; Shift
anda devagar); no celular, tocar = caminhar e arrastar = olhar;
**clicar numa obra** aproxima até quase tela cheia, com zoom. É a única parte
do projeto que usa uma dependência — **Three.js**, *vendorado* localmente e
carregado só ao abrir o templo (o ateliê segue vanilla, e tudo abre offline).

Ao **aproximar** de uma obra, aparece o **haiku** que o site escolheu para
ela (japonês em 3 colunas + tradução PT + autor). Os haikus são uma coleção
curada de clássicos de domínio público (Bashō, Buson, Issa, Chiyo-ni, Shiki);
o site cruza o "retrato" da obra (cor, energia do gesto, estação) com as
etiquetas de cada poema e escolhe o de melhor clima — determinístico pela obra.

## O Jardim

O **shoji é a porta do jardim**: tocar num painel faz os do meio deslizarem e
abre a passagem para a varanda e, dela, para um jardim japonês — lago com
ponte arqueada, caminho de pedras, bambuzal, lanternas de pedra que acendem à
noite. Cada lugar do jardim é uma **técnica de arte**, com o seu próprio gesto:

- **karesansui** (枯山水, o jardim seco) — tocar no canteiro desce a vista sobre
  ele; arrastar é o rastelo de madeira, que cava sulcos fundos no cascalho
  (o canteiro é um mapa de relevo iluminado pela luz rasante da manhã). O
  padrão inicial é o dos templos: linhas retas no "mar", anéis em volta das
  ilhas de musgo e sulcos que seguem a borda. As **ferramentas**: rastelo,
  rastelo fino, rastelo largo, ponta (um sulco só), alisador e **pedra** —
  toque para pôr uma pedra com sua ilha de musgo (os anéis em volta são
  rastelados na hora), toque nela para tirar.
- **ensō** (円相, o círculo zen) — no pavilhão, um único traço de pincel por
  folha; a tinta acaba no caminho, o fim do círculo se abre em fios e, ao
  soltar, o pincel ainda desliza e a ponta afina.

O rastelo e o pincel são **puxados por um cordão** (lazy brush): só andam
quando o dedo se afasta, sempre na direção dele — o tremor da mão some e as
curvas saem redondas.

O jardim fica **dentro de Tóquio**: o lote é cercado por um muro tradicional
(*tsuiji-bei* — base de pedra, reboco claro e telhadinho de telhas) com um
portão de madeira; lá fora, a viela com as linhas brancas e os postes com a
fiação aérea, as casas vizinhas aparecendo por cima do muro, os prédios de
apartamento mais atrás e as torres da cidade sumindo na névoa. À noite, as
janelas e os postes acendem.

A areia e o papel ficam salvos. As outras plataformas de pedra do jardim são
**vagas** reservadas para as próximas técnicas.

## Estrutura

```
index.html
styles.css
js/
  prng.js      # PRNG seedável (mulberry32) — determinismo desde o dia 1
  fluido.js    # motor: solver de Navier-Stokes em WebGL2 + shaders
  input.js     # pointer events → gestos (tap = gota, drag = estilete)
  modos.js     # os modos (água/cosmos/ukiyo-e): fundo, paleta, pincéis, léxico
  ukiyoe.js    # MOTOR ukiyo-e: pintura de linha em Canvas 2D (oposto do fluido)
  luz.js       # atmosfera 2D: ciclo do relógio + tom da fundação (puro)
  estante.js   # batismo: nome, haiku e poema locais, determinísticos
  haiku.js     # coleção de haikus clássicos (verificada) + seleção da obra
  semente.js   # semente de replay: grava gestos → link que repinta a obra
  pergaminho.js# a imagem do pergaminho para postar (obra + haiku + hanko)
  metricas.js  # contagem anônima da demo (desligada por padrão)
  galeria.js   # O TEMPLO: cena 3D (Three.js vendorado) — luz por hora, foco, porta
  jardim.js    # O JARDIM: lago, ponte, caminho, bambuzal, lanternas, vagas
  karesansui.js# rastelar a areia (o canteiro é um canvas: textura + relevo)
  enso.js      # o círculo de um traço (pincel de cerdas, kasure)
  cidade.js    # o MUNDO EM VOLTA: muro tsuiji-bei, viela, postes, bairro, Tóquio
  arvores.js   # pinheiro niwaki, bordo (momiji) e bambuzal, com vento no shader
  agua.js      # o lago: reflexo planar, ondinhas, Fresnel e brilho do sol
  main.js      # orquestração, estados, guardar, estante, templo, loop
  vendor/three.module.js  # Three.js r160 vendorado (única dep; offline)
```

`fluido.js` conhece WebGL mas não conhece a página: recebe um canvas e
comandos (pingar, mexer, lavar). Toda aleatoriedade passa pelo PRNG
seedável de `prng.js` — um modo futuro vai reproduzir obras inteiras a
partir de um seed compartilhável.
