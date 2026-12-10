/**
 * areaSampling.js — Amostragem por ÁREA (não ponderada, "filtro caixa" exato).
 *
 * Intensidade do pixel = fração da ÁREA do quadrado do pixel coberta pela forma.
 * Não há amostras: a área é calculada de forma analítica (equivale ao SSAA com
 * infinitas amostras).
 *
 *  POLÍGONOS (e retas/contornos, tratados como retângulos):
 *    "acumulação de área sinalizada por aresta", como nos rasterizadores de fontes
 *    (FreeType, font-rs). Para cada aresta e cada linha de pixels que ela cruza:
 *      - recortamos o trecho da aresta dentro da linha;
 *      - partimos o trecho nas fronteiras verticais dos pixels;
 *      - um pedaço com altura (sinalizada) d, dentro da coluna c, cuja posição
 *        média em x dentro da coluna é f ∈ [0,1], cobre a fração d·(1−f) do pixel c
 *        e "d" inteiro de todos os pixels à direita. Guardamos isso como
 *        diferenças:  acc[c] += d·(1−f),  acc[c+1] += d·f
 *      - no fim, a soma prefixada de acc ao longo da linha dá a área coberta
 *        (com sinal = número de voltas). Para a regra PAR-ÍMPAR usamos
 *        a = |s| mod 2;  cobertura = a ≤ 1 ? a : 2 − a.
 *    É exato para polígonos simples (convexos ou côncavos). Custo:
 *    O(perímetro + área da bounding box).
 *
 *  CIRCUNFERÊNCIAS: anel = disco(r + w/2) − disco(r − w/2). A área de um disco
 *    dentro de um retângulo é calculada ANALITICAMENTE (exata), integrando a
 *    altura do disco h(t) = √(r² − t²) com a primitiva
 *        ∫ √(r² − t²) dt = ½ (t·√(r² − t²) + r²·asen(t/r)).
 *    Pixels totalmente dentro/fora são classificados antes, sem integrar.
 *
 * Só os pixels da bounding box de cada forma são processados.
 */
import { CamadaCobertura } from '../core/framebuffer.js';
import { caixaEmPixels, quadDoSegmento } from '../core/geometry.js';

/* ------------------------------------------------------------------ */
/* Polígonos: acumulação de área sinalizada                             */
/* ------------------------------------------------------------------ */

/**
 * Acumula um trecho de aresta contido em UMA linha de pixels.
 * @param acc    buffer de diferenças (Float64Array), linha começa em `base`
 * @param L      largura útil da linha (colunas 0..L-1); acc tem L+2 posições por linha
 * @param xa,xb  x nas extremidades do trecho (coordenadas locais)
 * @param d      altura sinalizada do trecho (±dy)
 */
function acumularTrechoNaLinha(acc, base, L, xa, xb, d) {
  const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
  if (hi <= 0) { acc[base] += d; return; }           // tudo à esquerda: cobre a linha toda
  if (lo >= L) return;                               // tudo à direita: não afeta pixels visíveis
  const largura = hi - lo;
  if (largura < 1e-12) {                             // trecho vertical
    const c = Math.floor(lo), f = lo - c;
    acc[base + c] += d * (1 - f);
    acc[base + c + 1] += d * f;
    return;
  }
  // Parte à esquerda de x = 0 conta como se estivesse em x = 0
  if (lo < 0) acc[base] += (d * (0 - lo)) / largura;
  // Percorre as colunas que o trecho atravessa, dividindo d proporcionalmente ao comprimento em x
  const inicio = Math.max(lo, 0), fim = Math.min(hi, L);
  for (let c = Math.floor(inicio); c < fim; c++) {
    const u = Math.max(inicio, c), v = Math.min(fim, c + 1);
    if (v <= u) continue;
    const dp = (d * (v - u)) / largura;
    const f = (u + v) / 2 - c;                       // posição média do pedaço dentro do pixel
    acc[base + c] += dp * (1 - f);
    acc[base + c + 1] += dp * f;
  }
}

/** Acumula uma aresta (x0,y0)→(x1,y1), já em coordenadas locais da camada. */
function acumularAresta(acc, L, A, x0, y0, x1, y1) {
  if (y0 === y1) return;
  let dir = 1;
  if (y0 > y1) { [x0, y0, x1, y1] = [x1, y1, x0, y0]; dir = -1; }
  const dxdy = (x1 - x0) / (y1 - y0);
  const linhaIni = Math.max(0, Math.floor(y0)), linhaFim = Math.min(A, Math.ceil(y1));
  for (let linha = linhaIni; linha < linhaFim; linha++) {
    const ya = Math.max(linha, y0), yb = Math.min(linha + 1, y1);
    if (yb <= ya) continue;
    const xa = x0 + (ya - y0) * dxdy, xb = x0 + (yb - y0) * dxdy;
    acumularTrechoNaLinha(acc, linha * (L + 2), L, xa, xb, (yb - ya) * dir);
  }
}

/**
 * Cobertura por área de um polígono (lista de pontos absolutos) dentro da camada.
 * @param {'par-impar'|'nao-zero'} regra
 * @param {boolean} unir se true, une (c = 1−(1−c)(1−v)) com o que já está na camada
 */
export function areaPoligono(pontos, camada, regra = 'par-impar', unir = false) {
  const L = camada.largura, A = camada.altura;
  const acc = new Float64Array((L + 2) * A);
  for (let i = 0; i < pontos.length; i++) {
    const p = pontos[i], q = pontos[(i + 1) % pontos.length];
    acumularAresta(acc, L, A, p.x - camada.x0, p.y - camada.y0, q.x - camada.x0, q.y - camada.y0);
  }
  for (let j = 0; j < A; j++) {
    let s = 0;
    const base = j * (L + 2);
    for (let i = 0; i < L; i++) {
      s += acc[base + i];
      let c;
      if (regra === 'par-impar') {
        const a = Math.abs(s) % 2;
        c = a <= 1 ? a : 2 - a;
      } else {
        c = Math.min(1, Math.abs(s));
      }
      if (c < 1e-9) continue;
      if (c > 1) c = 1;
      const k = j * L + i;
      camada.dados[k] = unir ? 1 - (1 - camada.dados[k]) * (1 - c) : c;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Circunferências: área analítica disco ∩ retângulo                    */
/* ------------------------------------------------------------------ */

/** Primitiva de √(r² − t²), com t limitado a [−r, r]. */
function integralRaiz(t, r) {
  const c = Math.max(-r, Math.min(r, t));
  return 0.5 * (c * Math.sqrt(Math.max(0, r * r - c * c)) + r * r * Math.asin(c / r));
}

/**
 * Área EXATA da interseção do disco de raio r (centrado na origem) com o
 * retângulo [x0,x1] × [y0,y1].
 * Integramos em t ∈ [x0,x1] o comprimento da coluna:
 *   comp(t) = max(0, min(y1, h(t)) − max(y0, −h(t))),  h(t) = √(r² − t²)
 * Os pontos onde min/max trocam de ramo são t = ±√(r² − y0²), ±√(r² − y1²);
 * entre eles o integrando é uma combinação de constantes e h(t), que tem primitiva fechada.
 */
export function areaDiscoRetangulo(r, x0, x1, y0, y1) {
  if (r <= 0) return 0;
  const a = Math.max(x0, -r), b = Math.min(x1, r);
  if (a >= b) return 0;
  const cortes = [a, b];
  for (const y of [y0, y1]) {
    if (Math.abs(y) < r) {
      const t = Math.sqrt(r * r - y * y);
      if (t > a && t < b) cortes.push(t);
      if (-t > a && -t < b) cortes.push(-t);
    }
  }
  cortes.sort((p, q) => p - q);
  let area = 0;
  for (let i = 0; i + 1 < cortes.length; i++) {
    const u = cortes[i], v = cortes[i + 1];
    if (v <= u) continue;
    const m = 0.5 * (u + v), hm = Math.sqrt(Math.max(0, r * r - m * m));
    const topoEhCirculo = hm < y1;    // min(y1, h) = h ?
    const baseEhCirculo = -hm > y0;   // max(y0, −h) = −h ?
    const topo = topoEhCirculo ? hm : y1, baseY = baseEhCirculo ? -hm : y0;
    if (topo <= baseY) continue;      // coluna vazia neste intervalo
    const integralH = integralRaiz(v, r) - integralRaiz(u, r);
    const comp = v - u;
    area += (topoEhCirculo ? integralH : y1 * comp) - (baseEhCirculo ? -integralH : y0 * comp);
  }
  return area;
}

/** Cobertura por área de anel (ri ≤ d ≤ re) ou disco (ri = 0) com centro (cx, cy). */
export function areaAnel(cx, cy, ri, re, camada, unir = false) {
  const ri2 = ri * ri, re2 = re * re;
  for (let j = 0; j < camada.altura; j++) {
    const py0 = camada.y0 + j - cy, py1 = py0 + 1;
    const dyMin = py0 > 0 ? py0 : py1 < 0 ? -py1 : 0;
    const dyMax = Math.max(Math.abs(py0), Math.abs(py1));
    for (let i = 0; i < camada.largura; i++) {
      const px0 = camada.x0 + i - cx, px1 = px0 + 1;
      const dxMin = px0 > 0 ? px0 : px1 < 0 ? -px1 : 0;
      const dxMax = Math.max(Math.abs(px0), Math.abs(px1));
      const dMin2 = dxMin * dxMin + dyMin * dyMin;   // ponto do pixel mais perto do centro
      const dMax2 = dxMax * dxMax + dyMax * dyMax;   // canto mais longe do centro
      let c;
      if (dMin2 >= re2 || dMax2 <= ri2) c = 0;              // totalmente fora
      else if (dMin2 >= ri2 && dMax2 <= re2) c = 1;         // totalmente dentro do anel
      else c = areaDiscoRetangulo(re, px0, px1, py0, py1) - (ri > 0 ? areaDiscoRetangulo(ri, px0, px1, py0, py1) : 0);
      if (c <= 1e-9) continue;
      if (c > 1) c = 1;
      const k = j * camada.largura + i;
      camada.dados[k] = unir ? 1 - (1 - camada.dados[k]) * (1 - c) : c;
    }
  }
}

/** Calcula a cobertura por área de qualquer forma dentro da camada (mesmo sistema de coordenadas). */
export function coberturaAreaNaCamada(f, camada) {
  switch (f.forma) {
    case 'regiao':
      areaPoligono(f.pontos, camada, 'par-impar');
      break;
    case 'segmento':
      areaPoligono(quadDoSegmento(f.ax, f.ay, f.bx, f.by, f.espessura), camada, 'nao-zero');
      break;
    case 'contorno':
      for (let i = 0; i < f.pontos.length; i++) {
        const p = f.pontos[i], q = f.pontos[(i + 1) % f.pontos.length];
        areaPoligono(quadDoSegmento(p.x, p.y, q.x, q.y, f.espessura), camada, 'nao-zero', true);
      }
      break;
    case 'anel':
      areaAnel(f.cx, f.cy, Math.max(0, f.r - f.espessura / 2), f.r + f.espessura / 2, camada);
      break;
    case 'disco':
      areaAnel(f.cx, f.cy, 0, f.r, camada);
      break;
  }
}

export const areaSampling = {
  id: 'area',
  nome: 'Área',
  amostrasPorPixel: () => Infinity,
  descricaoAmostras: () => 'área exata (analítica, ∞ amostras)',

  cobertura(f, ctx) {
    const caixa = caixaEmPixels(f, ctx.largura, ctx.altura, 1);
    if (!caixa) return null;
    const camada = new CamadaCobertura(caixa.x0, caixa.y0, caixa.largura, caixa.altura);
    coberturaAreaNaCamada(f, camada);
    return camada;
  },
};
