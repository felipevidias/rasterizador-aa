/**
 * Testes automáticos (node --test).  Rodar:  node --test   (ou npm test)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';

import { bresenham, dda } from '../src/raster/line.js';
import { circunferenciaPontoMedio } from '../src/raster/circle.js';
import { preencherPoligonoScanline } from '../src/raster/polygon.js';
import { CamadaCobertura } from '../src/core/framebuffer.js';
import { Ponto } from '../src/core/geometry.js';
import { areaPoligono, areaDiscoRetangulo, areaAnel } from '../src/aa/areaSampling.js';
import { renderizarCena } from '../src/core/renderer.js';
import { offsetsRotacionada } from '../src/aa/supersampling.js';
import { importarCenaJSON, CENAS_EXEMPLO, exportarCenaJSON } from '../src/scene/scene.js';
import { codificarPNG } from '../scripts/png.mjs';

const P = (x, y) => new Ponto(x, y);
const soma = (arr) => arr.reduce((a, b) => a + b, 0);

/* ---------------- Retas ---------------- */

function verificarReta(alg, nome) {
  for (let dx = -13; dx <= 13; dx++) {
    for (let dy = -13; dy <= 13; dy++) {
      const x0 = 5, y0 = -3, x1 = x0 + dx, y1 = y0 + dy;
      const pts = [];
      alg(x0, y0, x1, y1, (x, y) => pts.push([x, y]));
      const ctx = `${nome} (${x0},${y0})→(${x1},${y1})`;
      assert.deepEqual(pts[0], [x0, y0], `${ctx}: ponto inicial`);
      assert.deepEqual(pts[pts.length - 1], [x1, y1], `${ctx}: ponto final`);
      assert.equal(pts.length, Math.max(Math.abs(dx), Math.abs(dy)) + 1, `${ctx}: nº de pixels`);
      for (let i = 1; i < pts.length; i++) {
        const ax = Math.abs(pts[i][0] - pts[i - 1][0]), ay = Math.abs(pts[i][1] - pts[i - 1][1]);
        assert.ok(ax <= 1 && ay <= 1 && ax + ay > 0, `${ctx}: buraco entre pixels ${i - 1} e ${i}`);
      }
    }
  }
}

test('Bresenham: todos os octantes, extremidades incluídas e sem buracos', () => verificarReta(bresenham, 'Bresenham'));
test('DDA: todos os octantes, extremidades incluídas e sem buracos', () => verificarReta(dda, 'DDA'));

test('Bresenham: pixels a no máximo 0,5 px da reta ideal (no eixo secundário)', () => {
  for (const [x1, y1] of [[17, 5], [5, 17], [-11, 7], [-3, -19], [20, -20]]) {
    const pts = [];
    bresenham(0, 0, x1, y1, (x, y) => pts.push([x, y]));
    for (const [x, y] of pts) {
      if (Math.abs(x1) >= Math.abs(y1)) assert.ok(Math.abs(y - (y1 / x1) * x) <= 0.5 + 1e-9);
      else assert.ok(Math.abs(x - (x1 / y1) * y) <= 0.5 + 1e-9);
    }
  }
});

/* ---------------- Circunferência ---------------- */

test('Ponto Médio: simetria de 8 octantes e pontos próximos do raio', () => {
  for (let r = 1; r <= 40; r++) {
    const pts = new Set();
    circunferenciaPontoMedio(0, 0, r, (x, y) => pts.add(`${x},${y}`));
    for (const s of pts) {
      const [x, y] = s.split(',').map(Number);
      for (const [a, b] of [[-x, y], [x, -y], [-x, -y], [y, x], [-y, x], [y, -x], [-y, -x]]) {
        assert.ok(pts.has(`${a},${b}`), `r=${r}: falta simétrico de (${x},${y})`);
      }
      assert.ok(Math.abs(Math.hypot(x, y) - r) < 0.75, `r=${r}: (${x},${y}) longe do raio`);
    }
  }
});

/* ---------------- Polígonos ---------------- */

test('Scanline: quadrado alinhado (2,2)-(6,6) preenche exatamente 16 pixels', () => {
  const c = new CamadaCobertura(0, 0, 10, 10);
  preencherPoligonoScanline([P(2, 2), P(6, 2), P(6, 6), P(2, 6)], c);
  assert.equal(soma(c.dados), 16);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
    assert.equal(c.ler(x, y), x >= 2 && x < 6 && y >= 2 && y < 6 ? 1 : 0, `pixel (${x},${y})`);
  }
});

test('Scanline: regra topo-esquerda não duplica pixels entre polígonos vizinhos', () => {
  const a = new CamadaCobertura(0, 0, 12, 12), b = new CamadaCobertura(0, 0, 12, 12);
  // Dois triângulos que compartilham a diagonal de um quadrado 10×10
  preencherPoligonoScanline([P(1, 1), P(11, 1), P(11, 11)], a);
  preencherPoligonoScanline([P(1, 1), P(11, 11), P(1, 11)], b);
  for (let i = 0; i < a.dados.length; i++) assert.ok(a.dados[i] + b.dados[i] <= 1, 'pixel aceso duas vezes');
  assert.equal(soma(a.dados) + soma(b.dados), 100);
});

test('Scanline: polígono côncavo (forma de U) deixa o vão vazio', () => {
  const c = new CamadaCobertura(0, 0, 10, 10);
  preencherPoligonoScanline([P(0, 0), P(3, 0), P(3, 6), P(6, 6), P(6, 0), P(9, 0), P(9, 9), P(0, 9)], c);
  assert.equal(c.ler(4, 2), 0, 'vão do U deve ficar vazio');
  assert.equal(c.ler(1, 2), 1);
  assert.equal(c.ler(4, 7), 1);
  assert.equal(soma(c.dados), 81 - 3 * 6);
});

/* ---------------- Amostragem por área ---------------- */

test('Área: quadrado alinhado tem área exata (inteiro e deslocado meio pixel)', () => {
  const c = new CamadaCobertura(0, 0, 10, 10);
  areaPoligono([P(2, 2), P(6, 2), P(6, 6), P(2, 6)], c);
  assert.ok(Math.abs(soma(c.dados) - 16) < 1e-6);
  assert.equal(c.ler(3, 3), 1);

  const d = new CamadaCobertura(0, 0, 10, 10);
  areaPoligono([P(2.5, 2.5), P(6.5, 2.5), P(6.5, 6.5), P(2.5, 6.5)], d);
  assert.ok(Math.abs(soma(d.dados) - 16) < 1e-6);
  assert.ok(Math.abs(d.ler(2, 2) - 0.25) < 1e-6, 'canto cobre 1/4');
  assert.ok(Math.abs(d.ler(2, 4) - 0.5) < 1e-6, 'borda cobre 1/2');
});

test('Área: meio-plano na diagonal cobre ≈ 0,5 dos pixels cortados', () => {
  const c = new CamadaCobertura(0, 0, 8, 8);
  // Triângulo grande = meio-plano abaixo da diagonal y = x dentro da janela
  areaPoligono([P(-10, -10), P(30, 30), P(30, -10)], c);
  for (let k = 0; k < 8; k++) assert.ok(Math.abs(c.ler(k, k) - 0.5) < 1e-9, `pixel diagonal (${k},${k}) = ${c.ler(k, k)}`);
  assert.equal(c.ler(5, 1), 1);
  assert.equal(c.ler(1, 5), 0);
});

test('Área: polígono côncavo — soma das coberturas = área do polígono (shoelace)', () => {
  const pts = CENAS_EXEMPLO.estresse.criar().primitivas.at(-1).vertices.map(([x, y]) => P(x * 64, y * 64));
  const c = new CamadaCobertura(-2, -2, 70, 70);
  areaPoligono(pts, c);
  let shoelace = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    shoelace += a.x * b.y - b.x * a.y;
  }
  assert.ok(Math.abs(soma(c.dados) - Math.abs(shoelace) / 2) < 1e-3);
});

test('Área: disco analítico (área total = πr², anel = π(re² − ri²))', () => {
  assert.ok(Math.abs(areaDiscoRetangulo(3, -10, 10, -10, 10) - Math.PI * 9) < 1e-9);
  assert.ok(Math.abs(areaDiscoRetangulo(3, 0, 10, 0, 10) - (Math.PI * 9) / 4) < 1e-9);
  const c = new CamadaCobertura(0, 0, 40, 40);
  areaAnel(20.3, 19.7, 7.5, 12.25, c);
  assert.ok(Math.abs(soma(c.dados) - Math.PI * (12.25 ** 2 - 7.5 ** 2)) < 1e-6);
});

/* ---------------- SSAA ---------------- */

function erroMedio(a, b) {
  let e = 0;
  for (let i = 0; i < a.length; i++) e += Math.abs(a[i] - b[i]);
  return e / a.length;
}

test('SSAA converge para a amostragem por área quando o fator cresce', () => {
  const cena = CENAS_EXEMPLO.estresse.criar();
  cena.primitivas = cena.primitivas.filter((p) => p.tipo === 'poligono'); // estrela: sem aproximação de espessura
  const op = { largura: 96, altura: 96 };
  const ref = renderizarCena(cena, { ...op, tecnica: 'area' }).framebuffer.dados;
  const erros = {};
  for (const padrao of ['grade', 'rotacionada']) {
    erros[padrao] = [2, 4, 8].map((f) => erroMedio(renderizarCena(cena, { ...op, tecnica: 'ssaa', fator: f, padrao }).framebuffer.dados, ref));
    assert.ok(erros[padrao][0] > erros[padrao][1] && erros[padrao][1] > erros[padrao][2], `${padrao}: erro deve cair (${erros[padrao]})`);
    assert.ok(erros[padrao][2] < 0.003, `${padrao}: erro com 8×8 deve ser pequeno (${erros[padrao][2]})`);
  }
  const semAA = erroMedio(renderizarCena(cena, { ...op, tecnica: 'sem-aa' }).framebuffer.dados, ref);
  assert.ok(semAA > erros.grade[0], 'sem AA deve ser o mais distante');
});

test('SSAA rotacionado: N² amostras com x e y todos distintos (N-rooks)', () => {
  for (const N of [2, 3, 4, 8]) {
    const o = offsetsRotacionada(N);
    assert.equal(new Set(o.map((p) => p[0])).size, N * N);
    assert.equal(new Set(o.map((p) => p[1])).size, N * N);
    for (const [x, y] of o) assert.ok(x > 0 && x < 1 && y > 0 && y < 1);
  }
});

test('Sem AA produz somente preto e branco', () => {
  const r = renderizarCena(CENAS_EXEMPLO['detalhes-finos'].criar(), { largura: 128, altura: 128, tecnica: 'sem-aa' });
  for (const v of r.framebuffer.dados) assert.ok(v === 0 || v === 1);
});

/* ---------------- Segurança da importação ---------------- */

test('Importação JSON: rejeita entradas inválidas e descarta campos desconhecidos', () => {
  assert.throws(() => importarCenaJSON('{ não é json'));
  assert.throws(() => importarCenaJSON('[]'));
  assert.throws(() => importarCenaJSON('{"primitivas":[{"tipo":"reta","x1":"0","y1":0,"x2":1,"y2":1}]}'));
  assert.throws(() => importarCenaJSON('{"primitivas":[{"tipo":"reta","x1":1e9,"y1":0,"x2":1,"y2":1}]}'));
  assert.throws(() => importarCenaJSON('{"primitivas":[{"tipo":"reta","x1":0,"y1":0,"x2":1,"y2":1,"cor":"red;}"}]}'));
  assert.throws(() => importarCenaJSON('{"primitivas":[{"tipo":"script"}]}'));
  assert.throws(() => importarCenaJSON('x'.repeat(1_000_001)));
  const cena = importarCenaJSON('{"nome":"<img src=x onerror=alert(1)>","__proto__":{"x":1},"primitivas":[{"tipo":"reta","x1":0,"y1":0,"x2":1,"y2":1,"extra":"lixo","__proto__":{"y":2}}]}');
  assert.equal(cena.nome, 'img srcx onerroralert1');
  assert.deepEqual(Object.keys(cena.primitivas[0]).sort(), ['cor', 'espessura', 'tipo', 'x1', 'x2', 'y1', 'y2']);
  assert.equal({}.x, undefined);
  // ida e volta
  const basica = CENAS_EXEMPLO.basica.criar();
  assert.deepEqual(importarCenaJSON(exportarCenaJSON(basica)), basica);
});

/* ---------------- PNG ---------------- */

test('Encoder PNG: assinatura, IHDR e dados descomprimíveis', () => {
  const rgba = new Uint8ClampedArray(3 * 2 * 4).fill(255);
  rgba[0] = 0;
  const png = codificarPNG(rgba, 3, 2);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.equal(png.readUInt32BE(16), 3);
  assert.equal(png.readUInt32BE(20), 2);
  const idatLen = png.readUInt32BE(33);
  const bruto = inflateSync(png.subarray(41, 41 + idatLen));
  assert.equal(bruto.length, 2 * (3 * 3 + 1));
  assert.equal(bruto[1], 0);
});
