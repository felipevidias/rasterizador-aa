/**
 * wu.js — Algoritmo de Xiaolin Wu (bônus, referência de comparação).
 *
 * Wu desenha retas de 1 px já antialiasadas, como um "Bresenham com
 * intensidades": em cada coluna (reta rasa) a reta real passa entre dois pixels
 * vizinhos; o de cima recebe intensidade 1 − frac(y) e o de baixo frac(y).
 * Custo O(comprimento), quase o mesmo do Bresenham, mas só serve para retas
 * (e curvas) FINAS.
 *
 * Neste projeto:
 *  - retas e circunferências de espessura ≤ 1,5 px → Wu;
 *  - circunferência: mesma ideia, por colunas na parte "rasa" e por linhas na
 *    parte "íngreme" (|x| ≤ r/√2 e |y| ≤ r/√2), com centro e raio reais;
 *  - polígonos preenchidos / discos → interior por amostragem no centro
 *    (scanline) + borda desenhada com Wu (máximo das duas coberturas);
 *  - espessuras maiores (que Wu não trata) usam a amostragem por área.
 *
 * Convenção: Wu clássico usa centros de pixel em coordenadas inteiras, então
 * deslocamos tudo em −0.5 (nosso pixel i tem centro em i + 0.5).
 */
import { CamadaCobertura } from '../core/framebuffer.js';
import { caixaEmPixels, contemPonto } from '../core/geometry.js';
import { preencherPoligonoScanline } from '../raster/polygon.js';
import { coberturaAreaNaCamada } from './areaSampling.js';

const frac = (v) => v - Math.floor(v);
const rfrac = (v) => 1 - frac(v);

/** Reta de Wu entre (x0,y0) e (x1,y1) — coordenadas com centro de pixel em inteiros. */
export function wuReta(x0, y0, x1, y1, plot) {
  const ingreme = Math.abs(y1 - y0) > Math.abs(x1 - x0);
  if (ingreme) { [x0, y0] = [y0, x0]; [x1, y1] = [y1, x1]; }
  if (x0 > x1) { [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0]; }
  const p = ingreme ? (x, y, c) => plot(y, x, c) : plot;
  const dx = x1 - x0, dy = y1 - y0;
  const grad = dx === 0 ? 1 : dy / dx;

  // 1ª extremidade
  let xFim = Math.round(x0);
  let yFim = y0 + grad * (xFim - x0);
  let xGap = rfrac(x0 + 0.5);
  const xp1 = xFim, yp1 = Math.floor(yFim);
  p(xp1, yp1, rfrac(yFim) * xGap);
  p(xp1, yp1 + 1, frac(yFim) * xGap);
  let interY = yFim + grad;

  // 2ª extremidade
  xFim = Math.round(x1);
  yFim = y1 + grad * (xFim - x1);
  xGap = frac(x1 + 0.5);
  const xp2 = xFim, yp2 = Math.floor(yFim);
  p(xp2, yp2, rfrac(yFim) * xGap);
  p(xp2, yp2 + 1, frac(yFim) * xGap);

  // Laço principal: dois pixels por coluna, intensidades complementares
  for (let x = xp1 + 1; x < xp2; x++) {
    const yi = Math.floor(interY);
    p(x, yi, rfrac(interY));
    p(x, yi + 1, frac(interY));
    interY += grad;
  }
}

/** Circunferência de Wu com centro (cx, cy) e raio r reais (centro de pixel em inteiros). */
export function wuCircunferencia(cx, cy, r, plot) {
  const lim = r / Math.SQRT2;
  // Parte "rasa" (topo e base): uma coluna por vez
  for (let x = Math.ceil(cx - lim); x <= Math.floor(cx + lim); x++) {
    const h = Math.sqrt(Math.max(0, r * r - (x - cx) ** 2));
    for (const y of [cy + h, cy - h]) {
      const yi = Math.floor(y), f = y - yi;
      plot(x, yi, 1 - f);
      plot(x, yi + 1, f);
    }
  }
  // Parte "íngreme" (laterais): uma linha por vez
  for (let y = Math.ceil(cy - lim); y <= Math.floor(cy + lim); y++) {
    const h = Math.sqrt(Math.max(0, r * r - (y - cy) ** 2));
    for (const x of [cx + h, cx - h]) {
      const xi = Math.floor(x), f = x - xi;
      plot(xi, y, 1 - f);
      plot(xi + 1, y, f);
    }
  }
}

export const wu = {
  id: 'wu',
  nome: 'Wu',
  amostrasPorPixel: () => 1,
  descricaoAmostras: () => 'Wu (intensidade analítica 1D)',

  cobertura(f, ctx) {
    const caixa = caixaEmPixels(f, ctx.largura, ctx.altura, 2);
    if (!caixa) return null;
    const camada = new CamadaCobertura(caixa.x0, caixa.y0, caixa.largura, caixa.altura);
    // Retas mais finas que 1 px: a intensidade é escalada pela espessura (conserva a "tinta")
    const escala = Math.min(1, f.espessura ?? 1);
    const plot = (x, y, c) => camada.plot(x, y, c * escala);
    const fino = (f.espessura ?? 1) <= 1.5;

    switch (f.forma) {
      case 'segmento':
        if (fino) wuReta(f.ax - 0.5, f.ay - 0.5, f.bx - 0.5, f.by - 0.5, plot);
        else coberturaAreaNaCamada(f, camada);
        break;
      case 'anel':
        if (fino) wuCircunferencia(f.cx - 0.5, f.cy - 0.5, f.r, plot);
        else coberturaAreaNaCamada(f, camada);
        break;
      case 'contorno':
        if (fino) {
          const p = f.pontos;
          for (let i = 0; i < p.length; i++) {
            const a = p[i], b = p[(i + 1) % p.length];
            wuReta(a.x - 0.5, a.y - 0.5, b.x - 0.5, b.y - 0.5, plot);
          }
        } else coberturaAreaNaCamada(f, camada);
        break;
      case 'disco':
        // Interior amostrado no centro do pixel + borda de Wu
        for (let y = caixa.y0; y < caixa.y1; y++) {
          for (let x = caixa.x0; x < caixa.x1; x++) if (contemPonto(f, x + 0.5, y + 0.5)) camada.plot(x, y, 1);
        }
        wuCircunferencia(f.cx - 0.5, f.cy - 0.5, f.r, plot);
        break;
      case 'regiao': {
        preencherPoligonoScanline(f.pontos, camada);
        const p = f.pontos;
        for (let i = 0; i < p.length; i++) {
          const a = p[i], b = p[(i + 1) % p.length];
          wuReta(a.x - 0.5, a.y - 0.5, b.x - 0.5, b.y - 0.5, plot);
        }
        break;
      }
    }
    return camada;
  },
};
