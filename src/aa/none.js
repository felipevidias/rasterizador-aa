/**
 * none.js — Renderização SEM antialiasing.
 *
 * Cada pixel recebe 1 amostra (no centro) e fica 0 ou 1: ou a primitiva acende o
 * pixel inteiro ou não acende nada. É aqui que aparecem a "escadinha" (jaggies),
 * as linhas finas que somem e o moiré.
 *
 * Os algoritmos clássicos (Bresenham/DDA, Ponto Médio, Scanline ET/AET) são
 * chamados por rasterizarFormaBinaria, que também é reaproveitada pelo SSAA
 * em grade (que roda exatamente estes algoritmos numa resolução N× maior).
 */
import { CamadaCobertura } from '../core/framebuffer.js';
import { caixaEmPixels } from '../core/geometry.js';
import { retaEspessa } from '../raster/line.js';
import { rasterizarCircunferencia } from '../raster/circle.js';
import { preencherPoligonoScanline, contornoPoligono } from '../raster/polygon.js';

/** Chama o algoritmo de rasterização clássico adequado à forma, escrevendo 1 nos pixels acesos do alvo. */
export function rasterizarFormaBinaria(f, alvo, algoritmoReta = 'bresenham') {
  switch (f.forma) {
    case 'segmento':
      retaEspessa(f.ax, f.ay, f.bx, f.by, f.espessura, alvo, algoritmoReta);
      break;
    case 'anel':
    case 'disco':
      rasterizarCircunferencia(f, alvo);
      break;
    case 'regiao':
      preencherPoligonoScanline(f.pontos, alvo);
      break;
    case 'contorno':
      contornoPoligono(f.pontos, f.espessura, alvo, algoritmoReta);
      break;
  }
}

export const semAA = {
  id: 'sem-aa',
  nome: 'Sem AA',
  descricaoAmostras: () => '1 amostra/pixel',
  amostrasPorPixel: () => 1,

  /** Devolve a camada de cobertura binária (0/1) da forma, restrita à sua bounding box. */
  cobertura(f, ctx) {
    const caixa = caixaEmPixels(f, ctx.largura, ctx.altura, 2);
    if (!caixa) return null;
    const camada = new CamadaCobertura(caixa.x0, caixa.y0, caixa.largura, caixa.altura);
    rasterizarFormaBinaria(f, camada, ctx.algoritmoReta);
    return camada;
  },
};
