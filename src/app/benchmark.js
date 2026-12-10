/**
 * benchmark.js — Medição de tempo de renderização (navegador e Node).
 *
 * Para cada configuração (técnica / fator SSAA) × resolução, faz 1 execução de
 * aquecimento (JIT) e depois `repeticoes` execuções medidas com performance.now(),
 * registrando média, mínimo, máximo e desvio-padrão.
 */
import { renderizarCena } from '../core/renderer.js';

/** Lista de configurações medidas. */
export function configuracoesBenchmark(fatores = [2, 4, 8]) {
  return [
    { tecnica: 'sem-aa', rotulo: 'Sem AA' },
    ...fatores.map((f) => ({ tecnica: 'ssaa', fator: f, padrao: 'grade', rotulo: `SSAA ${f}x${f} grade` })),
    { tecnica: 'ssaa', fator: 4, padrao: 'rotacionada', rotulo: 'SSAA 4x4 rotacionada' },
    { tecnica: 'ssaa', fator: 4, padrao: 'jittered', rotulo: 'SSAA 4x4 jittered' },
    { tecnica: 'area', rotulo: 'Area' },
    { tecnica: 'ponderada', filtro: 'cone', rotulo: 'Area ponderada (cone)' },
    { tecnica: 'wu', rotulo: 'Wu' },
  ];
}

const pausa = () => new Promise((r) => setTimeout(r, 0));

/**
 * Executa o benchmark.
 * @param {object} cena cena validada
 * @param {object} op { resolucoes, fatores, repeticoes, nomeCena, aoProgredir(feito,total,rotulo), cancelado() }
 */
export async function executarBenchmark(cena, op = {}) {
  const resolucoes = op.resolucoes || [128, 256, 512, 1024];
  const repeticoes = Math.min(20, Math.max(1, op.repeticoes || 5));
  const configs = configuracoesBenchmark(op.fatores || [2, 4, 8]);
  const total = resolucoes.length * configs.length;
  const linhas = [];
  let feito = 0;
  for (const res of resolucoes) {
    for (const c of configs) {
      if (op.cancelado && op.cancelado()) return linhas;
      const opcoes = { ...c, largura: res, altura: res };
      renderizarCena(cena, opcoes); // aquecimento
      const tempos = [];
      let amostras = 0;
      for (let k = 0; k < repeticoes; k++) {
        const r = renderizarCena(cena, opcoes);
        tempos.push(r.tempoMs);
        amostras = r.amostrasPorPixel;
      }
      const media = tempos.reduce((a, b) => a + b, 0) / tempos.length;
      const desvio = Math.sqrt(tempos.reduce((a, t) => a + (t - media) ** 2, 0) / tempos.length);
      linhas.push({
        cena: op.nomeCena || cena.nome,
        configuracao: c.rotulo,
        tecnica: c.tecnica,
        fator: c.fator || '',
        padrao: c.padrao || '',
        resolucao: res,
        amostrasPorPixel: Number.isFinite(amostras) ? amostras : 'analitica',
        mediaMs: media,
        minMs: Math.min(...tempos),
        maxMs: Math.max(...tempos),
        desvioMs: desvio,
      });
      feito++;
      if (op.aoProgredir) op.aoProgredir(feito, total, `${c.rotulo} @ ${res}x${res}`);
      await pausa(); // devolve o controle à interface entre as medições
    }
  }
  return linhas;
}

/** Escapa um campo CSV (aspas e proteção contra "CSV injection" — OWASP). */
function campoCSV(v) {
  let s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Converte as linhas do benchmark em texto CSV. */
export function linhasParaCSV(linhas) {
  const cab = ['cena', 'configuracao', 'tecnica', 'fator', 'padrao', 'resolucao', 'amostras_por_pixel', 'media_ms', 'min_ms', 'max_ms', 'desvio_ms'];
  const corpo = linhas.map((l) =>
    [l.cena, l.configuracao, l.tecnica, l.fator, l.padrao, l.resolucao, l.amostrasPorPixel, l.mediaMs, l.minMs, l.maxMs, l.desvioMs].map(campoCSV).join(','),
  );
  return [cab.join(','), ...corpo].join('\n') + '\n';
}
