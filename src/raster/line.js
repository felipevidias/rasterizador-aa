/**
 * line.js — Rasterização de retas: DDA e Bresenham (aritmética inteira).
 *
 * Ambos recebem extremidades em coordenadas INTEIRAS de pixel e chamam
 * plot(x, y) para cada pixel "aceso". A espessura > 1 é obtida desenhando,
 * em cada passo, um pequeno span perpendicular ao eixo principal da reta.
 */

/**
 * DDA (Digital Differential Analyzer).
 * Dá max(|dx|,|dy|) passos; em cada passo soma um incremento em ponto flutuante
 * a x e y e arredonda. Simples, mas usa float e arredondamento a cada pixel.
 * Complexidade: O(max(|dx|,|dy|)).
 */
export function dda(x0, y0, x1, y1, plot) {
  const dx = x1 - x0, dy = y1 - y0;
  const passos = Math.max(Math.abs(dx), Math.abs(dy));
  if (passos === 0) { plot(x0, y0); return; }
  // Incrementos por passo: um deles vale ±1, o outro |inc| ≤ 1.
  // Em vez de somar inc a cada passo (x += incX), calculamos x0 + i·incX:
  // é o mesmo valor, mas sem acumular erro de arredondamento do float
  // (somas repetidas podem errar o pixel final).
  for (let i = 0; i <= passos; i++) {
    const x = x0 + (dx * i) / passos;
    const y = y0 + (dy * i) / passos;
    plot(Math.round(x), Math.round(y));
  }
}

/**
 * Bresenham (ponto médio para retas), somente com inteiros, TODOS os octantes.
 *
 * Ideia: em uma reta "rasa" (|dx| ≥ |dy|) andamos sempre 1 pixel em x; a cada
 * passo decidimos se y também anda, olhando o sinal da variável de decisão d,
 * que mede de que lado do ponto médio entre os dois candidatos a reta passa.
 *   d inicial = 2|dy| − |dx|
 *   se d > 0 → y anda e d −= 2|dx|;   sempre: d += 2|dy|
 * Retas "íngremes" (|dy| > |dx|) trocam os papéis de x e y. Os sinais sx, sy
 * cobrem os 8 octantes. Complexidade: O(max(|dx|,|dy|)), só somas inteiras.
 */
export function bresenham(x0, y0, x1, y1, plot) {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x1 >= x0 ? 1 : -1, sy = y1 >= y0 ? 1 : -1;
  if (dx >= dy) {
    // Octantes rasos: x é o eixo principal
    let d = 2 * dy - dx;
    let y = y0;
    for (let i = 0, x = x0; i <= dx; i++, x += sx) {
      plot(x, y);
      if (d > 0) { y += sy; d -= 2 * dx; }
      d += 2 * dy;
    }
  } else {
    // Octantes íngremes: y é o eixo principal
    let d = 2 * dx - dy;
    let x = x0;
    for (let i = 0, y = y0; i <= dy; i++, y += sy) {
      plot(x, y);
      if (d > 0) { x += sx; d -= 2 * dy; }
      d += 2 * dx;
    }
  }
}

export const ALGORITMOS_RETA = { bresenham, dda };

/**
 * Reta com espessura, em coordenadas de pixel CONTÍNUAS (float).
 *  - As extremidades viram o pixel que as contém: floor(x), floor(y).
 *  - Espessura T ≤ 1: só o algoritmo base.
 *  - Espessura T > 1: estendemos as pontas (T−1)/2 ("ponta quadrada") e, para
 *    cada pixel do algoritmo base, desenhamos um span perpendicular ao eixo
 *    principal com comprimento T/cos(θ) = T·comprimento/|dx| (reta rasa).
 *
 * @param {object} alvo objeto com plot(x,y) e span(y,xa,xb) (CamadaCobertura)
 */
export function retaEspessa(ax, ay, bx, by, espessura, alvo, algoritmo = 'bresenham') {
  const base = ALGORITMOS_RETA[algoritmo] || bresenham;
  const T = espessura;
  if (T <= 1) {
    base(Math.floor(ax), Math.floor(ay), Math.floor(bx), Math.floor(by), (x, y) => alvo.plot(x, y));
    return;
  }
  const dx = bx - ax, dy = by - ay;
  const comp = Math.hypot(dx, dy) || 1;
  const ext = (T - 1) / 2;                 // ponta quadrada
  const ux = dx / comp, uy = dy / comp;
  const x0 = Math.floor(ax - ux * ext), y0 = Math.floor(ay - uy * ext);
  const x1 = Math.floor(bx + ux * ext), y1 = Math.floor(by + uy * ext);
  const rasa = Math.abs(dx) >= Math.abs(dy);
  const fator = rasa ? comp / Math.max(Math.abs(dx), 1e-9) : comp / Math.max(Math.abs(dy), 1e-9);
  const n = Math.max(1, Math.round(T * fator));   // comprimento do span (fator ≤ √2)
  const desloc = Math.floor((n - 1) / 2);
  base(x0, y0, x1, y1, (x, y) => {
    if (rasa) {
      for (let k = 0; k < n; k++) alvo.plot(x, y - desloc + k);   // span vertical
    } else {
      alvo.span(y, x - desloc, x - desloc + n - 1);              // span horizontal
    }
  });
}
