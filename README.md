# Rasterizador 2D com Antialiasing

**TP2 — Rasterizador 2D com Antialiasing.** Trabalho de **Computação Gráfica**, Bacharelado em Ciência da Computação, **PUC Minas**. É uma aplicação Web estática (HTML + CSS + JavaScript puro, com ES modules e sem dependências) que rasteriza retas, circunferências e polígonos **pixel a pixel, num framebuffer próprio**, e compara quatro formas de renderizar:

| Técnica | Ideia |
|---|---|
| **Sem AA** | 1 amostra no centro do pixel → pixel 0 ou 1 (Bresenham/DDA, Ponto Médio, Scanline ET/AET) |
| **SSAA** | N² amostras por pixel (2×2, 3×3, 4×4, 8×8) em grade regular, grade rotacionada (RGSS) ou jittered; média das amostras |
| **Amostragem por área** | fração **exata** da área do pixel coberta pela primitiva (analítica) |
| **Área ponderada** (bônus) | área ponderada por filtro cone ou gaussiano, que também alcança os pixels vizinhos |
| **Wu** (bônus) | retas e circunferências de Xiaolin Wu, como referência de comparação |

> As primitivas de desenho do Canvas (`lineTo`, `arc`, `fill`, `stroke`…) **não são usadas**. O canvas só exibe o resultado pronto com `putImageData`.

Autores: **Felipe Vilhena Dias** e **Iago Fereguetti Ribeiro** — 10/12/2026

## Como rodar localmente

ES modules não funcionam abrindo o arquivo direto (`file://`), então é preciso um servidor estático. Use **um** dos comandos abaixo, na pasta do projeto:

```bash
python -m http.server 8000        # depois abra http://localhost:8000
# ou
npx serve .                        # depois abra o endereço que aparecer
```

A interface aceita atalhos pela URL, úteis na apresentação. Exemplo:
`http://localhost:8000/#cena=estresse&modo=comparacao&res=128&zoom=4&fator=8&padrao=rotacionada`

Parâmetros aceitos: `cena` (basica, estresse, detalhes-finos), `modo` (comparacao), `tecnica`, `res`, `zoom`, `fator`, `padrao`, `filtro`, `reta`.

## Testes e geração de imagens (Node ≥ 18, sem dependências)

```bash
node --test                        # testes automáticos (ou: npm test)
node scripts/gerar-imagens.mjs     # gera os PNGs e o CSV de benchmark em /output (~2–3 min)
node scripts/gerar-imagens.mjs --sem-benchmark   # só as imagens
node scripts/gerar-pdf.mjs         # gera docs/*.pdf (capa + imagens) via Edge/Chrome headless
```

O script reaproveita **os mesmos módulos de `/src`** da aplicação e grava PNGs com um encoder mínimo próprio (`scripts/png.mjs`, que usa o `zlib` nativo do Node).

## Publicar no GitHub Pages

1. Crie um repositório no GitHub e envie o conteúdo desta pasta (o `index.html` precisa estar na raiz).
2. No repositório, vá em **Settings → Pages**.
3. Em *Build and deployment*, escolha **Source: Deploy from a branch**, branch `main` e pasta `/ (root)`, e salve.
4. Em 1 ou 2 minutos o site fica disponível em `https://<usuario>.github.io/<repositorio>/`.

O arquivo `.nojekyll` evita que o GitHub Pages processe o site com Jekyll. Todos os caminhos são relativos, então o site funciona dentro de um subdiretório.

## Estrutura do projeto

```
index.html, css/style.css, favicon.svg   interface (uma página)
src/core/framebuffer.js     Framebuffer RGB (Float32) + CamadaCobertura; mistura c → fundo(1−c) + cor·c
src/core/geometry.js        Ponto, Reta, Circunferencia, Poligono; mundo→tela; testes geométricos
src/core/renderer.js        percorre a cena, chama a técnica e compõe as camadas
src/raster/line.js          DDA e Bresenham (inteiro, 8 octantes), espessura
src/raster/circle.js        Ponto Médio com simetria de 8 octantes; disco e anel por spans
src/raster/polygon.js       Scanline com ET/AET, par-ímpar, regra topo-esquerda; contorno
src/aa/none.js              sem AA (1 amostra no centro)
src/aa/supersampling.js     SSAA: grade (render N× + downsample), RGSS, jittered
src/aa/areaSampling.js      área exata: acumulação de área sinalizada + disco analítico
src/aa/weighted.js          área ponderada (cone / gaussiano)
src/aa/wu.js                Xiaolin Wu (retas e circunferências)
src/scene/scene.js          cenas de exemplo, validação/import/export JSON
src/app/ui.js               interface (eventos, lupa, desenho com mouse, exportações)
src/app/benchmark.js        medição de tempo (navegador e Node) + CSV
scripts/gerar-imagens.mjs   gera /output sem navegador
scripts/png.mjs             encoder PNG mínimo
scripts/gerar-pdf.mjs       Markdown → HTML com capa → PDF (navegador headless)
tests/                      testes (node --test)
docs/                       documento técnico, manual de uso, roteiro da apresentação
output/                     imagens geradas e benchmark.csv
```

## Segurança (OWASP)

- O JSON importado é tratado como **não confiável**: há limite de tamanho (1 MB), de primitivas (2000) e de vértices (1000). Só são aceitos números finitos dentro de faixas seguras e cores no formato `#rrggbb`, e cada objeto é reconstruído apenas com os campos conhecidos (nada de `__proto__`).
- A resolução fica limitada a 64–2048 px e o fator de SSAA a {2, 3, 4, 8}. Buffers de alta resolução são processados em **faixas**, com orçamento de memória fixo.
- Não há `eval` nem `innerHTML` com dados do usuário: a interface usa só `createElement`/`textContent`. Os parâmetros da URL passam por lista branca.
- Uma *Content Security Policy* restritiva (`script-src 'self'`, sem scripts inline) é aplicada via `<meta>`.
- O CSV exportado neutraliza fórmulas (proteção contra *CSV injection*).

## Documentação

- [Documento técnico](docs/documento-tecnico.md) — [PDF](docs/documento-tecnico.pdf)
- [Manual de uso](docs/manual-de-uso.md) — [PDF](docs/manual-de-uso.pdf)
- [Roteiro da apresentação](docs/roteiro-apresentacao.md)
