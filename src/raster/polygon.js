/**
 * polygon.js — Polígonos: contorno (via Bresenham/DDA) e preenchimento por
 * SCANLINE com Tabela de Arestas (ET) e Tabela de Arestas Ativas (AET).
 *
 * Convenções de amostragem (evitam pixels duplicados entre polígonos vizinhos):
 *  - Cada pixel é testado no seu CENTRO (x + 0.5, y + 0.5).
 *  - Regra topo-esquerda: uma aresta "conta" na linha y se
 *        y_topo ≤ y+0.5 < y_base       (inclui o topo, exclui a base)
 *    e um pixel é aceso se  x_esq ≤ x+0.5 < x_dir  (inclui a esquerda, exclui a direita).
 *  - Regra par-ímpar: ordenadas as interseções da linha, preenchemos entre a
 *    1ª e a 2ª, a 3ª e a 4ª, ... — funciona para polígonos CÔNCAVOS e até
 *    auto-intersectantes.
 */
import { retaEspessa } from './line.js';

/**
 * Monta a Tabela de Arestas (ET): para cada aresta não horizontal guardamos
 *   - linhaInicio: 1ª scanline cujo centro está dentro da aresta = ceil(y_topo − 0.5)
 *   - linhaFim:    1ª scanline que JÁ NÃO usa a aresta       = ceil(y_base − 0.5)
 *   - x:           interseção com o centro da linhaInicio
 *   - invM:        dx/dy (quanto x anda por scanline)
 * As arestas ficam agrupadas em "baldes" pela linhaInicio.
 */
export function construirTabelaDeArestas(pontos) {
  const arestas = [];
  for (let i = 0; i < pontos.length; i++) {
    const p = pontos[i], q = pontos[(i + 1) % pontos.length];
    if (p.y === q.y) continue;                     // arestas horizontais não cruzam scanlines
    const [topo, base] = p.y < q.y ? [p, q] : [q, p];
    const linhaInicio = Math.ceil(topo.y - 0.5);
    const linhaFim = Math.ceil(base.y - 0.5);
    if (linhaInicio >= linhaFim) continue;          // aresta não cruza nenhum centro de pixel
    const invM = (base.x - topo.x) / (base.y - topo.y);
    const x = topo.x + (linhaInicio + 0.5 - topo.y) * invM;
    arestas.push({ linhaInicio, linhaFim, x, invM });
  }
  return arestas;
}

/**
 * Preenche o polígono com scanline ET/AET.
 * @param {Array<{x,y}>} pontos vértices em pixels contínuos
 * @param {object} alvo objeto com span(y, xa, xb) e os limites y0/altura (CamadaCobertura)
 */
export function preencherPoligonoScanline(pontos, alvo) {
  const arestas = construirTabelaDeArestas(pontos);
  if (arestas.length === 0) return;

  // Faixa de linhas a processar (recortada ao alvo).
  let yMin = Infinity, yMax = -Infinity;
  for (const a of arestas) {
    if (a.linhaInicio < yMin) yMin = a.linhaInicio;
    if (a.linhaFim > yMax) yMax = a.linhaFim;
  }
  const yIni = Math.max(yMin, alvo.y0);
  const yFim = Math.min(yMax, alvo.y0 + alvo.altura);
  if (yIni >= yFim) return;

  // ET em baldes por linha. Arestas que começam acima do alvo são "avançadas" até yIni.
  const ET = new Array(yFim - yIni);
  for (const a of arestas) {
    if (a.linhaFim <= yIni || a.linhaInicio >= yFim) continue;
    const aresta = { ...a };
    if (aresta.linhaInicio < yIni) {
      aresta.x += (yIni - aresta.linhaInicio) * aresta.invM;
      aresta.linhaInicio = yIni;
    }
    const k = aresta.linhaInicio - yIni;
    (ET[k] ||= []).push(aresta);
  }

  // Varredura com a AET (arestas ativas).
  let AET = [];
  for (let y = yIni; y < yFim; y++) {
    const balde = ET[y - yIni];
    if (balde) AET.push(...balde);                    // 1. entram as arestas que começam aqui
    AET = AET.filter((a) => a.linhaFim > y);          // 2. saem as que terminaram
    AET.sort((a, b) => a.x - b.x);                    // 3. ordena por x
    for (let i = 0; i + 1 < AET.length; i += 2) {     // 4. pares (regra par-ímpar)
      const xa = Math.ceil(AET[i].x - 0.5);           //    1º pixel com centro ≥ x_esq
      const xb = Math.ceil(AET[i + 1].x - 0.5) - 1;   //    último pixel com centro < x_dir
      if (xb >= xa) alvo.span(y, xa, xb);
    }
    for (const a of AET) a.x += a.invM;               // 5. atualiza x para a próxima linha
  }
}

/** Contorno do polígono: cada aresta é uma reta (Bresenham ou DDA) com a espessura pedida. */
export function contornoPoligono(pontos, espessura, alvo, algoritmo = 'bresenham') {
  for (let i = 0; i < pontos.length; i++) {
    const p = pontos[i], q = pontos[(i + 1) % pontos.length];
    retaEspessa(p.x, p.y, q.x, q.y, espessura, alvo, algoritmo);
  }
}
