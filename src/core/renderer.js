/**
 * renderer.js — Junta tudo: percorre a cena, converte cada primitiva em formas
 * de tela, pede à técnica escolhida a camada de cobertura e compõe no framebuffer:
 *
 *     cor_final = fundo · (1 − c) + cor · c
 *
 * Funciona tanto no navegador quanto no Node (script de imagens e testes).
 */
import { Framebuffer } from './framebuffer.js';
import { criarPrimitiva } from '../scene/scene.js';
import { semAA } from '../aa/none.js';
import { ssaa, FATORES_SSAA, PADROES_SSAA } from '../aa/supersampling.js';
import { areaSampling } from '../aa/areaSampling.js';
import { weighted, FILTROS } from '../aa/weighted.js';
import { wu } from '../aa/wu.js';

export const TECNICAS = {
  'sem-aa': semAA,
  ssaa,
  area: areaSampling,
  ponderada: weighted,
  wu,
};

/** Limites de segurança (evitam travar o navegador ou estourar a memória). */
export const LIMITES_RENDER = { resolucaoMin: 16, resolucaoMax: 2048 };

const agora = () => (globalThis.performance ? globalThis.performance.now() : Date.now());

/** Normaliza/limita as opções de renderização (nunca confia no valor vindo da interface). */
export function normalizarOpcoes(op = {}) {
  const inteiro = (v, padrao) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : padrao);
  const limitar = (v) => Math.min(LIMITES_RENDER.resolucaoMax, Math.max(LIMITES_RENDER.resolucaoMin, v));
  const fator = inteiro(op.fator, 4);
  return {
    largura: limitar(inteiro(op.largura, 256)),
    altura: limitar(inteiro(op.altura, 256)),
    tecnica: Object.hasOwn(TECNICAS, op.tecnica) ? op.tecnica : 'sem-aa',
    fator: FATORES_SSAA.includes(fator) ? fator : 4,
    padrao: PADROES_SSAA.includes(op.padrao) ? op.padrao : 'grade',
    algoritmoReta: op.algoritmoReta === 'dda' ? 'dda' : 'bresenham',
    filtro: Object.hasOwn(FILTROS, op.filtro) ? op.filtro : 'cone',
    semente: Number.isInteger(op.semente) ? op.semente : 1234,
  };
}

/**
 * Renderiza a cena.
 * @returns {{framebuffer: Framebuffer, tempoMs: number, amostrasPorPixel: number, descricaoAmostras: string, opcoes: object}}
 */
export function renderizarCena(cena, opcoesBrutas) {
  const ctx = normalizarOpcoes(opcoesBrutas);
  const tecnica = TECNICAS[ctx.tecnica];
  const fb = new Framebuffer(ctx.largura, ctx.altura);
  const inicio = agora();
  for (const p of cena.primitivas) {
    const prim = criarPrimitiva(p);
    for (const forma of prim.formas(ctx.largura, ctx.altura)) {
      const camada = tecnica.cobertura(forma, ctx);
      if (camada) fb.comporCamada(camada, forma.cor);
    }
  }
  const tempoMs = agora() - inicio;
  return {
    framebuffer: fb,
    tempoMs,
    amostrasPorPixel: tecnica.amostrasPorPixel(ctx),
    descricaoAmostras: tecnica.descricaoAmostras(ctx),
    opcoes: ctx,
  };
}
