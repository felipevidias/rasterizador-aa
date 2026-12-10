/**
 * scene.js — Cena como lista de primitivas: cenas de exemplo, validação,
 * importação/exportação em JSON.
 *
 * FORMATO JSON (coordenadas do mundo normalizadas 0..1, Y para cima):
 * {
 *   "versao": 1,
 *   "nome": "Minha cena",
 *   "primitivas": [
 *     { "tipo": "reta", "x1": 0.1, "y1": 0.1, "x2": 0.9, "y2": 0.5, "espessura": 1, "cor": "#000000" },
 *     { "tipo": "circunferencia", "cx": 0.5, "cy": 0.5, "r": 0.2, "preenchida": false, "espessura": 1, "cor": "#000000" },
 *     { "tipo": "poligono", "vertices": [[0.1,0.1],[0.5,0.9],[0.9,0.1]], "preenchido": true,
 *       "contorno": false, "espessura": 1, "cor": "#000000", "corPreenchimento": "#808080" }
 *   ]
 * }
 *
 * SEGURANÇA (OWASP — validação de entrada): o JSON importado é tratado como
 * NÃO CONFIÁVEL. Limitamos o tamanho do texto, o número de primitivas e de
 * vértices, exigimos números finitos dentro de faixas seguras, cores no formato
 * #rrggbb e reconstruímos cada objeto copiando SÓ os campos conhecidos (nada de
 * __proto__ ou campos extras passa adiante). Nunca usamos eval.
 */
import { Ponto, Reta, Circunferencia, Poligono } from '../core/geometry.js';

export const LIMITES = {
  tamanhoMaximoJSON: 1_000_000,   // caracteres
  maxPrimitivas: 2000,
  maxVertices: 1000,
  coordMin: -1,
  coordMax: 2,
  raioMax: 2,
  espessuraMin: 0.25,
  espessuraMax: 32,
};

const COR_RE = /^#[0-9a-fA-F]{6}$/;

/* ------------------------------------------------------------------ */
/* Validação                                                            */
/* ------------------------------------------------------------------ */

function numero(valor, nomeCampo, min, max) {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) throw new Error(`Campo "${nomeCampo}" deve ser um número.`);
  if (valor < min || valor > max) throw new Error(`Campo "${nomeCampo}" fora do intervalo [${min}, ${max}].`);
  return valor;
}

function coord(valor, nomeCampo) {
  return numero(valor, nomeCampo, LIMITES.coordMin, LIMITES.coordMax);
}

function espessura(valor) {
  if (valor === undefined) return 1;
  return numero(valor, 'espessura', LIMITES.espessuraMin, LIMITES.espessuraMax);
}

function cor(valor, padrao) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'string' || !COR_RE.test(valor)) throw new Error('Cor inválida (use o formato #rrggbb).');
  return valor.toLowerCase();
}

function booleano(valor, padrao) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'boolean') throw new Error('Campo booleano inválido.');
  return valor;
}

/** Nome "limpo": só letras, números, espaço, hífen e sublinhado; até 60 caracteres. */
export function sanitizarNome(nome) {
  if (typeof nome !== 'string') return 'cena';
  const limpo = nome.normalize('NFC').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60);
  return limpo || 'cena';
}

/** Valida UMA primitiva e devolve uma cópia limpa (somente campos conhecidos). */
export function validarPrimitiva(p, indice = 0) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error(`Primitiva #${indice + 1} inválida.`);
  try {
    switch (p.tipo) {
      case 'reta':
        return {
          tipo: 'reta',
          x1: coord(p.x1, 'x1'), y1: coord(p.y1, 'y1'),
          x2: coord(p.x2, 'x2'), y2: coord(p.y2, 'y2'),
          espessura: espessura(p.espessura),
          cor: cor(p.cor, '#000000'),
        };
      case 'circunferencia':
        return {
          tipo: 'circunferencia',
          cx: coord(p.cx, 'cx'), cy: coord(p.cy, 'cy'),
          r: numero(p.r, 'r', 1e-6, LIMITES.raioMax),
          preenchida: booleano(p.preenchida, false),
          espessura: espessura(p.espessura),
          cor: cor(p.cor, '#000000'),
        };
      case 'poligono': {
        if (!Array.isArray(p.vertices)) throw new Error('"vertices" deve ser uma lista.');
        if (p.vertices.length < 3 || p.vertices.length > LIMITES.maxVertices) {
          throw new Error(`Polígono precisa de 3 a ${LIMITES.maxVertices} vértices.`);
        }
        const vertices = p.vertices.map((v, k) => {
          if (Array.isArray(v) && v.length === 2) return [coord(v[0], `vertices[${k}].x`), coord(v[1], `vertices[${k}].y`)];
          if (v && typeof v === 'object') return [coord(v.x, `vertices[${k}].x`), coord(v.y, `vertices[${k}].y`)];
          throw new Error(`Vértice ${k + 1} inválido.`);
        });
        const preenchido = booleano(p.preenchido, true);
        const contorno = booleano(p.contorno, !preenchido);
        if (!preenchido && !contorno) throw new Error('Polígono precisa ter preenchimento e/ou contorno.');
        return {
          tipo: 'poligono',
          vertices,
          preenchido,
          contorno,
          espessura: espessura(p.espessura),
          cor: cor(p.cor, '#000000'),
          corPreenchimento: cor(p.corPreenchimento, '#000000'),
        };
      }
      default:
        throw new Error('tipo desconhecido (use "reta", "circunferencia" ou "poligono").');
    }
  } catch (e) {
    throw new Error(`Primitiva #${indice + 1}: ${e.message}`);
  }
}

/** Valida um objeto de cena inteiro e devolve uma cópia limpa. */
export function validarCena(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('A cena deve ser um objeto JSON.');
  if (!Array.isArray(obj.primitivas)) throw new Error('A cena precisa de uma lista "primitivas".');
  if (obj.primitivas.length > LIMITES.maxPrimitivas) throw new Error(`No máximo ${LIMITES.maxPrimitivas} primitivas.`);
  return {
    versao: 1,
    nome: sanitizarNome(obj.nome ?? 'cena importada'),
    primitivas: obj.primitivas.map((p, i) => validarPrimitiva(p, i)),
  };
}

/** Lê o texto de um arquivo JSON (não confiável) e devolve a cena validada. */
export function importarCenaJSON(texto) {
  if (typeof texto !== 'string') throw new Error('Arquivo inválido.');
  if (texto.length > LIMITES.tamanhoMaximoJSON) throw new Error('Arquivo grande demais (máx. 1 MB).');
  let obj;
  try {
    obj = JSON.parse(texto);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  return validarCena(obj);
}

/** Serializa a cena (já validada) em JSON formatado. */
export function exportarCenaJSON(cena) {
  return JSON.stringify(validarCena(cena), null, 2);
}

/** Converte uma primitiva JSON (validada) no objeto geométrico correspondente. */
export function criarPrimitiva(p) {
  switch (p.tipo) {
    case 'reta':
      return new Reta(new Ponto(p.x1, p.y1), new Ponto(p.x2, p.y2), p.espessura, p.cor);
    case 'circunferencia':
      return new Circunferencia(new Ponto(p.cx, p.cy), p.r, p.preenchida, p.espessura, p.cor);
    case 'poligono':
      return new Poligono(p.vertices.map(([x, y]) => new Ponto(x, y)), p.preenchido, p.contorno, p.espessura, p.cor, p.corPreenchimento);
    default:
      throw new Error('Primitiva desconhecida.');
  }
}

/* ------------------------------------------------------------------ */
/* Cenas de exemplo                                                     */
/* ------------------------------------------------------------------ */

const rad = (g) => (g * Math.PI) / 180;
const r4 = (v) => Math.round(v * 10000) / 10000;

/** Estrela côncava de n pontas (2n vértices, não auto-intersectante). */
export function estrela(cx, cy, rExt, rInt, n = 5, giro = 90) {
  const v = [];
  for (let k = 0; k < 2 * n; k++) {
    const r = k % 2 === 0 ? rExt : rInt;
    const a = rad(giro + (k * 180) / n);
    v.push([r4(cx + r * Math.cos(a)), r4(cy + r * Math.sin(a))]);
  }
  return v;
}

function cenaBasica() {
  return {
    versao: 1,
    nome: 'basica',
    primitivas: [
      { tipo: 'reta', x1: 0.06, y1: 0.08, x2: 0.94, y2: 0.42, espessura: 1, cor: '#000000' },
      { tipo: 'circunferencia', cx: 0.28, cy: 0.68, r: 0.2, preenchida: false, espessura: 1, cor: '#000000' },
      {
        tipo: 'poligono',
        vertices: [[0.56, 0.52], [0.94, 0.6], [0.88, 0.94], [0.72, 0.78], [0.6, 0.9]],
        preenchido: true, contorno: true, espessura: 1, cor: '#000000', corPreenchimento: '#808080',
      },
    ],
  };
}

function cenaEstresse() {
  const primitivas = [];
  // Leque de retas: de quase horizontais (1°) a quase verticais (88°)
  for (let k = 0; k < 30; k++) {
    const a = rad(1 + k * 3);
    primitivas.push({ tipo: 'reta', x1: 0.03, y1: 0.03, x2: r4(0.03 + 0.56 * Math.cos(a)), y2: r4(0.03 + 0.56 * Math.sin(a)), espessura: 1, cor: '#000000' });
  }
  // Circunferências concêntricas (geram moiré quando o espaçamento ~ 2–3 px)
  for (let k = 1; k <= 12; k++) {
    primitivas.push({ tipo: 'circunferencia', cx: 0.73, cy: 0.72, r: r4(0.02 * k), preenchida: false, espessura: 1, cor: '#000000' });
  }
  // Estrela côncava preenchida
  primitivas.push({ tipo: 'poligono', vertices: estrela(0.79, 0.21, 0.18, 0.075), preenchido: true, contorno: false, espessura: 1, cor: '#000000', corPreenchimento: '#000000' });
  return { versao: 1, nome: 'estresse', primitivas };
}

function cenaDetalhesFinos() {
  const primitivas = [];
  // Retas mais finas que 1 pixel, quase horizontais e muito próximas
  for (let k = 0; k < 6; k++) {
    const y = 0.8 + k * 0.025;
    primitivas.push({ tipo: 'reta', x1: 0.05, y1: r4(y), x2: 0.95, y2: r4(y + 0.04), espessura: 0.6, cor: '#000000' });
  }
  // Circunferências pequenas (raio de ~0,7 a ~6 px em 128×128)
  for (let k = 0; k < 8; k++) {
    primitivas.push({ tipo: 'circunferencia', cx: r4(0.07 + k * 0.12), cy: 0.62, r: r4(0.006 + k * 0.0055), preenchida: k % 2 === 1, espessura: 1, cor: '#000000' });
  }
  // Polígonos estreitos: "agulhas" com base cada vez mais fina
  for (let k = 0; k < 8; k++) {
    const x = 0.08 + k * 0.06, meia = 0.012 - k * 0.0014;
    primitivas.push({ tipo: 'poligono', vertices: [[r4(x - meia), 0.08], [r4(x + meia), 0.08], [r4(x + 0.02), 0.48]], preenchido: true, contorno: false, espessura: 1, cor: '#000000', corPreenchimento: '#000000' });
  }
  // Faixas finas inclinadas (retângulos com ~0,5 px de largura em 128×128)
  for (let k = 0; k < 5; k++) {
    const x = 0.6 + k * 0.07;
    primitivas.push({ tipo: 'poligono', vertices: [[r4(x), 0.08], [r4(x + 0.004), 0.08], [r4(x + 0.064), 0.48], [r4(x + 0.06), 0.48]], preenchido: true, contorno: false, espessura: 1, cor: '#000000', corPreenchimento: '#000000' });
  }
  return { versao: 1, nome: 'detalhes-finos', primitivas };
}

/** Cenas pré-definidas: id → { titulo, criar(), destaques (regiões para recortes ampliados, em coordenadas do mundo) }. */
export const CENAS_EXEMPLO = {
  basica: {
    titulo: 'Básica',
    criar: cenaBasica,
    destaques: [
      { nome: 'reta', x0: 0.4, y0: 0.18, x1: 0.65, y1: 0.43 },
      { nome: 'circulo', x0: 0.04, y0: 0.6, x1: 0.29, y1: 0.85 },
    ],
  },
  estresse: {
    titulo: 'Estresse',
    criar: cenaEstresse,
    destaques: [
      { nome: 'leque', x0: 0.03, y0: 0.03, x1: 0.28, y1: 0.28 },
      { nome: 'concentricas', x0: 0.6, y0: 0.6, x1: 0.85, y1: 0.85 },
      { nome: 'estrela', x0: 0.66, y0: 0.1, x1: 0.91, y1: 0.35 },
    ],
  },
  'detalhes-finos': {
    titulo: 'Detalhes finos',
    criar: cenaDetalhesFinos,
    destaques: [
      { nome: 'linhas', x0: 0.05, y0: 0.75, x1: 0.3, y1: 1.0 },
      { nome: 'agulhas', x0: 0.05, y0: 0.08, x1: 0.3, y1: 0.33 },
    ],
  },
};
