/**
 * weighted.js — Amostragem por área PONDERADA (bônus).
 *
 * Na amostragem por área simples (filtro CAIXA) cada ponto dentro do quadrado do
 * pixel vale o mesmo e pontos fora valem zero. Na ponderada, cada ponto da forma
 * contribui com um PESO que depende da distância ao centro do pixel:
 *
 *     c(pixel) = ∬ w(x − centro) · χ_forma(x) dx  /  ∬ w
 *
 * Filtros disponíveis:
 *  - cone (tenda radial): w(d) = max(0, 1 − d/R), R = 1 px. O suporte é um disco
 *    de raio 1 px → a forma afeta também os pixels VIZINHOS, e pontos perto do
 *    centro pesam mais que pontos no canto do pixel.
 *  - gaussiano: w(d) = exp(−d² / 2σ²), σ = 0,5 px, truncado em 1,5 px.
 *
 * Diferença em relação ao filtro caixa: o caixa tem resposta em frequência do
 * tipo sinc com lóbulos altos (deixa passar parte das altas frequências → ainda
 * sobra algum aliasing) e trata igual uma borda no canto ou no centro do pixel.
 * Cone/gaussiano são passa-baixas melhores: bordas mais suaves e menos
 * cintilação ao mover a cena, ao custo de uma imagem levemente mais "macia".
 *
 * Implementação (quadratura): dividimos cada pixel em K×K subcélulas (K = 4),
 * calculamos a área EXATA coberta em cada subcélula com o mesmo algoritmo da
 * amostragem por área (numa camada K× maior) e somamos as subcélulas dentro do
 * suporte do filtro multiplicadas pelo peso do filtro no centro de cada uma.
 */
import { CamadaCobertura } from '../core/framebuffer.js';
import { caixaEmPixels, escalarForma } from '../core/geometry.js';
import { coberturaAreaNaCamada } from './areaSampling.js';

export const SUBCELULAS = 4;
const ORCAMENTO_SUBCELULAS = 1 << 22;

export const FILTROS = {
  cone: { nome: 'cone (raio 1 px)', raio: 1.0, peso: (d) => Math.max(0, 1 - d / 1.0) },
  gaussiano: { nome: 'gaussiano (σ = 0,5 px)', raio: 1.5, peso: (d) => (d <= 1.5 ? Math.exp(-(d * d) / (2 * 0.25)) : 0) },
};

/**
 * Pré-calcula o núcleo (kernel) discreto: para cada subcélula ao redor do pixel,
 * o deslocamento (di, dj) em subcélulas e o peso normalizado (soma = 1).
 */
export function construirNucleo(filtro, K = SUBCELULAS) {
  const pad = Math.ceil(filtro.raio);
  const lista = [];
  let soma = 0;
  for (let dj = -pad * K; dj < (pad + 1) * K; dj++) {
    for (let di = -pad * K; di < (pad + 1) * K; di++) {
      const dx = (di + 0.5) / K - 0.5, dy = (dj + 0.5) / K - 0.5;   // centro da subcélula − centro do pixel
      const w = filtro.peso(Math.hypot(dx, dy));
      if (w > 0) { lista.push({ di, dj, w }); soma += w; }
    }
  }
  for (const n of lista) n.w /= soma;
  return { pad, itens: lista };
}

const cacheNucleos = new Map();

export const weighted = {
  id: 'ponderada',
  nome: 'Área ponderada',
  amostrasPorPixel: (ctx) => {
    const f = FILTROS[ctx.filtro] || FILTROS.cone;
    const lado = 2 * Math.ceil(f.raio) + 1;
    return lado * lado * SUBCELULAS * SUBCELULAS;
  },
  descricaoAmostras: (ctx) => {
    const f = FILTROS[ctx.filtro] || FILTROS.cone;
    return `${SUBCELULAS}×${SUBCELULAS} subcélulas exatas/pixel, filtro ${f.nome}`;
  },

  cobertura(f, ctx) {
    const filtro = FILTROS[ctx.filtro] || FILTROS.cone;
    const K = SUBCELULAS;
    const chave = ctx.filtro || 'cone';
    if (!cacheNucleos.has(chave)) cacheNucleos.set(chave, construirNucleo(filtro, K));
    const nucleo = cacheNucleos.get(chave);
    const pad = nucleo.pad;

    const caixa = caixaEmPixels(f, ctx.largura, ctx.altura, 1 + pad);
    if (!caixa) return null;
    const camada = new CamadaCobertura(caixa.x0, caixa.y0, caixa.largura, caixa.altura);
    const formaSub = escalarForma(f, K);
    const larguraSub = (caixa.largura + 2 * pad) * K;
    const linhasPorFaixa = Math.max(1, Math.floor(ORCAMENTO_SUBCELULAS / (larguraSub * K)) - 2 * pad);

    for (let by = caixa.y0; by < caixa.y1; by += linhasPorFaixa) {
      const bh = Math.min(linhasPorFaixa, caixa.y1 - by);
      // Camada de subcélulas (K× maior) cobrindo a faixa + margem do filtro
      const sub = new CamadaCobertura((caixa.x0 - pad) * K, (by - pad) * K, larguraSub, (bh + 2 * pad) * K);
      coberturaAreaNaCamada(formaSub, sub);
      const SL = sub.largura, sd = sub.dados;
      for (let j = 0; j < bh; j++) {
        const sy0 = (j + pad) * K;
        for (let i = 0; i < caixa.largura; i++) {
          const sx0 = (i + pad) * K;
          let c = 0;
          for (const n of nucleo.itens) c += sd[(sy0 + n.dj) * SL + sx0 + n.di] * n.w;
          if (c > 1e-6) camada.dados[(by - caixa.y0 + j) * caixa.largura + i] = Math.min(1, c);
        }
      }
    }
    return camada;
  },
};
