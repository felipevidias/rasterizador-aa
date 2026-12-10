# Roteiro da Apresentação (5 minutos) — TP2: Rasterizador 2D com Antialiasing

Computação Gráfica — Bacharelado em Ciência da Computação, PUC Minas · 10/12/2026

**Felipe Vilhena Dias** (problema e demonstração ao vivo) · **Iago Fereguetti Ribeiro** (algoritmos e resultados)

**Preparação (antes de começar):**
- servidor rodando (`python -m http.server 8000`);
- aba 1: `http://localhost:8000/#cena=detalhes-finos&modo=comparacao&res=128&zoom=3`;
- aba 2: `docs/documento-tecnico.md` aberto na seção 6.2 (tabela de benchmark);
- abas com as imagens `output/comparacoes/estresse_leque_fatores-ssaa.png` e `output/comparacoes/estresse_leque.png`;
- navegador em tela cheia e zoom da página em 100%.

---

## 0:00 – 1:00 · O problema: aliasing — **Felipe**

**Na tela:** aba 1, só o painel **Sem AA** em destaque (aponte para ele).

**Fala (resumo):**
- "Rasterizar é transformar uma forma contínua numa grade de pixels. Se cada pixel só pode estar aceso ou apagado, aparecem três problemas."
- Aponte a **escadinha** nas retas quase horizontais.
- Aponte as **agulhas finas** quebradas ou sumindo: "elas só aparecem onde por acaso cobrem o centro de um pixel".
- Troque para a cena **Estresse** e aponte o **moiré** no leque e nas concêntricas: "padrões que não existem na cena".
- "Em termos de sinais: a cena tem frequências acima do que a grade consegue representar (Nyquist), e elas se disfarçam de padrões falsos."
- "Fizemos tudo pixel a pixel, num framebuffer próprio, sem nenhuma função de desenho do Canvas."

## 1:00 – 2:30 · Algoritmos de rasterização — **Iago**

**Na tela:** vista **Imagem única**, técnica **Sem AA**, zoom 8×, cena **Básica**. Use a lupa sobre a reta e o círculo.

**Fala (resumo):**
- **Bresenham** (~25 s): "Na reta rasa, x anda 1 pixel por passo; uma variável de decisão inteira diz se y também anda, olhando de que lado do ponto médio a reta passa. Só somas inteiras, 8 octantes por simetria de sinais. O DDA faz o mesmo com float e arredondamento." (Troque Bresenham ↔ DDA no seletor.)
- **Ponto Médio** (~20 s): "Calculamos só 1/8 da circunferência; os outros 7 octantes saem por simetria (±x, ±y), (±y, ±x)."
- **Scanline ET/AET** (~35 s): "A ET guarda as arestas por linha inicial; a cada linha, a AET recebe as novas arestas, remove as que terminaram, ordena por x e preenche entre pares: regra par-ímpar, que funciona em polígonos côncavos como a estrela. Testamos no centro do pixel, com regra topo-esquerda para não pintar o mesmo pixel duas vezes."
- **Transição** (~10 s): "Com AA, em vez de 0 ou 1, cada pixel recebe uma cobertura c entre 0 e 1, e a cor final é fundo·(1−c) + cor·c."

## 2:30 – 4:00 · Demonstração ao vivo: comparação e zoom — **Felipe**

**Na tela:** aba 1, modo **Comparação**, cena **Estresse**, resolução 128.

**Roteiro de cliques:**
1. (~20 s) Mostre os quatro painéis lado a lado e leia os tempos e amostras/pixel embaixo de cada um.
2. (~25 s) Zoom para **6×** e role até o leque: "as quatro imagens rolam juntas". Passe o mouse numa borda e mostre as **quatro lupas** no mesmo pixel: Sem AA 0 ou 1, as outras com tons intermediários.
3. (~25 s) **SSAA:** "renderizamos N vezes maior com os mesmos algoritmos e tiramos a média de cada bloco N×N". Troque o fator **2 → 4 → 8** e mostre o painel SSAA se aproximando do painel Área, e o tempo subindo.
4. (~10 s) Troque o padrão para **rotacionada** e depois **jittered**: "a rotacionada dá mais tons em bordas quase horizontais; o jittered troca o padrão regular por ruído".
5. (~10 s) **Área:** "calculamos a fração exata da área do pixel coberta, como num rasterizador de fontes; é o limite do SSAA com infinitas amostras". **Ponderada:** "o filtro cone dá mais peso ao centro e alcança os vizinhos: menos moiré, borda um pouco mais macia".

**Plano B, se o navegador travar:** mostre `output/comparacoes/estresse_leque_fatores-ssaa.png`.

## 4:00 – 5:00 · Resultados e conclusão — **Iago**

**Na tela:** aba 2 (tabela de benchmark) e depois a imagem `estresse_leque_fatores-ssaa.png`.

**Fala (resumo):**
- "SSAA escala com N²: de 4×4 para 8×8 são 4× mais amostras; na nossa máquina, em 1024², o tempo foi de 117,7 ms para 395,6 ms, cerca de 3,4×, porque parte do custo é fixa e não depende de N."
- "A amostragem por área é exata e, em 1024², levou 26,8 ms, contra 61 ms do SSAA 2×2, o mais barato. Só em resolução muito baixa, 128², o SSAA 2×2 fica um pouco mais rápido. A ponderada é a mais cara, 830 ms em 1024², mas filtra melhor."
- "Aumentar a resolução reduz o aliasing, mas não elimina: o moiré só muda de lugar. Em baixa resolução, o AA faz toda a diferença."
- "Conclusão: área exata para polígonos, SSAA como solução genérica, Wu para traços finos baratos. Tudo validado com 16 testes automáticos: Bresenham em todos os octantes, simetria do círculo, área exata do quadrado, meio-plano 0,5 e convergência do SSAA."
- "Obrigado! Perguntas?"

---

### Possíveis perguntas (respostas curtas)
- **Por que não usar `lineTo`/`fill`?** Era requisito: o canvas só exibe o framebuffer com `putImageData`.
- **Por que o SSAA 8×8 não ficou exatamente 4× mais lento que o 4×4?** O custo das retas espessas cresce com comprimento × espessura, e há custos fixos (montagem das camadas, composição). A tendência continua quadrática.
- **Como a área do círculo é exata?** Integramos analiticamente a altura do disco, √(r² − t²), dentro do quadrado do pixel; anel = disco externo − disco interno.
- **Par-ímpar × não-zero?** A scanline usa par-ímpar. Na área, o acumulador dá o número de voltas, e aplicamos par-ímpar com |s| mod 2.
- **Como garantem reprodutibilidade do jittered?** As posições vêm de um hash determinístico de (semente, x, y, índice da amostra).
