# TP2 — Rasterizador 2D com Antialiasing — Documento Técnico

**Disciplina:** Computação Gráfica — Bacharelado em Ciência da Computação, PUC Minas
**Trabalho:** TP2 — Rasterizador 2D com Antialiasing
**Integrantes:** Felipe Vilhena Dias e Iago Fereguetti Ribeiro
**Data:** 10/12/2026

---

## 1. Introdução

Rasterizar é converter uma primitiva **contínua** (reta, circunferência, polígono) numa grade **discreta** de pixels. Quando cada pixel é decidido por uma única amostra (aceso ou apagado), surgem os artefatos de **aliasing**: o contorno vira uma "escadinha" (*jaggies*), detalhes menores que um pixel somem ou aparecem de forma intermitente, e padrões repetitivos produzem **moiré**. Em termos de sinais, a imagem tem frequências acima do limite de Nyquist da grade de pixels, e essas frequências "se disfarçam" (*alias*) de frequências baixas.

Este trabalho implementa do zero, sem usar as primitivas do Canvas:

- os algoritmos clássicos de rasterização: **DDA**, **Bresenham**, **Ponto Médio** para circunferências e **Scanline com ET/AET** para polígonos (inclusive côncavos);
- três técnicas de antialiasing: **supersampling (SSAA)** com três padrões de amostras, **amostragem por área** exata e **amostragem por área ponderada** (bônus), além de **Xiaolin Wu** como referência.

A aplicação Web mostra a mesma cena lado a lado com cada técnica, com zoom por vizinho mais próximo, tempos de renderização e benchmark. Um script Node gera todas as imagens deste documento a partir dos **mesmos módulos**.

## 2. Representação geométrica e conversão de coordenadas

**Coordenadas do mundo.** As cenas usam coordenadas normalizadas em [0,1], com origem no canto inferior esquerdo e eixo Y para cima. Assim a mesma cena pode ser renderizada em qualquer resolução.

**Coordenadas de tela.** Origem no canto superior esquerdo e Y para baixo. O pixel *(i, j)* é o quadrado [i, i+1] × [j, j+1] e tem **centro em (i + 0,5; j + 0,5)**. A conversão, com inversão do eixo Y, é:

```
x_tela = x_mundo · L          y_tela = (1 − y_mundo) · A          r_tela = r_mundo · min(L, A)
```

A espessura das primitivas é dada em **pixels** da imagem final (1 px por padrão).

**Formas contínuas.** Cada primitiva vira uma ou mais formas geométricas fechadas, que são o que as técnicas de AA "enxergam":

| Primitiva | Forma contínua |
|---|---|
| Reta de espessura *w* | retângulo de largura *w*, com "ponta quadrada" de *w/2* em cada extremidade |
| Circunferência (contorno) | anel *r − w/2 ≤ d ≤ r + w/2* |
| Circunferência preenchida | disco *d ≤ r* |
| Polígono preenchido | interior pela regra **par-ímpar** |
| Polígono (contorno) | união dos retângulos de cada aresta |

**Framebuffer e composição.** Toda técnica produz, para cada forma, uma **camada de cobertura** *c ∈ [0,1]* restrita à *bounding box* da forma. A camada é composta sobre a imagem com `cor_final = fundo·(1 − c) + cor·c`. Os valores ficam em `Float32Array` e só são convertidos para 8 bits na exibição (`putImageData`) ou na gravação do PNG. A composição é feita no espaço sRGB, sem correção de gama (simplificação comum em trabalhos didáticos).

## 3. Algoritmos de rasterização (modo sem AA)

### 3.1 DDA

Dá `passos = max(|dx|, |dy|)` passos. Em cada um, x e y avançam um incremento real (um deles vale ±1) e são arredondados.

```
para i = 0..passos:  plot(round(x0 + i·dx/passos), round(y0 + i·dy/passos))
```

**Custo:** O(max(|dx|,|dy|)), com aritmética de ponto flutuante e arredondamento a cada pixel. Calculamos `x0 + i·dx/passos` em vez de acumular `x += incX`: o valor é o mesmo, mas não acumula erro de arredondamento (os testes mostraram que a soma acumulada podia errar o pixel final).

### 3.2 Bresenham (inteiro, 8 octantes)

Numa reta "rasa" (|dx| ≥ |dy|), x avança sempre 1 pixel. A variável de decisão *d* indica de que lado do **ponto médio** entre os dois candidatos a reta passa:

```
d = 2|dy| − |dx|
para cada x de x0 até x1:
    plot(x, y)
    se d > 0: y += sy;  d −= 2|dx|
    d += 2|dy|
```

Retas íngremes trocam os papéis de x e y, e os sinais *sx*, *sy* cobrem os 8 octantes. **Custo:** O(max(|dx|,|dy|)), só com somas inteiras. A **espessura** é feita desenhando, em cada passo, um span perpendicular ao eixo principal com comprimento *w / cos θ*.

### 3.3 Circunferência — Ponto Médio com simetria de 8 octantes

Calculamos apenas o arco de (0, r) até x = y. Os outros 7 octantes saem por simetria, (±x, ±y) e (±y, ±x). Com *f(x,y) = x² + y² − r²* avaliada no ponto médio:

```
x = 0; y = r; d = 1 − r
enquanto x ≤ y:
    plotar8(x, y);  x++
    se d < 0:  d += 2x + 1
    senão:     y−−;  d += 2(x − y) + 1
```

**Custo:** O(r), com aproximadamente r/√2 iterações. O **disco** é preenchido com spans horizontais entre os pontos simétricos de cada linha. Para **anéis espessos**, o span vai do círculo interno ao externo, ambos calculados pelo Ponto Médio.

### 3.4 Polígonos — Scanline com ET e AET

1. **ET (Tabela de Arestas):** para cada aresta não horizontal guardamos a 1ª linha cujo centro ela cruza, `⌈y_topo − 0,5⌉`, a linha de término, `⌈y_base − 0,5⌉` (exclusiva), o x nessa 1ª linha e `1/m = dx/dy`. As arestas são agrupadas em baldes por linha inicial.
2. **Varredura**, para cada linha y:
   - as arestas do balde y entram na **AET**;
   - saem as que terminaram;
   - a AET é ordenada por x;
   - preenche-se entre os pares (1ª–2ª, 3ª–4ª…), que é a **regra par-ímpar** e por isso funciona com polígonos **côncavos**;
   - cada x é atualizado com `x += 1/m`.
3. **Amostragem no centro e regra topo-esquerda:** um pixel é aceso se `x_esq ≤ x + 0,5 < x_dir`, e uma aresta vale na linha se `y_topo ≤ y + 0,5 < y_base`. Bordas compartilhadas por dois polígonos acendem cada pixel **uma única vez** (há um teste automático para isso).

**Custo:** O(E log E + área preenchida), onde E é o número de arestas. O contorno do polígono usa Bresenham ou DDA em cada aresta.

## 4. Técnicas de antialiasing

### 4.1 Supersampling (SSAA)

A intensidade do pixel é a **média de N² amostras** (filtro caixa). O fator N vai de 2 a 8. São três padrões:

- **Grade regular N×N.** É implementada literalmente como *renderizar em resolução N× maior e reduzir*. A forma é escalada por N, os **mesmos** algoritmos da seção 3 rodam no buffer grande (amostras 0/1 em `Uint8Array`), e cada bloco N×N vira um pixel pela média. Para limitar a memória (2048 px × 8 = 16384²), o buffer grande é processado em **faixas** de até 2²⁴ amostras.
- **Grade rotacionada (RGSS).** É a grade N×N girada de `atan(1/N)`, com posições `x = (iN + j + 0,5)/N²` e `y = (jN + N−1−i + 0,5)/N²`. Cada amostra tem x e y diferentes das demais (propriedade "N-rooks"), então bordas quase horizontais ou verticais ganham N² níveis de cinza em vez de N.
- **Jittered (estocástico estratificado).** Uma amostra aleatória dentro de cada célula N×N, **diferente em cada pixel**. A semente é fixa (hash de x, y, índice), então o resultado é reproduzível. O aliasing regular (moiré) vira ruído, que o olho tolera melhor.

Nos padrões rotacionado e jittered as amostras não formam uma grade regular, então cada amostra é avaliada por um **teste ponto-dentro-da-forma**. Uma classificação conservadora do pixel (totalmente dentro ou fora) evita testar as N² amostras longe das bordas.

```
para cada pixel (x,y) na bounding box:
    cont = 0
    para cada offset (ox,oy) do padrão:  se dentro(forma, x+ox, y+oy): cont++
    c = cont / N²
```

**Custo:** O(pixels · N²). Dobrar N **quadruplica** o trabalho.

### 4.2 Amostragem por área (não ponderada)

Agora a intensidade é a **fração exata da área do pixel coberta pela forma**, o que equivale ao SSAA com infinitas amostras.

**Polígonos e retas** (a reta vira retângulo) usam **acumulação de área sinalizada por aresta**, a técnica dos rasterizadores de fontes como FreeType e font-rs. Para cada aresta e cada linha de pixels que ela cruza:

```
recorta o trecho da aresta dentro da linha e divide nas fronteiras dos pixels
para cada pedaço com altura sinalizada d na coluna c e posição média f ∈ [0,1]:
    acc[c]   += d · (1 − f)      // parte do pixel c à direita do pedaço
    acc[c+1] += d · f            // os pixels seguintes recebem d inteiro
cobertura(x) = soma prefixada de acc até x   (com sinal = número de voltas)
par-ímpar:   a = |s| mod 2;  c = a ≤ 1 ? a : 2 − a
```

Isso é **exato** para polígonos simples, convexos ou côncavos (os testes conferem que a soma das coberturas é igual à área pelo *shoelace*). **Custo:** O(perímetro + área da bounding box), independente de N.

**Circunferências** são tratadas como anel = disco(r + w/2) − disco(r − w/2). A área do **disco dentro do quadrado do pixel** é calculada **analiticamente, de forma exata**, integrando a altura do disco *h(t) = √(r² − t²)* com a primitiva `½(t·√(r²−t²) + r²·asen(t/r))`. Os pontos de troca de ramo ficam em *t = ±√(r² − y²)*. Pixels totalmente dentro ou fora do anel são classificados antes, sem integrar. (Não usamos subamostragem densa: o resultado é exato.)

Só os pixels da bounding box de cada primitiva são processados.

### 4.3 Área ponderada (bônus)

Na área simples, todo ponto dentro do pixel vale o mesmo e todo ponto fora vale zero (filtro caixa). Na ponderada:

```
c(pixel) = ∬ w(p − centro) · χ_forma(p) dp  /  ∬ w
```

- **Cone** (tenda radial): *w(d) = max(0, 1 − d)*, raio 1 px.
- **Gaussiano**: σ = 0,5 px, truncado em 1,5 px.

O suporte do filtro passa da borda do pixel, então a primitiva **afeta os pixels vizinhos**, e pontos perto do centro pesam mais. A resposta em frequência do filtro caixa é uma *sinc*, com lóbulos laterais altos que deixam passar parte das altas frequências. Cone e gaussiano são passa-baixas melhores: bordas mais suaves e menos cintilação, ao custo de uma imagem um pouco mais "macia".

**Implementação (quadratura):** cada pixel é dividido em 4×4 subcélulas. A área **exata** de cada subcélula vem do algoritmo da seção 4.2, e as subcélulas no suporte do filtro são somadas, multiplicadas pelo peso normalizado. **Custo:** O(pixels · 16 · tamanho do suporte); no cone são 144 subcélulas por pixel.

### 4.4 Xiaolin Wu (referência)

Wu é uma variante de Bresenham que, em cada coluna, divide a intensidade entre os dois pixels vizinhos à reta real: *1 − frac(y)* e *frac(y)*. Custa quase o mesmo que Bresenham, mas só vale para traços finos. Na circunferência usamos a mesma ideia: por colunas nos arcos "rasos" e por linhas nos "íngremes". Em polígonos, o interior vem da scanline e a borda de Wu. Espessuras acima de 1,5 px usam a amostragem por área.

## 5. Metodologia de testes

**Testes automáticos** (`node --test`, 16 testes, todos passando):

- Bresenham e DDA em **todos os octantes** (729 retas cada): extremidades incluídas, nº de pixels igual a max(|dx|,|dy|)+1 e nenhum buraco (pixels 8-conexos);
- Bresenham a no máximo 0,5 px da reta ideal;
- **simetria de 8 octantes** do Ponto Médio para r = 1..40;
- scanline: quadrado alinhado com **16 pixels exatos**, regra topo-esquerda sem pixels duplicados entre triângulos vizinhos e polígono côncavo em "U" com o vão vazio;
- área: quadrado alinhado e deslocado meio pixel (área exata 16; canto 0,25; borda 0,5); **meio-plano na diagonal = 0,5**; estrela côncava igual ao *shoelace*; disco e anel analíticos iguais a πr²;
- **SSAA converge para a área**: o erro médio cai de 2×2 → 4×4 → 8×8 (grade e rotacionada) e fica abaixo de 0,003 no 8×8;
- RGSS com N² coordenadas x e y distintas; modo sem AA só com preto e branco;
- segurança da importação JSON (tipos errados, faixas, cores com injeção, tipo desconhecido, arquivo grande, `__proto__`) e encoder PNG.

**Teste ponta a ponta** no navegador (Edge headless, via DevTools Protocol): renderização inicial, lupa, desenho com mouse, editor, importação válida e maliciosa, exportações, modo comparação com rolagem sincronizada, benchmark e parâmetros de URL. Nenhum erro no console.

**Cenas de teste:**
- *Básica*: reta + circunferência + polígono;
- *Estresse*: leque de 30 retas de 1° a 88°, 12 circunferências concêntricas e estrela côncava preenchida;
- *Detalhes finos*: retas de 0,6 px, círculos de raio ~1–6 px, "agulhas" e faixas com menos de 1 px de largura.

**Benchmark:** tempo médio de 5 execuções, depois de 1 execução de aquecimento (JIT), medido com `performance.now()`, para cada técnica × resolução 128/256/512/1024 × fator SSAA 2/4/8. As medições foram feitas **no Node.js** (script `node scripts/gerar-imagens.mjs`), **não no navegador**, numa máquina com **AMD Ryzen 7 5700X** (8 núcleos / 16 threads), **32 GB de RAM** (31,9 GB utilizáveis), **Windows 11 Pro** (versão 10.0.26300) e **Node.js v24.19.0**, rodando numa única thread. No navegador, o botão "Benchmark" roda o mesmo código; Chrome e Edge usam o mesmo motor V8, mas os tempos podem variar com as outras abas e a carga da página.

## 6. Análise comparativa

Imagens geradas por `node scripts/gerar-imagens.mjs`. Nas comparações, a ordem é sempre **Sem AA | SSAA 4×4 grade | Área | Área ponderada (cone)**. Os recortes foram ampliados 8× por vizinho mais próximo, a partir da renderização em 256×256.

### 6.1 Qualidade visual

**Cena básica em 128×128** (ampliada 3×):

![Básica 128](../output/comparacoes/basica_128.png)

**Escadinha.** Na reta quase horizontal, sem AA aparecem degraus longos de 1 px de altura. Com SSAA, área e ponderada cada degrau vira uma rampa de tons de cinza, e o olho integra isso como uma reta contínua:

![Recorte da reta](../output/comparacoes/basica_reta.png)

![Recorte do círculo](../output/comparacoes/basica_circulo.png)

**Moiré no leque e nas concêntricas.** Perto da origem do leque, as retas ficam mais próximas que o espaçamento entre pixels. Sem AA, o padrão "quebra" em manchas e falsos padrões grosseiros que não existem na cena (moiré). O SSAA 4×4 reduz bastante o efeito, mas ainda mostra estruturas regulares, já que a grade de amostras também é regular. A área e principalmente a ponderada convergem para um cinza médio, que é a resposta correta quando os detalhes ficam abaixo da resolução.

![Leque](../output/comparacoes/estresse_leque.png)

![Concêntricas](../output/comparacoes/estresse_concentricas.png)

**Efeito do fator de SSAA** (Sem AA | 2×2 | 4×4 | 8×8 | Área): o resultado converge visivelmente para a amostragem por área, como confirma o teste automático de convergência.

![Fatores de SSAA](../output/comparacoes/estresse_leque_fatores-ssaa.png)

**Padrões de amostra** (4×4 grade | rotacionada | jittered): a grade rotacionada dá mais níveis de cinza em bordas quase horizontais ou verticais com o mesmo número de amostras. O jittered troca padrões regulares por um ruído fino.

![Padrões de SSAA](../output/comparacoes/estresse_leque_padroes-ssaa.png)

**Linhas finas sumindo.** Sem AA, as "agulhas" e faixas com menos de 1 px de largura se quebram em pedaços ou **somem**: a primitiva só aparece onde ela por acaso cobre o centro de algum pixel. Com AA, elas aparecem inteiras, com intensidade proporcional à área (cinza claro quando são finas). As retas de 0,6 px viram, sem AA, retas pretas de 1 px com degraus; com AA ficam cinza, refletindo a espessura real.

![Detalhes finos 128](../output/comparacoes/detalhes-finos_128.png)

![Agulhas](../output/comparacoes/detalhes-finos_agulhas.png)

**Área × ponderada.** A ponderada dá bordas um pouco mais largas e suaves, porque o filtro "vaza" para os vizinhos. Isso reduz ainda mais o moiré residual, mas deixa a imagem levemente mais borrada.

### 6.2 Custo computacional

Cena *Estresse*, tempo médio em ms (`output/benchmark.csv`):

| Configuração | Amostras/pixel | 128² | 256² | 512² | 1024² |
|---|---:|---:|---:|---:|---:|
| Sem AA | 1 | 0,42 | 0,81 | 2,76 | 11,5 |
| SSAA 2×2 grade | 4 | 1,42 | 3,86 | 14,0 | 60,9 |
| SSAA 4×4 grade | 16 | 2,71 | 8,93 | 30,2 | 117,7 |
| SSAA 8×8 grade | 64 | 8,48 | 29,6 | 102,5 | 395,6 |
| SSAA 4×4 rotacionada | 16 | 8,21 | 20,2 | 59,7 | 207,7 |
| SSAA 4×4 jittered | 16 | 9,15 | 22,4 | 66,4 | 237,4 |
| Área (exata) | analítica | 1,83 | 3,67 | 9,90 | 26,8 |
| Área ponderada (cone) | 144 subcélulas | 18,0 | 59,6 | 234,8 | 830,2 |
| Wu | 1 | 0,39 | 1,28 | 3,66 | 9,40 |

O desvio-padrão de cada medida está em `output/benchmark.csv` (colunas `min_ms`, `max_ms`, `desvio_ms`). Das 36 medidas da tabela, 21 tiveram desvio-padrão abaixo de 10% da média e 34 abaixo de 25%. As exceções foram o sem AA em 512² (34%) e o SSAA 2×2 em 128² (25%), ambas com tempos de poucos milissegundos. Em valores absolutos, as maiores variações foram da área ponderada em 512² (±42 ms) e do SSAA 2×2 em 1024² (±14 ms, mínimo de 44 ms). A causa provável é a coleta de lixo do JavaScript e outras cargas do sistema; por isso, as comparações abaixo usam ordens de grandeza e razões, não diferenças pequenas.

**Por que o SSAA escala com N².** Cada pixel exige N² amostras, e o buffer de alta resolução tem (L·N)×(A·N) posições. O trabalho por amostra (rasterizar no buffer grande e somar no downsample) cresce com N²: de 4×4 para 8×8 são 4× mais amostras. O tempo medido cresce **menos que N²**: em 1024², foi ≈1,9× de 2×2 para 4×4 (61,0 → 117,7 ms; ≈2,5× usando os tempos mínimos) e ≈3,4× de 4×4 para 8×8 (117,7 → 395,6 ms). Isso acontece porque o tempo é da forma *T ≈ a + b·N²*: a parcela *a* não depende de N (percorrer a cena, montar as formas, compor cada camada na resolução final). Com N pequeno essa parcela fixa pesa mais; à medida que N cresce, o termo *b·N²* domina e a razão se aproxima de 4×, como mostra a sequência 1,9× → 3,4×.

**Impacto da resolução no custo.** Dobrar a resolução quadruplica o número de pixels. As técnicas cujo trabalho é por pixel chegam perto disso: o SSAA 4×4 grade cresce 3,3×, 3,4× e 3,9× a cada duplicação (de 128² a 1024²), e a ponderada entre 3,3× e 3,9×. A área cresce menos (2,0× a 2,7×), porque boa parte do trabalho dela é proporcional ao **perímetro** das formas, que só dobra. Em resoluções pequenas, os custos fixos também achatam o crescimento.

Os padrões rotacionado e jittered custam mais que a grade com o mesmo N: ≈3,0× e 3,4× em 128², caindo para ≈1,8× e 2,0× em 1024². Cada amostra exige um teste geométrico, em vez de reaproveitar o "rastreamento" incremental do Bresenham e da scanline. A diferença diminui em alta resolução porque, nela, a maioria dos pixels fica longe das bordas e cai na classificação rápida "totalmente dentro/fora", que dispensa as N² amostras. O jittered ainda paga o cálculo das posições aleatórias em cada pixel.

A **amostragem por área** é **exata** e, a partir de 512², foi a técnica de AA mais rápida: 26,8 ms em 1024², contra 61,0 ms do SSAA mais barato (2×2) e 117,7 ms do 4×4. Em resoluções baixas a vantagem some: em 256² ela praticamente empata com o SSAA 2×2 (3,67 × 3,86 ms), e em 128² o SSAA 2×2 é mais rápido (1,42 × 1,83 ms), porque a área tem um custo fixo maior por primitiva (buffer de acumulação e integração analítica dos círculos). O custo dela não depende de um fator de amostragem, só do perímetro e da área da bounding box. A **ponderada** é a mais cara (830 ms em 1024²), porque cada pixel soma 144 subcélulas, mas é a que tem melhor qualidade de filtragem. **Wu** custa praticamente o mesmo que o modo sem AA (9,4 × 11,5 ms em 1024²; 1,28 × 0,81 ms em 256²).

### 6.3 Impacto da resolução

![Estresse 128](../output/comparacoes/estresse_128.png)

![Estresse 512](../output/comparacoes/estresse_512.png)

Em **alta resolução** (512², 1024²) cada degrau da escadinha fica menor em relação à cena, então o aliasing **diminui, mas não some**: as bordas continuam serrilhadas quando ampliadas, e o moiré do leque e das concêntricas só se desloca para mais perto do centro, onde as linhas continuam mais próximas que um pixel. Em **baixa resolução** (64², 128²) o AA faz muito mais diferença: sem ele, detalhes finos desaparecem e padrões falsos dominam a imagem. Com AA, a forma geral é preservada. Comparando custos: a área em 256² (3,7 ms) custa só um pouco mais que o modo sem AA em 512² (2,8 ms), mas entrega bordas suaves e detalhes finos preservados, enquanto o sem AA em 512² continua serrilhado e ocupa 4× mais pixels. O mesmo vale um degrau acima: a área em 512² (9,9 ms) custa menos que o sem AA em 1024² (11,5 ms). Ou seja, **antialiasing é uma forma mais eficiente de melhorar a qualidade do que só aumentar a resolução**.

## 7. Conclusão

Os três algoritmos clássicos (Bresenham/DDA, Ponto Médio e Scanline ET/AET) produzem imagens corretas, mas binárias e sujeitas a escadinha, desaparecimento de detalhes finos e moiré. O **SSAA** é simples e genérico, porque reaproveita os mesmos rasterizadores, mas o custo cresce com N², e o padrão de amostras importa: o RGSS dá mais níveis de cinza por amostra e o jittered troca padrões regulares por ruído. A **amostragem por área** calcula exatamente o limite para o qual o SSAA converge e, a partir de 512², foi **mais rápida** que qualquer SSAA (em 128² o SSAA 2×2 ainda é um pouco mais barato). A **área ponderada** filtra melhor (menos moiré), com bordas um pouco mais suaves e custo maior. Na prática, a escolha depende da primitiva e do orçamento: área exata para polígonos e fontes, SSAA para cenas genéricas e Wu para traços finos em tempo real.

**Considerações finais.** O trabalho mostrou na prática que antialiasing é, no fundo, um problema de amostragem e filtragem: as técnicas diferem em *onde* amostram (centro, N² pontos, área inteira) e em *como* ponderam (caixa ou cone/gaussiano). As simplificações adotadas ficam como possíveis extensões:
- a composição é feita no espaço sRGB, sem correção de gama;
- Wu trata apenas traços finos;
- a renderização roda na thread principal do navegador, e Web Workers evitariam travar a interface em resoluções altas;
- técnicas usadas em GPUs, como o MSAA, não foram implementadas.

## Referências

- FOLEY, J. D. et al. *Computer Graphics: Principles and Practice*. 2. ed. Addison-Wesley, 1990 (cap. 3 e 14).
- BRESENHAM, J. E. Algorithm for computer control of a digital plotter. *IBM Systems Journal*, 4(1), 1965.
- WU, X. An efficient antialiasing technique. *SIGGRAPH Computer Graphics*, 25(4), 1991.
- AKENINE-MÖLLER, T.; HAINES, E.; HOFFMAN, N. *Real-Time Rendering*. 4. ed. CRC Press, 2018 (seção 5.4, Aliasing and Antialiasing).
- LEVIEN, R. *Inside the fastest font renderer in the world* (font-rs), 2016.
