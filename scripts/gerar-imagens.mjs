/**
 * gerar-imagens.mjs — Gera as imagens de análise e o CSV de benchmark SEM navegador,
 * reaproveitando exatamente os mesmos módulos de /src usados pela aplicação web.
 *
 * Uso:   node scripts/gerar-imagens.mjs            (tudo)
 *        node scripts/gerar-imagens.mjs --sem-benchmark
 *
 * Saída (/output):
 *   <cena>_<tecnica>_<res>.png                   cada cena × técnica × 128/256/512
 *   recortes/<cena>_<regiao>_<tecnica>.png        recortes de bordas ampliados 8× (vizinho mais próximo)
 *   comparacoes/<cena>_<res>.png                  cena inteira: Sem AA | SSAA 4×4 | Área | Ponderada
 *   comparacoes/<cena>_<regiao>.png               recortes lado a lado na mesma ordem
 *   comparacoes/<cena>_<regiao>_fatores-ssaa.png  Sem AA | SSAA 2×2 | 4×4 | 8×8 | Área
 *   comparacoes/<cena>_<regiao>_padroes-ssaa.png  SSAA 4×4 grade | rotacionada | jittered
 *   benchmark.csv
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderizarCena } from '../src/core/renderer.js';
import { CENAS_EXEMPLO } from '../src/scene/scene.js';
import { executarBenchmark, linhasParaCSV } from '../src/app/benchmark.js';
import { codificarPNG } from './png.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = join(RAIZ, 'output');
const RESOLUCOES = [128, 256, 512];
const RES_RECORTE = 256;
const ZOOM_RECORTE = 8;

const TECNICAS = {
  'sem-aa': { tecnica: 'sem-aa' },
  'ssaa-grade-2x': { tecnica: 'ssaa', fator: 2, padrao: 'grade' },
  'ssaa-grade-4x': { tecnica: 'ssaa', fator: 4, padrao: 'grade' },
  'ssaa-grade-8x': { tecnica: 'ssaa', fator: 8, padrao: 'grade' },
  'ssaa-rotacionada-4x': { tecnica: 'ssaa', fator: 4, padrao: 'rotacionada' },
  'ssaa-jittered-4x': { tecnica: 'ssaa', fator: 4, padrao: 'jittered' },
  area: { tecnica: 'area' },
  ponderada: { tecnica: 'ponderada', filtro: 'cone' },
  wu: { tecnica: 'wu' },
};
/** Técnicas geradas para TODAS as resoluções. */
const TECNICAS_PRINCIPAIS = ['sem-aa', 'ssaa-grade-4x', 'ssaa-rotacionada-4x', 'ssaa-jittered-4x', 'area', 'ponderada', 'wu'];
const ORDEM_COMPARACAO = ['sem-aa', 'ssaa-grade-4x', 'area', 'ponderada'];

/* ---------- utilidades de imagem (RGBA 8 bits) ---------- */
const img = (largura, altura, rgba) => ({ largura, altura, rgba });

function recortar(im, x0, y0, l, a) {
  const out = new Uint8ClampedArray(l * a * 4);
  for (let y = 0; y < a; y++) {
    for (let x = 0; x < l; x++) {
      const s = ((y0 + y) * im.largura + (x0 + x)) * 4, d = (y * l + x) * 4;
      for (let c = 0; c < 4; c++) out[d + c] = im.rgba[s + c];
    }
  }
  return img(l, a, out);
}

/** Ampliação por vizinho mais próximo (cada pixel vira um bloco k×k). */
function ampliar(im, k) {
  const L = im.largura * k, A = im.altura * k;
  const out = new Uint8ClampedArray(L * A * 4);
  for (let y = 0; y < A; y++) {
    for (let x = 0; x < L; x++) {
      const s = (Math.floor(y / k) * im.largura + Math.floor(x / k)) * 4, d = (y * L + x) * 4;
      for (let c = 0; c < 4; c++) out[d + c] = im.rgba[s + c];
    }
  }
  return img(L, A, out);
}

/** Junta imagens lado a lado com uma faixa cinza entre elas. */
function ladoALado(lista, espaco = 8) {
  const A = Math.max(...lista.map((i) => i.altura));
  const L = lista.reduce((s, i) => s + i.largura, 0) + espaco * (lista.length - 1);
  const out = new Uint8ClampedArray(L * A * 4).fill(160);
  let ox = 0;
  for (const im of lista) {
    for (let y = 0; y < im.altura; y++) {
      for (let x = 0; x < im.largura; x++) {
        const s = (y * im.largura + x) * 4, d = (y * L + ox + x) * 4;
        for (let c = 0; c < 4; c++) out[d + c] = im.rgba[s + c];
      }
    }
    ox += im.largura + espaco;
  }
  return img(L, A, out);
}

function salvar(caminho, im) {
  mkdirSync(dirname(caminho), { recursive: true });
  writeFileSync(caminho, codificarPNG(im.rgba, im.largura, im.altura));
}

function renderizar(cena, chave, res) {
  const r = renderizarCena(cena, { ...TECNICAS[chave], largura: res, altura: res });
  return img(res, res, r.framebuffer.paraRGBA8());
}

/** Converte uma região do mundo (0..1, Y para cima) em retângulo de pixels. */
function regiaoEmPixels(reg, res) {
  const x0 = Math.floor(reg.x0 * res), x1 = Math.ceil(reg.x1 * res);
  const y0 = Math.floor((1 - reg.y1) * res), y1 = Math.ceil((1 - reg.y0) * res);
  return { x0, y0, l: Math.min(res, x1) - x0, a: Math.min(res, y1) - y0 };
}

/* ---------- geração ---------- */
mkdirSync(SAIDA, { recursive: true });
let contador = 0;

for (const [id, def] of Object.entries(CENAS_EXEMPLO)) {
  const cena = def.criar();

  // 1) Cada cena × técnica × resolução
  for (const res of RESOLUCOES) {
    const porTecnica = {};
    for (const chave of TECNICAS_PRINCIPAIS) {
      porTecnica[chave] = renderizar(cena, chave, res);
      salvar(join(SAIDA, `${id}_${chave}_${res}.png`), porTecnica[chave]);
      contador++;
    }
    // Comparação da cena inteira (ampliada para ~384 px de lado)
    const k = Math.max(1, Math.round(384 / res));
    salvar(join(SAIDA, 'comparacoes', `${id}_${res}.png`), ladoALado(ORDEM_COMPARACAO.map((c) => ampliar(porTecnica[c], k)), 12));
    contador++;
  }

  // 2) Recortes ampliados 8× das regiões com bordas
  const cache = {};
  const obter = (chave) => (cache[chave] ||= renderizar(cena, chave, RES_RECORTE));
  for (const reg of def.destaques) {
    const r = regiaoEmPixels(reg, RES_RECORTE);
    const recorteDe = (chave) => ampliar(recortar(obter(chave), r.x0, r.y0, r.l, r.a), ZOOM_RECORTE);
    for (const chave of Object.keys(TECNICAS)) {
      salvar(join(SAIDA, 'recortes', `${id}_${reg.nome}_${chave}.png`), recorteDe(chave));
      contador++;
    }
    salvar(join(SAIDA, 'comparacoes', `${id}_${reg.nome}.png`), ladoALado(ORDEM_COMPARACAO.map(recorteDe)));
    salvar(join(SAIDA, 'comparacoes', `${id}_${reg.nome}_fatores-ssaa.png`),
      ladoALado(['sem-aa', 'ssaa-grade-2x', 'ssaa-grade-4x', 'ssaa-grade-8x', 'area'].map(recorteDe)));
    salvar(join(SAIDA, 'comparacoes', `${id}_${reg.nome}_padroes-ssaa.png`),
      ladoALado(['ssaa-grade-4x', 'ssaa-rotacionada-4x', 'ssaa-jittered-4x'].map(recorteDe)));
    contador += 3;
  }
  console.log(`✔ cena "${def.titulo}" concluída`);
}
console.log(`${contador} imagens PNG geradas em ${SAIDA}`);

// 3) Benchmark → CSV
if (!process.argv.includes('--sem-benchmark')) {
  const todas = [];
  for (const [id, def] of Object.entries(CENAS_EXEMPLO)) {
    const linhas = await executarBenchmark(def.criar(), {
      nomeCena: id,
      aoProgredir: (f, t, rot) => process.stdout.write(`\rbenchmark ${id}: ${f}/${t} ${rot}            `),
    });
    todas.push(...linhas);
    process.stdout.write('\n');
  }
  writeFileSync(join(SAIDA, 'benchmark.csv'), linhasParaCSV(todas));
  console.log(`benchmark.csv gravado (${todas.length} linhas)`);
}
