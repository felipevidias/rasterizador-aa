/**
 * supersampling.js — SSAA (Supersampling Antialiasing).
 *
 * Ideia: tirar N² amostras por pixel e usar como intensidade a MÉDIA delas
 * (filtro caixa / box filter). Três padrões de amostras:
 *
 *  1. GRADE regular N×N — implementada literalmente como "renderizar numa
 *     resolução N× maior e reduzir": a forma é escalada por N, os MESMOS
 *     algoritmos do modo sem AA (Bresenham/DDA, Ponto Médio, Scanline) são
 *     executados no buffer grande e depois cada bloco N×N vira 1 pixel (média).
 *     Para não estourar a memória, o buffer grande é processado em faixas.
 *
 *  2. GRADE ROTACIONADA (RGSS) — a grade N×N girada de atan(1/N). Assim cada
 *     uma das N² amostras tem um x e um y diferentes (propriedade "N-rooks"),
 *     o que trata muito melhor bordas quase horizontais/verticais.
 *     Posições: x = (i·N + j + 0.5)/N²,  y = (j·N + (N−1−i) + 0.5)/N²
 *
 *  3. JITTERED (estocástico estratificado) — uma amostra aleatória dentro de
 *     cada célula da grade N×N, diferente em cada pixel. Troca o aliasing
 *     (padrões regulares, moiré) por ruído. A semente é fixa → reprodutível.
 *
 * Como as amostras dos padrões 2 e 3 não caem numa grade regular, eles não
 * cabem num "buffer N× maior"; neles cada amostra é avaliada pelo teste
 * geométrico ponto-dentro-da-forma (contemPonto).
 *
 * Custo: O(pixels · N²) — dobrar N quadruplica o trabalho.
 */
import { CamadaCobertura } from '../core/framebuffer.js';
import { caixaEmPixels, contemPonto, escalarForma, classificarPixel } from '../core/geometry.js';
import { rasterizarFormaBinaria } from './none.js';

/** Máximo de amostras no buffer de alta resolução por faixa (≈16 MB em Uint8). */
const ORCAMENTO_AMOSTRAS = 1 << 24;

export const FATORES_SSAA = [2, 3, 4, 8];
export const PADROES_SSAA = ['grade', 'rotacionada', 'jittered'];

/** Offsets (dentro do pixel, 0..1) da grade regular N×N. */
export function offsetsGrade(N) {
  const lista = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) lista.push([(i + 0.5) / N, (j + 0.5) / N]);
  return lista;
}

/** Offsets da grade rotacionada (RGSS generalizada para N² amostras). */
export function offsetsRotacionada(N) {
  const N2 = N * N, lista = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      lista.push([(i * N + j + 0.5) / N2, (j * N + (N - 1 - i) + 0.5) / N2]);
    }
  }
  return lista;
}

/** Hash inteiro → número em [0,1). Determinístico (mesma semente → mesma imagem). */
export function aleatorio(semente, x, y, k) {
  let a = (semente ^ Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(k, 83492791)) | 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Offsets jittered do pixel (x, y): uma amostra aleatória em cada célula N×N. */
export function offsetsJittered(N, x, y, semente = 1234) {
  const lista = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      lista.push([(i + aleatorio(semente, x, y, 2 * k)) / N, (j + aleatorio(semente, x, y, 2 * k + 1)) / N]);
    }
  }
  return lista;
}

/** SSAA em grade: renderiza em N× com os algoritmos clássicos e faz downsample por média. */
function coberturaGrade(f, caixa, N, algoritmoReta) {
  const camada = new CamadaCobertura(caixa.x0, caixa.y0, caixa.largura, caixa.altura);
  const formaAlta = escalarForma(f, N);
  const linhasPorFaixa = Math.max(1, Math.floor(ORCAMENTO_AMOSTRAS / (caixa.largura * N * N)));
  const N2 = N * N;
  for (let by = caixa.y0; by < caixa.y1; by += linhasPorFaixa) {
    const bh = Math.min(linhasPorFaixa, caixa.y1 - by);
    // Buffer de alta resolução (amostras 0/1) para esta faixa
    const alta = new CamadaCobertura(caixa.x0 * N, by * N, caixa.largura * N, bh * N, Uint8Array);
    rasterizarFormaBinaria(formaAlta, alta, algoritmoReta);
    // Downsample: média de cada bloco N×N (filtro caixa)
    const LA = alta.largura, d = alta.dados;
    for (let j = 0; j < bh; j++) {
      for (let i = 0; i < caixa.largura; i++) {
        let soma = 0;
        for (let sj = 0; sj < N; sj++) {
          const base = (j * N + sj) * LA + i * N;
          for (let si = 0; si < N; si++) soma += d[base + si];
        }
        camada.dados[(by - caixa.y0 + j) * caixa.largura + i] = soma / N2;
      }
    }
  }
  return camada;
}

/** SSAA com amostras em posições arbitrárias (rotacionada / jittered): teste ponto-dentro por amostra. */
function coberturaPorAmostras(f, caixa, N, padrao, semente) {
  const camada = new CamadaCobertura(caixa.x0, caixa.y0, caixa.largura, caixa.altura);
  const fixos = padrao === 'rotacionada' ? offsetsRotacionada(N) : null;
  const N2 = N * N;
  for (let y = caixa.y0; y < caixa.y1; y++) {
    for (let x = caixa.x0; x < caixa.x1; x++) {
      // Atalho: pixel inteiro dentro ou fora → todas as amostras dariam o mesmo resultado
      const classe = classificarPixel(f, x + 0.5, y + 0.5);
      if (classe === 0) continue;
      if (classe === 1) { camada.dados[(y - caixa.y0) * caixa.largura + (x - caixa.x0)] = 1; continue; }
      const offs = fixos || offsetsJittered(N, x, y, semente);
      let dentro = 0;
      for (let k = 0; k < N2; k++) {
        if (contemPonto(f, x + offs[k][0], y + offs[k][1])) dentro++;
      }
      if (dentro) camada.dados[(y - caixa.y0) * caixa.largura + (x - caixa.x0)] = dentro / N2;
    }
  }
  return camada;
}

export const ssaa = {
  id: 'ssaa',
  nome: 'SSAA',
  amostrasPorPixel: (ctx) => ctx.fator * ctx.fator,
  descricaoAmostras: (ctx) => `${ctx.fator * ctx.fator} amostras/pixel (${ctx.fator}×${ctx.fator}, ${ctx.padrao})`,

  cobertura(f, ctx) {
    const caixa = caixaEmPixels(f, ctx.largura, ctx.altura, 2);
    if (!caixa) return null;
    const N = ctx.fator;
    if (ctx.padrao === 'grade') return coberturaGrade(f, caixa, N, ctx.algoritmoReta);
    return coberturaPorAmostras(f, caixa, N, ctx.padrao, ctx.semente);
  },
};
