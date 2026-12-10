# Manual de Uso — Rasterizador 2D com Antialiasing

## 1. Abrindo a aplicação

1. Na pasta do projeto, rode `python -m http.server 8000` (ou `npx serve .`).
2. Abra `http://localhost:8000` no navegador (Chrome, Edge ou Firefox atuais).
3. A cena **Básica** aparece renderizada com **SSAA 4×4**.

A tela tem o **painel de controles** à esquerda e a **área de imagem** à direita. A linha de status no topo da área de imagem mostra mensagens e erros.

## 2. Controles do painel

### Cena
- **Cena de exemplo:** *Básica* (reta, circunferência e polígono), *Estresse* (leque de retas, circunferências concêntricas, estrela côncava) e *Detalhes finos* (linhas mais finas que 1 px, círculos pequenos, polígonos estreitos — a melhor para ver aliasing). Trocar de cena substitui a cena atual.
- **Importar JSON:** carrega uma cena salva. O arquivo é validado: se algo estiver errado (campo faltando, número fora da faixa, cor inválida, arquivo maior que 1 MB), a importação é **recusada** e a mensagem diz o motivo.
- **Exportar JSON:** baixa a cena atual (`<nome>.json`).
- **Limpar cena:** remove todas as primitivas.

### Resolução
- **Largura / Altura:** de 64 a 2048 px. Valores fora da faixa são corrigidos automaticamente.
- **Botões 64…1024:** atalhos para imagens quadradas.

### Técnica
- **Antialiasing:** Sem AA, SSAA, Amostragem por área, Área ponderada ou Wu.
- **Parâmetros do SSAA:** *Fator* 2×2, 3×3, 4×4 ou 8×8 (4, 9, 16 ou 64 amostras por pixel) e *Padrão*: grade regular (renderiza N× maior e reduz), grade rotacionada (RGSS) ou jittered (aleatório com semente fixa).
- **Filtro da área ponderada:** cone (raio 1 px) ou gaussiano (σ = 0,5 px).
- **Algoritmo de reta:** Bresenham ou DDA. Vale para o modo Sem AA e para o SSAA em grade.

### Visualização
- **Imagem única / Comparação:** a comparação mostra a **mesma cena e resolução** em quatro painéis (Sem AA, SSAA com o fator e padrão escolhidos, Área, Área ponderada), cada um com tempo de renderização e amostras por pixel.
- **Zoom (1× a 16×):** amplia por vizinho mais próximo, sem suavizar, então cada pixel vira um bloco. No modo comparação, rolar uma imagem **rola as outras junto**.
- **Lupa:** ao passar o mouse sobre a imagem, a lupa mostra 21×21 pixels ampliados 8× (pixel central marcado em vermelho) e a intensidade do pixel. No modo comparação as quatro lupas mostram **o mesmo pixel**.

### Desenhar com o mouse (vista "Imagem única")
1. Escolha a **Ferramenta**:
   - **Reta:** clique no ponto inicial e depois no final.
   - **Circunferência:** clique no centro e depois num ponto da borda (define o raio).
   - **Polígono:** clique em cada vértice e dê **duplo-clique** para fechar (mínimo 3 vértices).
2. Enquanto desenha, a primitiva aparece em pré-visualização seguindo o mouse.
3. **Esc** ou **botão direito** cancelam o desenho em andamento.
4. **Espessura, Cor, Preenchimento, Preenchido e Contorno** definem o estilo da próxima primitiva. *Preenchido* vale para circunferências (vira disco) e polígonos.

### Adicionar por coordenadas
Coordenadas de 0 a 1, com origem no canto **inferior esquerdo** e Y para cima.
- **Reta:** x1, y1, x2, y2.
- **Circunferência:** cx, cy, r (o raio é relativo ao menor lado da imagem).
- **Polígono:** vértices no formato `x,y; x,y; x,y` (ou um por linha).

O estilo vem da seção "Desenhar com o mouse".

### Primitivas
Lista todas as primitivas da cena. O botão **×** remove a primitiva.

## 3. Comparando técnicas (passo a passo)
1. Selecione a cena **Detalhes finos** ou **Estresse**.
2. Escolha uma resolução baixa (**128**) para o efeito ficar evidente.
3. Marque **Comparação**.
4. Aumente o **Zoom** para 4×–8× e role até uma borda: as quatro imagens rolam juntas.
5. Passe o mouse sobre uma borda e compare as intensidades nas lupas.
6. Troque *Fator* e *Padrão* do SSAA e observe o painel SSAA e o tempo dele.

Atalho direto pela URL: `index.html#cena=estresse&modo=comparacao&res=128&zoom=4`

## 4. Exportando imagens
- **Exportar PNG:** na imagem única, baixa a imagem atual como `cena_tecnica_LxA.png` (ex.: `estresse_ssaa-grade-4x_256x256.png`). No modo comparação, exporta os quatro painéis.
- **Exportar todas as comparações:** renderiza e baixa os 4 PNGs da comparação (Sem AA, SSAA, Área, Ponderada) na resolução atual. Se o navegador perguntar, permita **múltiplos downloads**.

Os PNGs têm a resolução real da imagem: o zoom de tela não entra no arquivo.

## 5. Benchmark
1. Carregue a cena que deseja medir.
2. Clique em **Rodar benchmark**. Para cada técnica (Sem AA; SSAA 2×2, 4×4 e 8×8 em grade; SSAA 4×4 rotacionado e jittered; Área; Ponderada; Wu) e cada resolução (128, 256, 512, 1024), a aplicação faz 1 execução de aquecimento e 5 medidas.
3. A barra de progresso e o status mostram o andamento. A interface pode ficar lenta durante a medição. **Cancelar** interrompe e mantém os resultados parciais.
4. A tabela mostra média ± desvio-padrão em ms.
5. **Exportar CSV** baixa os resultados (`benchmark_<cena>.csv`), com média, mínimo, máximo e desvio.

Dica: feche outras abas e não mexa no computador durante a medição.

## 6. Gerando as imagens do relatório (sem navegador)
```bash
node scripts/gerar-imagens.mjs
```
Gera em `output/`:
- cada cena × técnica × 128/256/512;
- recortes ampliados 8× em `output/recortes/`;
- montagens lado a lado em `output/comparacoes/`;
- `output/benchmark.csv`.

## 7. Formato do JSON de cena
```json
{
  "versao": 1,
  "nome": "minha-cena",
  "primitivas": [
    { "tipo": "reta", "x1": 0.1, "y1": 0.1, "x2": 0.9, "y2": 0.4, "espessura": 1, "cor": "#000000" },
    { "tipo": "circunferencia", "cx": 0.5, "cy": 0.6, "r": 0.2, "preenchida": false, "espessura": 1, "cor": "#000000" },
    { "tipo": "poligono", "vertices": [[0.2,0.2],[0.8,0.2],[0.5,0.5],[0.8,0.8],[0.2,0.8]],
      "preenchido": true, "contorno": true, "espessura": 1, "cor": "#000000", "corPreenchimento": "#808080" }
  ]
}
```

Limites:
- coordenadas entre −1 e 2;
- raio até 2;
- espessura de 0,25 a 32 px;
- 3 a 1000 vértices por polígono;
- até 2000 primitivas;
- cores no formato `#rrggbb`.
