/**
 * circle.js — Circunferência pelo algoritmo do Ponto Médio (Midpoint), com
 * simetria de 8 octantes, e variações para disco (preenchido) e anel (espesso).
 *
 * Só calculamos o 2º octante (x de 0 até x = y, partindo de (0, r)); os outros
 * 7 octantes saem por simetria: (±x, ±y) e (±y, ±x).
 *
 * Variável de decisão d = f(ponto médio) com f(x,y) = x² + y² − r²:
 *   d inicial = 1 − r   (versão inteira de 5/4 − r)
 *   d < 0  → ponto médio dentro do círculo → mantém y;  d += 2x + 1   (x já incrementado)
 *   d ≥ 0  → ponto médio fora → y−−;                     d += 2(x − y) + 1
 * Complexidade: O(r) iterações (≈ r/√2), só somas inteiras.
 */

/** Plota os 8 pontos simétricos de (x, y) em torno do centro (xc, yc). */
export function plotarOctantes(xc, yc, x, y, plot) {
  plot(xc + x, yc + y); plot(xc - x, yc + y);
  plot(xc + x, yc - y); plot(xc - x, yc - y);
  plot(xc + y, yc + x); plot(xc - y, yc + x);
  plot(xc + y, yc - x); plot(xc - y, yc - x);
}

/**
 * Ponto Médio "puro": gera os pontos (x, y) do 2º octante (relativos ao centro)
 * e entrega cada um a `visitar(x, y)`.
 */
export function pontoMedioOctante(r, visitar) {
  let x = 0, y = r, d = 1 - r;
  while (x <= y) {
    visitar(x, y);
    x++;
    if (d < 0) {
      d += 2 * x + 1;
    } else {
      y--;
      d += 2 * (x - y) + 1;
    }
  }
}

/** Circunferência de 1 pixel: Ponto Médio + simetria de 8 octantes. */
export function circunferenciaPontoMedio(xc, yc, r, plot) {
  if (r <= 0) { plot(xc, yc); return; }
  pontoMedioOctante(r, (x, y) => plotarOctantes(xc, yc, x, y, plot));
}

/**
 * Para cada linha dy = 0..r, devolve o menor e o maior |x| dos pixels que o
 * Ponto Médio acende naquela linha (usando a simetria y↔x). Isso permite
 * preencher discos e anéis por spans horizontais.
 */
export function extensoesPorLinha(r) {
  const max = new Int32Array(r + 1).fill(-1);
  const min = new Int32Array(r + 1).fill(r + 1);
  const registrar = (linha, x) => {
    if (x > max[linha]) max[linha] = x;
    if (x < min[linha]) min[linha] = x;
  };
  pontoMedioOctante(r, (x, y) => {
    registrar(y, x);  // ponto (x, y)
    registrar(x, y);  // ponto simétrico (y, x)
  });
  return { min, max };
}

/** Disco (circunferência preenchida): spans horizontais entre os pontos simétricos do Ponto Médio. */
export function discoPontoMedio(xc, yc, r, alvo) {
  if (r <= 0) { alvo.plot(xc, yc); return; }
  const { max } = extensoesPorLinha(r);
  for (let dy = 0; dy <= r; dy++) {
    alvo.span(yc + dy, xc - max[dy], xc + max[dy]);
    if (dy > 0) alvo.span(yc - dy, xc - max[dy], xc + max[dy]);
  }
}

/**
 * Anel (circunferência com espessura T > 1): entre a circunferência interna ri
 * e a externa re, ambas pelo Ponto Médio. Em cada linha, o span vai do pixel
 * mais interno do círculo menor até o mais externo do maior (dos dois lados).
 */
export function anelPontoMedio(xc, yc, ri, re, alvo) {
  if (ri <= 0) { discoPontoMedio(xc, yc, re, alvo); return; }
  const ext = extensoesPorLinha(re);
  const int = extensoesPorLinha(ri);
  for (let dy = 0; dy <= re; dy++) {
    const xe = ext.max[dy];
    const xi = dy <= ri ? int.min[dy] : 0;   // acima do círculo interno o span é cheio
    const linhas = dy === 0 ? [yc] : [yc + dy, yc - dy];
    for (const y of linhas) {
      if (xi === 0) {
        alvo.span(y, xc - xe, xc + xe);
      } else {
        alvo.span(y, xc - xe, xc - xi);
        alvo.span(y, xc + xi, xc + xe);
      }
    }
  }
}

/**
 * Rasteriza uma circunferência (forma 'anel' ou 'disco') dada em pixels contínuos.
 * O centro vira o pixel que o contém e o raio é arredondado para inteiro.
 */
export function rasterizarCircunferencia(f, alvo) {
  const xc = Math.floor(f.cx), yc = Math.floor(f.cy);
  if (f.forma === 'disco') {
    discoPontoMedio(xc, yc, Math.round(f.r), alvo);
    return;
  }
  const T = f.espessura;
  if (T <= 1) {
    circunferenciaPontoMedio(xc, yc, Math.round(f.r), (x, y) => alvo.plot(x, y));
    return;
  }
  const re = Math.round(f.r + T / 2 - 0.5);
  const ri = Math.round(f.r - T / 2 + 0.5);
  anelPontoMedio(xc, yc, ri, re, alvo);
}
