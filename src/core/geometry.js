/**
 * geometry.js — Representação geométrica das primitivas e conversão mundo → tela.
 *
 * SISTEMA DE COORDENADAS
 *  - Mundo (cena/JSON): coordenadas normalizadas 0..1, origem no canto INFERIOR
 *    esquerdo, eixo Y para CIMA. Assim a cena independe da resolução.
 *  - Tela (pixels): origem no canto SUPERIOR esquerdo, eixo Y para BAIXO.
 *    O pixel (i, j) é o quadrado [i, i+1] × [j, j+1]; seu CENTRO é (i+0.5, j+0.5).
 *
 *    x_tela = x_mundo · L            y_tela = (1 − y_mundo) · A        (Y invertido)
 *    raio_tela = raio_mundo · min(L, A)
 *
 *  - Espessuras são dadas em PIXELS da imagem final (1 px por padrão), para que
 *    uma reta "fina" continue fina em qualquer resolução.
 *
 * FORMAS
 * Cada primitiva é convertida em uma ou mais "formas" contínuas em coordenadas
 * de tela, que é o que os rasterizadores e as técnicas de AA entendem:
 *   segmento  → reta de espessura w (geometricamente, um retângulo)
 *   anel      → circunferência de espessura w (região r−w/2 ≤ d ≤ r+w/2)
 *   disco     → circunferência preenchida
 *   regiao    → interior de polígono (regra par-ímpar)
 *   contorno  → contorno fechado de polígono (união de segmentos)
 */

/** Ponto 2D. */
export class Ponto {
  constructor(x, y) {
    this.x = x;
    this.y = y;
  }
}

/** Converte "#rrggbb" em [r,g,b] no intervalo 0..1. */
export function corHexParaRGB(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Converte um ponto do mundo (0..1, Y para cima) para a tela (pixels, Y para baixo). */
export function mundoParaTela(p, largura, altura) {
  return new Ponto(p.x * largura, (1 - p.y) * altura);
}

/** Converte um ponto da tela (pixels) para o mundo (0..1). Usado pelo desenho com mouse. */
export function telaParaMundo(p, largura, altura) {
  return new Ponto(p.x / largura, 1 - p.y / altura);
}

/** Reta (segmento) entre dois pontos do mundo. */
export class Reta {
  constructor(p1, p2, espessura = 1, cor = '#000000') {
    this.tipo = 'reta';
    this.p1 = p1;
    this.p2 = p2;
    this.espessura = espessura;
    this.cor = cor;
  }

  formas(L, A) {
    const a = mundoParaTela(this.p1, L, A), b = mundoParaTela(this.p2, L, A);
    return [{ forma: 'segmento', ax: a.x, ay: a.y, bx: b.x, by: b.y, espessura: this.espessura, cor: corHexParaRGB(this.cor) }];
  }
}

/** Circunferência (contorno) ou disco (preenchida). */
export class Circunferencia {
  constructor(centro, raio, preenchida = false, espessura = 1, cor = '#000000') {
    this.tipo = 'circunferencia';
    this.centro = centro;
    this.raio = raio;
    this.preenchida = preenchida;
    this.espessura = espessura;
    this.cor = cor;
  }

  formas(L, A) {
    const c = mundoParaTela(this.centro, L, A);
    const r = this.raio * Math.min(L, A);
    const cor = corHexParaRGB(this.cor);
    if (this.preenchida) return [{ forma: 'disco', cx: c.x, cy: c.y, r, cor }];
    return [{ forma: 'anel', cx: c.x, cy: c.y, r, espessura: this.espessura, cor }];
  }
}

/** Polígono (simples ou côncavo) dado por uma lista de vértices; contorno e/ou preenchimento. */
export class Poligono {
  constructor(vertices, preenchido = true, contorno = false, espessura = 1, cor = '#000000', corPreenchimento = '#000000') {
    this.tipo = 'poligono';
    this.vertices = vertices;
    this.preenchido = preenchido;
    this.contorno = contorno;
    this.espessura = espessura;
    this.cor = cor;
    this.corPreenchimento = corPreenchimento;
  }

  formas(L, A) {
    const pontos = this.vertices.map((v) => mundoParaTela(v, L, A));
    const lista = [];
    if (this.preenchido) lista.push({ forma: 'regiao', pontos, cor: corHexParaRGB(this.corPreenchimento) });
    if (this.contorno) lista.push({ forma: 'contorno', pontos, espessura: this.espessura, cor: corHexParaRGB(this.cor) });
    return lista;
  }
}

/** Multiplica todas as coordenadas (e espessuras/raios) de uma forma por s. Usado pelo SSAA (resolução N×). */
export function escalarForma(f, s) {
  const g = { ...f };
  if ('ax' in f) { g.ax = f.ax * s; g.ay = f.ay * s; g.bx = f.bx * s; g.by = f.by * s; }
  if ('cx' in f) { g.cx = f.cx * s; g.cy = f.cy * s; g.r = f.r * s; }
  if (f.pontos) g.pontos = f.pontos.map((p) => new Ponto(p.x * s, p.y * s));
  if ('espessura' in f) g.espessura = f.espessura * s;
  return g;
}

/**
 * Retângulo (4 vértices) equivalente a um segmento de espessura w, com
 * "ponta quadrada": o retângulo se estende w/2 além de cada extremidade —
 * o mesmo que o Bresenham faz ao incluir os pixels das extremidades.
 */
export function quadDoSegmento(ax, ay, bx, by, w) {
  let dx = bx - ax, dy = by - ay;
  const comp = Math.hypot(dx, dy);
  const h = w / 2;
  if (comp < 1e-12) { dx = 1; dy = 0; } else { dx /= comp; dy /= comp; }
  const nx = -dy * h, ny = dx * h;        // normal com módulo w/2
  const ex = dx * h, ey = dy * h;         // extensão da ponta quadrada
  const a = { x: ax - ex, y: ay - ey }, b = { x: bx + ex, y: by + ey };
  return [
    new Ponto(a.x + nx, a.y + ny),
    new Ponto(b.x + nx, b.y + ny),
    new Ponto(b.x - nx, b.y - ny),
    new Ponto(a.x - nx, a.y - ny),
  ];
}

/** Bounding box contínua {x0,y0,x1,y1} de uma forma, em pixels. */
export function caixaDaForma(f) {
  switch (f.forma) {
    case 'segmento': {
      const h = f.espessura / 2;
      return { x0: Math.min(f.ax, f.bx) - h, y0: Math.min(f.ay, f.by) - h, x1: Math.max(f.ax, f.bx) + h, y1: Math.max(f.ay, f.by) + h };
    }
    case 'anel': {
      const r = f.r + f.espessura / 2;
      return { x0: f.cx - r, y0: f.cy - r, x1: f.cx + r, y1: f.cy + r };
    }
    case 'disco':
      return { x0: f.cx - f.r, y0: f.cy - f.r, x1: f.cx + f.r, y1: f.cy + f.r };
    default: {
      const h = f.forma === 'contorno' ? f.espessura / 2 : 0;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of f.pontos) {
        if (p.x < x0) x0 = p.x;
        if (p.y < y0) y0 = p.y;
        if (p.x > x1) x1 = p.x;
        if (p.y > y1) y1 = p.y;
      }
      return { x0: x0 - h, y0: y0 - h, x1: x1 + h, y1: y1 + h };
    }
  }
}

/**
 * Bounding box INTEIRA (pixels) da forma, com margem `folga`, recortada à imagem L×A.
 * Retorna null se a forma estiver totalmente fora da imagem.
 */
export function caixaEmPixels(f, L, A, folga = 1) {
  const c = caixaDaForma(f);
  const x0 = Math.max(0, Math.floor(c.x0) - folga);
  const y0 = Math.max(0, Math.floor(c.y0) - folga);
  const x1 = Math.min(L, Math.ceil(c.x1) + folga);
  const y1 = Math.min(A, Math.ceil(c.y1) + folga);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x0, y0, x1, y1, largura: x1 - x0, altura: y1 - y0 };
}

/** Teste ponto-no-segmento-espesso (ponto dentro do retângulo com pontas quadradas). */
function dentroDoSegmento(ax, ay, bx, by, w, x, y) {
  const dx = bx - ax, dy = by - ay;
  const comp = Math.hypot(dx, dy);
  const h = w / 2;
  if (comp < 1e-12) return Math.abs(x - ax) <= h && Math.abs(y - ay) <= h;
  const ux = dx / comp, uy = dy / comp;
  const px = x - ax, py = y - ay;
  const t = px * ux + py * uy;          // projeção ao longo da reta
  const s = -px * uy + py * ux;         // distância perpendicular (com sinal)
  return t >= -h && t <= comp + h && Math.abs(s) <= h;
}

/** Distância do ponto (x,y) ao segmento AB (sem espessura). */
export function distanciaPontoSegmento(ax, ay, bx, by, x, y) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

/** Meia diagonal do pixel: nenhum ponto do pixel está a mais que isso do centro. */
const MEIA_DIAGONAL = Math.SQRT1_2 + 1e-9;

/**
 * Classificação rápida e CONSERVADORA do pixel cujo centro é (x, y):
 *   0 → pixel inteiro fora da forma, 1 → inteiro dentro, −1 → borda (precisa amostrar).
 * Serve só para acelerar o SSAA com amostras irregulares; o resultado é idêntico.
 */
export function classificarPixel(f, x, y) {
  const m = MEIA_DIAGONAL;
  switch (f.forma) {
    case 'segmento': {
      // Ponta quadrada → a forma está contida no disco "distância ≤ w/2·√2" do segmento
      const d = distanciaPontoSegmento(f.ax, f.ay, f.bx, f.by, x, y);
      return d > f.espessura * Math.SQRT1_2 + m ? 0 : -1;
    }
    case 'anel': {
      const d = Math.hypot(x - f.cx, y - f.cy);
      const h = f.espessura / 2;
      if (Math.abs(d - f.r) > h + m) return 0;
      if (Math.abs(d - f.r) < h - m) return 1;
      return -1;
    }
    case 'disco': {
      const d = Math.hypot(x - f.cx, y - f.cy);
      if (d > f.r + m) return 0;
      if (d < f.r - m) return 1;
      return -1;
    }
    case 'regiao': {
      const p = f.pontos;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        if (distanciaPontoSegmento(p[j].x, p[j].y, p[i].x, p[i].y, x, y) <= m) return -1;
      }
      return dentroDoPoligonoParImpar(p, x, y) ? 1 : 0;
    }
    case 'contorno': {
      const p = f.pontos, lim = f.espessura * Math.SQRT1_2 + m;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        if (distanciaPontoSegmento(p[j].x, p[j].y, p[i].x, p[i].y, x, y) <= lim) return -1;
      }
      return 0;
    }
    default:
      return -1;
  }
}

/** Teste par-ímpar (crossing number): conta quantas arestas um raio horizontal cruza. */
export function dentroDoPoligonoParImpar(pontos, x, y) {
  let dentro = false;
  for (let i = 0, j = pontos.length - 1; i < pontos.length; j = i++) {
    const a = pontos[i], b = pontos[j];
    if ((a.y > y) !== (b.y > y)) {
      const xCruz = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (x < xCruz) dentro = !dentro;
    }
  }
  return dentro;
}

/**
 * Teste "o ponto (x,y) está dentro da forma?". É a base do SSAA com padrões
 * irregulares (rotacionado e jittered), onde as amostras não caem numa grade.
 */
export function contemPonto(f, x, y) {
  switch (f.forma) {
    case 'segmento':
      return dentroDoSegmento(f.ax, f.ay, f.bx, f.by, f.espessura, x, y);
    case 'anel': {
      const d2 = (x - f.cx) ** 2 + (y - f.cy) ** 2;
      const ri = Math.max(0, f.r - f.espessura / 2), re = f.r + f.espessura / 2;
      return d2 >= ri * ri && d2 <= re * re;
    }
    case 'disco':
      return (x - f.cx) ** 2 + (y - f.cy) ** 2 <= f.r * f.r;
    case 'regiao':
      return dentroDoPoligonoParImpar(f.pontos, x, y);
    case 'contorno': {
      const p = f.pontos;
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        if (dentroDoSegmento(a.x, a.y, b.x, b.y, f.espessura, x, y)) return true;
      }
      return false;
    }
    default:
      return false;
  }
}
