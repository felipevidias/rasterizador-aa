/**
 * framebuffer.js — Buffers de pixels próprios do rasterizador.
 *
 * Duas estruturas:
 *  - Framebuffer: a imagem final em RGB (Float32, valores 0..1). É aqui que as
 *    primitivas são compostas sobre o fundo branco.
 *  - CamadaCobertura: um "mapa de cobertura" c ∈ [0,1] restrito à bounding box
 *    de UMA primitiva. Todos os algoritmos (com ou sem AA) produzem uma camada
 *    dessas; depois ela é composta no framebuffer com a fórmula
 *        cor_final = fundo * (1 − c) + cor_primitiva * c
 *
 * Nenhuma função de desenho do Canvas é usada: o canvas só recebe o resultado
 * pronto via putImageData (ver toImageData).
 */

/** Framebuffer RGB em ponto flutuante. */
export class Framebuffer {
  /**
   * @param {number} largura  largura em pixels
   * @param {number} altura   altura em pixels
   * @param {number[]} fundo  cor de fundo [r,g,b] em 0..1 (padrão: branco)
   */
  constructor(largura, altura, fundo = [1, 1, 1]) {
    this.largura = largura;
    this.altura = altura;
    this.dados = new Float32Array(largura * altura * 3);
    this.limpar(fundo);
  }

  /** Preenche todo o buffer com a cor de fundo. */
  limpar(fundo = [1, 1, 1]) {
    const d = this.dados;
    for (let i = 0; i < d.length; i += 3) {
      d[i] = fundo[0];
      d[i + 1] = fundo[1];
      d[i + 2] = fundo[2];
    }
  }

  /** Escreve um pixel diretamente (sem mistura). Coordenadas fora da imagem são ignoradas. */
  setPixel(x, y, cor) {
    if (x < 0 || y < 0 || x >= this.largura || y >= this.altura) return;
    const i = (y * this.largura + x) * 3;
    this.dados[i] = cor[0];
    this.dados[i + 1] = cor[1];
    this.dados[i + 2] = cor[2];
  }

  /** Lê um pixel como [r,g,b]. */
  getPixel(x, y) {
    const i = (y * this.largura + x) * 3;
    return [this.dados[i], this.dados[i + 1], this.dados[i + 2]];
  }

  /**
   * Mistura uma cor no pixel com cobertura c (alpha):
   *   resultado = atual * (1 − c) + cor * c
   */
  misturar(x, y, cor, c) {
    if (c <= 0 || x < 0 || y < 0 || x >= this.largura || y >= this.altura) return;
    if (c > 1) c = 1;
    const i = (y * this.largura + x) * 3;
    const d = this.dados;
    d[i] = d[i] * (1 - c) + cor[0] * c;
    d[i + 1] = d[i + 1] * (1 - c) + cor[1] * c;
    d[i + 2] = d[i + 2] * (1 - c) + cor[2] * c;
  }

  /** Compõe uma camada de cobertura inteira (só percorre a bounding box dela). */
  comporCamada(camada, cor) {
    const { x0, y0, largura, altura, dados } = camada;
    for (let j = 0; j < altura; j++) {
      const y = y0 + j;
      if (y < 0 || y >= this.altura) continue;
      for (let i = 0; i < largura; i++) {
        const c = dados[j * largura + i];
        if (c > 0) this.misturar(x0 + i, y, cor, c);
      }
    }
  }

  /** Converte para RGBA 8 bits (Uint8ClampedArray), formato aceito por ImageData e pelo encoder PNG. */
  paraRGBA8() {
    const n = this.largura * this.altura;
    const saida = new Uint8ClampedArray(n * 4);
    const d = this.dados;
    for (let p = 0; p < n; p++) {
      saida[p * 4] = Math.round(d[p * 3] * 255);
      saida[p * 4 + 1] = Math.round(d[p * 3 + 1] * 255);
      saida[p * 4 + 2] = Math.round(d[p * 3 + 2] * 255);
      saida[p * 4 + 3] = 255;
    }
    return saida;
  }

  /** Cria um ImageData (somente no navegador) para exibir com putImageData. */
  toImageData() {
    return new ImageData(this.paraRGBA8(), this.largura, this.altura);
  }
}

/**
 * Camada de cobertura de uma primitiva, restrita a um retângulo (bounding box)
 * em coordenadas de pixel: colunas x0..x0+largura-1 e linhas y0..y0+altura-1.
 * Todas as operações recebem coordenadas ABSOLUTAS e fazem o recorte (clipping).
 */
export class CamadaCobertura {
  /**
   * @param {number} x0 coluna inicial (absoluta)
   * @param {number} y0 linha inicial (absoluta)
   * @param {number} largura
   * @param {number} altura
   * @param {Function} TipoArray Float32Array (cobertura fracionária) ou Uint8Array (amostras binárias do SSAA)
   */
  constructor(x0, y0, largura, altura, TipoArray = Float32Array) {
    this.x0 = x0;
    this.y0 = y0;
    this.largura = Math.max(0, largura);
    this.altura = Math.max(0, altura);
    this.dados = new TipoArray(this.largura * this.altura);
  }

  /** Marca um pixel com cobertura v (fica o máximo, para não "escurecer" pixels repetidos). */
  plot(x, y, v = 1) {
    const i = x - this.x0, j = y - this.y0;
    if (i < 0 || j < 0 || i >= this.largura || j >= this.altura) return;
    const k = j * this.largura + i;
    if (v > this.dados[k]) this.dados[k] = v;
  }

  /** Preenche um span horizontal [xa, xb] (inclusivo) na linha y com cobertura v. */
  span(y, xa, xb, v = 1) {
    const j = y - this.y0;
    if (j < 0 || j >= this.altura) return;
    let ia = Math.max(xa - this.x0, 0);
    let ib = Math.min(xb - this.x0, this.largura - 1);
    const base = j * this.largura;
    for (let i = ia; i <= ib; i++) {
      if (v > this.dados[base + i]) this.dados[base + i] = v;
    }
  }

  /** Une outra cobertura v ao pixel como "sobreposição": c = 1 − (1 − c)(1 − v). */
  unir(x, y, v) {
    const i = x - this.x0, j = y - this.y0;
    if (i < 0 || j < 0 || i >= this.largura || j >= this.altura || v <= 0) return;
    const k = j * this.largura + i;
    this.dados[k] = 1 - (1 - this.dados[k]) * (1 - Math.min(1, v));
  }

  /** Lê a cobertura de um pixel absoluto (0 fora da camada). */
  ler(x, y) {
    const i = x - this.x0, j = y - this.y0;
    if (i < 0 || j < 0 || i >= this.largura || j >= this.altura) return 0;
    return this.dados[j * this.largura + i];
  }
}
