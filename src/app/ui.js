/**
 * ui.js — Interface web.
 *
 * Responsabilidades: ler os controles, chamar renderizarCena(), EXIBIR o
 * framebuffer pronto com putImageData (única função de canvas usada para a
 * imagem), lupa, desenho com mouse, editor de primitivas, import/export e
 * benchmark.
 *
 * Segurança: nenhum dado do usuário vai para innerHTML — tudo é criado com
 * createElement/textContent. Entradas numéricas são limitadas e o JSON
 * importado é validado por scene.js.
 */
import { renderizarCena, normalizarOpcoes, LIMITES_RENDER } from '../core/renderer.js';
import { CENAS_EXEMPLO, importarCenaJSON, exportarCenaJSON, validarPrimitiva, sanitizarNome, LIMITES } from '../scene/scene.js';
import { executarBenchmark, linhasParaCSV, configuracoesBenchmark } from './benchmark.js';

/* ------------------------------------------------------------------ */
/* Atalhos de DOM                                                       */
/* ------------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...filhos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v);
  }
  for (const f of filhos) e.append(f);
  return e;
};

/* ------------------------------------------------------------------ */
/* Estado                                                               */
/* ------------------------------------------------------------------ */
const estado = {
  cena: CENAS_EXEMPLO.basica.criar(),
  modo: 'unica',
  zoom: 2,
  ferramenta: 'nenhuma',
  desenho: null,          // { tipo, pontos: [{x,y}] } em coordenadas do mundo
  mouseMundo: null,       // última posição do mouse (mundo) para a pré-visualização
  resultados: [],         // [{ chave, titulo, resultado, canvas, lupa, infoLupa }]
  ultimoBenchmark: null,
  benchmarkCancelado: false,
  pixelLupa: null,
};

/** Configurações exibidas no modo comparação (sempre a mesma cena e resolução). */
function configuracoesComparacao(op) {
  return [
    { chave: 'sem-aa', titulo: 'Sem AA', opcoes: { ...op, tecnica: 'sem-aa' } },
    { chave: `ssaa-${op.padrao}-${op.fator}x`, titulo: `SSAA ${op.fator}×${op.fator} (${op.padrao})`, opcoes: { ...op, tecnica: 'ssaa' } },
    { chave: 'area', titulo: 'Área (box exato)', opcoes: { ...op, tecnica: 'area' } },
    { chave: `ponderada-${op.filtro}`, titulo: `Área ponderada (${op.filtro})`, opcoes: { ...op, tecnica: 'ponderada' } },
  ];
}

/** Nome curto da técnica para arquivos (cena_tecnica_resolucao.png). */
function chaveTecnica(op) {
  if (op.tecnica === 'ssaa') return `ssaa-${op.padrao}-${op.fator}x`;
  if (op.tecnica === 'ponderada') return `ponderada-${op.filtro}`;
  if (op.tecnica === 'sem-aa') return `sem-aa-${op.algoritmoReta}`;
  return op.tecnica;
}

/* ------------------------------------------------------------------ */
/* Leitura dos controles (sempre limitada a valores seguros)            */
/* ------------------------------------------------------------------ */
function limitarResolucao(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return 256;
  return Math.min(LIMITES_RENDER.resolucaoMax, Math.max(64, n));
}

function lerOpcoes() {
  return normalizarOpcoes({
    largura: limitarResolucao($('inp-largura').value),
    altura: limitarResolucao($('inp-altura').value),
    tecnica: $('sel-tecnica').value,
    fator: Number($('sel-fator').value),
    padrao: $('sel-padrao').value,
    algoritmoReta: $('sel-reta').value,
    filtro: $('sel-filtro').value,
  });
}

function lerEstilo() {
  let esp = Number($('inp-espessura').value);
  if (!Number.isFinite(esp)) esp = 1;
  esp = Math.min(LIMITES.espessuraMax, Math.max(LIMITES.espessuraMin, esp));
  return {
    espessura: esp,
    cor: $('inp-cor').value,
    corPreenchimento: $('inp-cor-preench').value,
    preenchido: $('chk-preenchido').checked,
    contorno: $('chk-contorno').checked,
  };
}

/* ------------------------------------------------------------------ */
/* Mensagens                                                            */
/* ------------------------------------------------------------------ */
function mostrarStatus(msg, erro = false) {
  const s = $('status');
  s.textContent = msg;
  s.classList.toggle('erro', erro);
  s.setAttribute('role', erro ? 'alert' : 'status');
}

/* ------------------------------------------------------------------ */
/* Desenho temporário (mouse) → primitiva                               */
/* ------------------------------------------------------------------ */
const r4 = (v) => Math.round(v * 10000) / 10000;

/** Constrói a primitiva (JSON) a partir dos pontos do desenho; `extra` é o ponto do mouse para pré-visualização. */
function primitivaDoDesenho(desenho, extra, final = false) {
  if (!desenho) return null;
  const estilo = lerEstilo();
  const op = lerOpcoes();
  const pts = extra ? [...desenho.pontos, extra] : desenho.pontos;
  if (desenho.tipo === 'reta' && pts.length >= 2) {
    return { tipo: 'reta', x1: r4(pts[0].x), y1: r4(pts[0].y), x2: r4(pts[1].x), y2: r4(pts[1].y), espessura: estilo.espessura, cor: estilo.cor };
  }
  if (desenho.tipo === 'circunferencia' && pts.length >= 2) {
    // raio em unidades do mundo: distância em pixels / min(L, A)
    const dx = (pts[1].x - pts[0].x) * op.largura, dy = (pts[1].y - pts[0].y) * op.altura;
    const r = Math.hypot(dx, dy) / Math.min(op.largura, op.altura);
    if (r <= 0) return null;
    return { tipo: 'circunferencia', cx: r4(pts[0].x), cy: r4(pts[0].y), r: Math.max(0.0001, r4(r)), preenchida: estilo.preenchido, espessura: estilo.espessura, cor: estilo.cor };
  }
  if (desenho.tipo === 'poligono') {
    if (pts.length < (final ? 3 : 2)) return null;
    if (pts.length === 2) {   // pré-visualização da 1ª aresta
      return { tipo: 'reta', x1: r4(pts[0].x), y1: r4(pts[0].y), x2: r4(pts[1].x), y2: r4(pts[1].y), espessura: estilo.espessura, cor: estilo.cor };
    }
    return {
      tipo: 'poligono',
      vertices: pts.map((p) => [r4(p.x), r4(p.y)]),
      preenchido: estilo.preenchido,
      contorno: estilo.contorno || !estilo.preenchido,
      espessura: estilo.espessura,
      cor: estilo.cor,
      corPreenchimento: estilo.corPreenchimento,
    };
  }
  return null;
}

/** Cena a renderizar = cena atual + primitiva em construção (se houver). */
function cenaParaRender() {
  const temp = primitivaDoDesenho(estado.desenho, estado.mouseMundo);
  if (!temp) return estado.cena;
  try {
    return { ...estado.cena, primitivas: [...estado.cena.primitivas, validarPrimitiva(temp)] };
  } catch {
    return estado.cena;
  }
}

/* ------------------------------------------------------------------ */
/* Renderização e exibição                                              */
/* ------------------------------------------------------------------ */

/** Exibe um framebuffer num canvas: SÓ putImageData (nenhuma primitiva de desenho do Canvas). */
function exibir(canvas, fb) {
  if (canvas.width !== fb.largura) canvas.width = fb.largura;
  if (canvas.height !== fb.altura) canvas.height = fb.altura;
  canvas.getContext('2d').putImageData(fb.toImageData(), 0, 0);
  aplicarZoom(canvas);
}

function aplicarZoom(canvas) {
  canvas.style.width = `${canvas.width * estado.zoom}px`;
  canvas.style.height = `${canvas.height * estado.zoom}px`;
}

function formatarMs(ms) {
  return ms < 10 ? ms.toFixed(2) : ms < 100 ? ms.toFixed(1) : ms.toFixed(0);
}

function renderizarAgora() {
  const op = lerOpcoes();
  const cena = cenaParaRender();
  if (estado.modo === 'unica') {
    const r = renderizarCena(cena, op);
    exibir($('canvas-unico'), r.framebuffer);
    $('info-unica').textContent =
      `${chaveTecnica(r.opcoes)} — ${r.opcoes.largura}×${r.opcoes.altura} px — ${formatarMs(r.tempoMs)} ms — ${r.descricaoAmostras} — ${cena.primitivas.length} primitivas`;
    estado.resultados = [{ chave: chaveTecnica(r.opcoes), titulo: 'unica', resultado: r, canvas: $('canvas-unico'), lupa: $('lupa-unica'), infoLupa: $('info-lupa-unica') }];
  } else {
    montarComparacao(op);
    for (const item of estado.resultados) {
      const r = renderizarCena(cena, item.opcoes);
      item.resultado = r;
      exibir(item.canvas, r.framebuffer);
      item.info.textContent = `${formatarMs(r.tempoMs)} ms · ${r.descricaoAmostras}`;
    }
  }
  if (estado.pixelLupa) atualizarLupas(estado.pixelLupa.x, estado.pixelLupa.y);
}

/* Agendamento: junta várias mudanças seguidas em uma só renderização. */
let agendado = false;
let renderPesadoPendente = null;
function agendarRender() {
  if (agendado) return;
  agendado = true;
  requestAnimationFrame(() => {
    agendado = false;
    const op = lerOpcoes();
    const pesado = op.largura * op.altura * (op.tecnica === 'ssaa' ? op.fator * op.fator : 4) * (estado.modo === 'comparacao' ? 4 : 1) > 8e6;
    if (pesado) {
      mostrarStatus('Renderizando…');
      clearTimeout(renderPesadoPendente);
      // deixa o navegador pintar a mensagem antes do trabalho pesado
      renderPesadoPendente = setTimeout(() => executarRender(), 30);
    } else {
      executarRender();
    }
  });
}

function executarRender() {
  try {
    renderizarAgora();
    if ($('status').textContent === 'Renderizando…') mostrarStatus('');
  } catch (e) {
    mostrarStatus(`Erro ao renderizar: ${e.message}`, true);
    console.error(e);
  }
}

/* ------------------------------------------------------------------ */
/* Modo comparação                                                      */
/* ------------------------------------------------------------------ */
let assinaturaComparacao = '';
function montarComparacao(op) {
  const configs = configuracoesComparacao(op);
  const assinatura = configs.map((c) => c.chave).join('|');
  if (assinatura === assinaturaComparacao && estado.resultados.length === 4) {
    configs.forEach((c, i) => Object.assign(estado.resultados[i], { opcoes: c.opcoes }));
    return;
  }
  assinaturaComparacao = assinatura;
  const grade = $('grade-comparacao');
  grade.replaceChildren();
  estado.resultados = configs.map((c) => {
    const canvas = el('canvas', { width: String(op.largura), height: String(op.altura) });
    const moldura = el('div', { class: 'moldura' }, canvas);
    const info = el('span', { class: 'info' });
    const lupa = el('canvas', { class: 'lupa', width: '168', height: '168' });
    const infoLupa = el('p', { class: 'info' });
    const fig = el('figure', {},
      moldura,
      el('figcaption', {}, el('strong', { text: c.titulo }), info),
      el('div', { class: 'lupa-linha' }, lupa, infoLupa));
    grade.append(fig);
    ligarEventosCanvas(canvas);
    moldura.addEventListener('scroll', () => sincronizarRolagem(moldura));
    return { ...c, canvas, moldura, info, lupa, infoLupa, resultado: null };
  });
}

/** Zoom sincronizado: rolar uma imagem rola as outras para a mesma posição. */
let sincronizando = false;
function sincronizarRolagem(origem) {
  if (sincronizando) return;
  sincronizando = true;
  for (const item of estado.resultados) {
    if (item.moldura && item.moldura !== origem) {
      item.moldura.scrollLeft = origem.scrollLeft;
      item.moldura.scrollTop = origem.scrollTop;
    }
  }
  sincronizando = false;
}

/* ------------------------------------------------------------------ */
/* Lupa (ampliação por vizinho mais próximo, feita pixel a pixel)       */
/* ------------------------------------------------------------------ */
const LUPA_RAIO = 10;          // mostra 21×21 pixels
const LUPA_ESCALA = 8;         // cada pixel vira 8×8

function desenharLupa(canvasLupa, fb, cx, cy) {
  const lado = (2 * LUPA_RAIO + 1) * LUPA_ESCALA;
  if (canvasLupa.width !== lado) { canvasLupa.width = lado; canvasLupa.height = lado; }
  const img = new ImageData(lado, lado);
  const d = img.data;
  for (let y = 0; y < lado; y++) {
    const py = cy - LUPA_RAIO + Math.floor(y / LUPA_ESCALA);
    for (let x = 0; x < lado; x++) {
      const px = cx - LUPA_RAIO + Math.floor(x / LUPA_ESCALA);
      const k = (y * lado + x) * 4;
      let r = 0.85, g = 0.85, b = 0.88;                       // fora da imagem: cinza
      if (px >= 0 && py >= 0 && px < fb.largura && py < fb.altura) [r, g, b] = fb.getPixel(px, py);
      // moldura vermelha no pixel central
      const borda = px === cx && py === cy && (x % LUPA_ESCALA === 0 || y % LUPA_ESCALA === 0 || x % LUPA_ESCALA === LUPA_ESCALA - 1 || y % LUPA_ESCALA === LUPA_ESCALA - 1);
      d[k] = borda ? 230 : Math.round(r * 255);
      d[k + 1] = borda ? 30 : Math.round(g * 255);
      d[k + 2] = borda ? 30 : Math.round(b * 255);
      d[k + 3] = 255;
    }
  }
  canvasLupa.getContext('2d').putImageData(img, 0, 0);
}

function atualizarLupas(px, py) {
  if (!$('chk-lupa').checked) return;
  for (const item of estado.resultados) {
    if (!item.resultado) continue;
    const fb = item.resultado.framebuffer;
    desenharLupa(item.lupa, fb, px, py);
    if (px >= 0 && py >= 0 && px < fb.largura && py < fb.altura) {
      const [r] = fb.getPixel(px, py);
      item.infoLupa.textContent = `pixel (${px}, ${py}) · intensidade ${r.toFixed(3)}`;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Eventos de mouse nos canvas                                          */
/* ------------------------------------------------------------------ */
function posicaoNoCanvas(canvas, ev) {
  const ret = canvas.getBoundingClientRect();
  const x = ((ev.clientX - ret.left) / ret.width) * canvas.width;
  const y = ((ev.clientY - ret.top) / ret.height) * canvas.height;
  return { x, y, mundo: { x: x / canvas.width, y: 1 - y / canvas.height } };
}

function ligarEventosCanvas(canvas) {
  canvas.addEventListener('mousemove', (ev) => {
    const p = posicaoNoCanvas(canvas, ev);
    estado.pixelLupa = { x: Math.floor(p.x), y: Math.floor(p.y) };
    atualizarLupas(estado.pixelLupa.x, estado.pixelLupa.y);
    if (estado.desenho && canvas === $('canvas-unico')) {
      estado.mouseMundo = p.mundo;
      agendarRender();
    }
  });
}

function aoClicarCanvasUnico(ev) {
  if (estado.ferramenta === 'nenhuma') return;
  const p = posicaoNoCanvas($('canvas-unico'), ev).mundo;
  if (!estado.desenho) {
    estado.desenho = { tipo: estado.ferramenta, pontos: [p] };
    mostrarStatus(estado.ferramenta === 'poligono' ? 'Clique para adicionar vértices; duplo-clique fecha o polígono (Esc cancela).' : 'Clique de novo para concluir (Esc cancela).');
    return;
  }
  estado.desenho.pontos.push(p);
  if (estado.desenho.tipo !== 'poligono') concluirDesenho();
  else agendarRender();
}

function aoDuploCliqueCanvasUnico() {
  if (!estado.desenho || estado.desenho.tipo !== 'poligono') return;
  // o duplo-clique também dispara 2 cliques: remove vértices repetidos no fim
  const pts = estado.desenho.pontos;
  while (pts.length >= 2) {
    const a = pts[pts.length - 1], b = pts[pts.length - 2];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 0.004) pts.pop();
    else break;
  }
  concluirDesenho();
}

function concluirDesenho() {
  const prim = primitivaDoDesenho(estado.desenho, null, true);
  estado.desenho = null;
  estado.mouseMundo = null;
  if (prim) adicionarPrimitiva(prim);
  else { mostrarStatus('Desenho cancelado (pontos insuficientes).'); agendarRender(); }
}

function cancelarDesenho() {
  if (!estado.desenho) return;
  estado.desenho = null;
  estado.mouseMundo = null;
  mostrarStatus('Desenho cancelado.');
  agendarRender();
}

/* ------------------------------------------------------------------ */
/* Edição da cena                                                       */
/* ------------------------------------------------------------------ */
function adicionarPrimitiva(prim) {
  try {
    if (estado.cena.primitivas.length >= LIMITES.maxPrimitivas) throw new Error(`limite de ${LIMITES.maxPrimitivas} primitivas atingido.`);
    estado.cena.primitivas.push(validarPrimitiva(prim, estado.cena.primitivas.length));
    mostrarStatus(`${rotuloTipo(prim.tipo)} adicionada.`);
    atualizarLista();
    agendarRender();
  } catch (e) {
    mostrarStatus(`Não foi possível adicionar: ${e.message}`, true);
  }
}

function rotuloTipo(t) {
  return { reta: 'Reta', circunferencia: 'Circunferência', poligono: 'Polígono' }[t] || t;
}

function descreverPrimitiva(p) {
  const f = (v) => Number(v).toFixed(2);
  if (p.tipo === 'reta') return `Reta (${f(p.x1)}, ${f(p.y1)}) → (${f(p.x2)}, ${f(p.y2)}), ${p.espessura} px`;
  if (p.tipo === 'circunferencia') return `${p.preenchida ? 'Disco' : 'Circunferência'} c=(${f(p.cx)}, ${f(p.cy)}) r=${f(p.r)}`;
  const modos = [p.preenchido && 'preenchido', p.contorno && 'contorno'].filter(Boolean).join(' + ');
  return `Polígono ${p.vertices.length} vértices (${modos})`;
}

function atualizarLista() {
  const lista = $('lista-primitivas');
  lista.replaceChildren();
  estado.cena.primitivas.forEach((p, i) => {
    const amostra = el('span', { class: 'amostra-cor' });
    amostra.style.background = p.tipo === 'poligono' && p.preenchido ? p.corPreenchimento : p.cor;
    const btn = el('button', { type: 'button', title: 'Remover', 'aria-label': `Remover primitiva ${i + 1}`, text: '×' });
    btn.addEventListener('click', () => {
      estado.cena.primitivas.splice(i, 1);
      atualizarLista();
      agendarRender();
    });
    lista.append(el('li', {}, el('span', {}, amostra, descreverPrimitiva(p)), btn));
  });
  $('qtd-primitivas').textContent = String(estado.cena.primitivas.length);
}

function numeroCampo(id) {
  const v = Number($(id).value);
  if (!Number.isFinite(v)) throw new Error(`valor inválido em "${id}".`);
  return v;
}

/** Lê "x,y; x,y; …" (ou um por linha) → [[x,y], ...] */
function lerVertices(texto) {
  const pares = String(texto).split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
  if (pares.length > LIMITES.maxVertices) throw new Error(`no máximo ${LIMITES.maxVertices} vértices.`);
  return pares.map((par, k) => {
    const nums = par.split(/[,\s]+/).filter(Boolean).map(Number);
    if (nums.length !== 2 || nums.some((n) => !Number.isFinite(n))) throw new Error(`vértice ${k + 1} inválido ("${par.slice(0, 20)}").`);
    return nums;
  });
}

/* ------------------------------------------------------------------ */
/* Arquivos: download, PNG, JSON                                        */
/* ------------------------------------------------------------------ */
function baixar(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function nomeArquivo(op, chave) {
  return `${sanitizarNome(estado.cena.nome).replace(/\s+/g, '-')}_${chave}_${op.largura}x${op.altura}.png`;
}

function canvasParaPNG(canvas, nome) {
  return new Promise((ok) => canvas.toBlob((b) => { if (b) baixar(b, nome); ok(); }, 'image/png'));
}

async function exportarPNG() {
  const op = lerOpcoes();
  if (estado.modo === 'unica') {
    await canvasParaPNG($('canvas-unico'), nomeArquivo(op, chaveTecnica(op)));
  } else {
    await exportarTodasComparacoes();
    return;
  }
  mostrarStatus('PNG exportado.');
}

/** Renderiza as 4 técnicas da comparação (mesma cena/resolução) e baixa um PNG de cada. */
async function exportarTodasComparacoes() {
  const op = lerOpcoes();
  mostrarStatus('Gerando PNGs da comparação…');
  await new Promise((r) => setTimeout(r, 20));
  for (const c of configuracoesComparacao(op)) {
    const r = renderizarCena(estado.cena, c.opcoes);
    const canvas = el('canvas', { width: String(op.largura), height: String(op.altura) });
    canvas.getContext('2d').putImageData(r.framebuffer.toImageData(), 0, 0);
    await canvasParaPNG(canvas, nomeArquivo(op, c.chave));
    await new Promise((res) => setTimeout(res, 250)); // navegadores limitam downloads simultâneos
  }
  mostrarStatus('4 PNGs exportados (Sem AA, SSAA, Área, Ponderada).');
}

function exportarJSON() {
  try {
    const texto = exportarCenaJSON(estado.cena);
    baixar(new Blob([texto], { type: 'application/json' }), `${sanitizarNome(estado.cena.nome).replace(/\s+/g, '-')}.json`);
    mostrarStatus('Cena exportada em JSON.');
  } catch (e) {
    mostrarStatus(`Erro ao exportar: ${e.message}`, true);
  }
}

async function importarJSON(arquivo) {
  if (!arquivo) return;
  try {
    if (arquivo.size > LIMITES.tamanhoMaximoJSON) throw new Error('arquivo grande demais (máx. 1 MB).');
    const cena = importarCenaJSON(await arquivo.text());
    estado.cena = cena;
    estado.desenho = null;
    atualizarLista();
    agendarRender();
    mostrarStatus(`Cena "${cena.nome}" importada (${cena.primitivas.length} primitivas).`);
  } catch (e) {
    mostrarStatus(`Importação recusada: ${e.message}`, true);
  } finally {
    $('arquivo-json').value = '';
  }
}

/* ------------------------------------------------------------------ */
/* Benchmark                                                            */
/* ------------------------------------------------------------------ */
async function rodarBenchmark() {
  $('btn-benchmark').disabled = true;
  $('btn-cancelar-benchmark').disabled = false;
  $('btn-csv').disabled = true;
  const prog = $('prog-benchmark');
  prog.hidden = false;
  prog.value = 0;
  estado.benchmarkCancelado = false;
  mostrarStatus('Benchmark em andamento… (a interface pode ficar lenta)');
  try {
    const linhas = await executarBenchmark(estado.cena, {
      nomeCena: estado.cena.nome,
      aoProgredir: (feito, total, rotulo) => {
        prog.value = feito / total;
        mostrarStatus(`Benchmark: ${feito}/${total} — ${rotulo}`);
      },
      cancelado: () => estado.benchmarkCancelado,
    });
    estado.ultimoBenchmark = linhas;
    mostrarTabelaBenchmark(linhas);
    $('btn-csv').disabled = linhas.length === 0;
    mostrarStatus(estado.benchmarkCancelado ? 'Benchmark cancelado (resultados parciais).' : 'Benchmark concluído.');
  } catch (e) {
    mostrarStatus(`Erro no benchmark: ${e.message}`, true);
  } finally {
    $('btn-benchmark').disabled = false;
    $('btn-cancelar-benchmark').disabled = true;
    prog.hidden = true;
  }
}

function mostrarTabelaBenchmark(linhas) {
  const resolucoes = [...new Set(linhas.map((l) => l.resolucao))];
  const configs = configuracoesBenchmark().map((c) => c.rotulo).filter((r) => linhas.some((l) => l.configuracao === r));
  const thead = el('thead', {}, el('tr', {},
    el('th', { text: 'Configuração' }),
    el('th', { text: 'Amostras/pixel' }),
    ...resolucoes.map((r) => el('th', { text: `${r}×${r} (ms)` }))));
  const tbody = el('tbody');
  for (const rotulo of configs) {
    const daConfig = linhas.filter((l) => l.configuracao === rotulo);
    const tr = el('tr', {}, el('th', { text: rotulo }), el('td', { text: String(daConfig[0]?.amostrasPorPixel ?? '') }));
    for (const r of resolucoes) {
      const l = daConfig.find((x) => x.resolucao === r);
      tr.append(el('td', { text: l ? `${formatarMs(l.mediaMs)} ± ${formatarMs(l.desvioMs)}` : '—' }));
    }
    tbody.append(tr);
  }
  $('tabela-benchmark').replaceChildren(thead, tbody);
  $('benchmark-cena').textContent = `— cena "${estado.cena.nome}", média de 5 execuções`;
  $('resultado-benchmark').hidden = false;
}

/* ------------------------------------------------------------------ */
/* Ligação dos controles                                                */
/* ------------------------------------------------------------------ */
function atualizarVisibilidade() {
  const tec = $('sel-tecnica').value;
  $('campos-ssaa').disabled = estado.modo === 'unica' && tec !== 'ssaa';
  $('sel-filtro').disabled = estado.modo === 'unica' && tec !== 'ponderada';
  $('vista-unica').hidden = estado.modo !== 'unica';
  $('vista-comparacao').hidden = estado.modo !== 'comparacao';
}

/**
 * Atalhos pela URL (útil na apresentação), ex.:
 *   index.html#cena=estresse&modo=comparacao&res=128&zoom=4&tecnica=ssaa&fator=8&padrao=rotacionada
 * Cada valor só é aceito se estiver numa lista branca (allowlist) ou for número válido.
 */
function aplicarParametrosDaURL() {
  const p = new URLSearchParams(location.hash.slice(1));
  const escolher = (id, valor) => {
    const sel = $(id);
    if (valor && [...sel.options].some((o) => o.value === valor)) sel.value = valor;
  };
  if (p.has('cena') && Object.hasOwn(CENAS_EXEMPLO, p.get('cena'))) {
    $('sel-cena').value = p.get('cena');
    estado.cena = CENAS_EXEMPLO[p.get('cena')].criar();
  }
  escolher('sel-tecnica', p.get('tecnica'));
  escolher('sel-fator', p.get('fator'));
  escolher('sel-padrao', p.get('padrao'));
  escolher('sel-filtro', p.get('filtro'));
  escolher('sel-reta', p.get('reta'));
  if (p.has('res')) {
    const v = limitarResolucao(p.get('res'));
    $('inp-largura').value = v;
    $('inp-altura').value = v;
  }
  if (p.has('zoom')) {
    const z = Math.min(16, Math.max(1, Math.round(Number(p.get('zoom'))) || 2));
    $('inp-zoom').value = z;
  }
  if (p.get('modo') === 'comparacao') {
    estado.modo = 'comparacao';
    document.querySelector('input[name="modo"][value="comparacao"]').checked = true;
  }
}

function iniciar() {
  // Cena de exemplo
  $('sel-cena').addEventListener('change', (e) => {
    const def = CENAS_EXEMPLO[e.target.value];
    if (!def) return;
    estado.cena = def.criar();
    estado.desenho = null;
    atualizarLista();
    agendarRender();
    mostrarStatus(`Cena "${def.titulo}" carregada.`);
  });
  $('btn-importar').addEventListener('click', () => $('arquivo-json').click());
  $('arquivo-json').addEventListener('change', (e) => importarJSON(e.target.files[0]));
  $('btn-exportar-json').addEventListener('click', exportarJSON);
  $('btn-limpar').addEventListener('click', () => {
    estado.cena = { versao: 1, nome: 'personalizada', primitivas: [] };
    atualizarLista();
    agendarRender();
    mostrarStatus('Cena vazia. Desenhe com o mouse ou adicione por coordenadas.');
  });

  // Resolução
  for (const id of ['inp-largura', 'inp-altura']) {
    $(id).addEventListener('change', (e) => { e.target.value = limitarResolucao(e.target.value); agendarRender(); });
  }
  for (const b of $('presets-resolucao').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      const v = limitarResolucao(b.dataset.res);
      $('inp-largura').value = v;
      $('inp-altura').value = v;
      agendarRender();
    });
  }

  // Técnica e parâmetros
  for (const id of ['sel-tecnica', 'sel-fator', 'sel-padrao', 'sel-reta', 'sel-filtro']) {
    $(id).addEventListener('change', () => { atualizarVisibilidade(); agendarRender(); });
  }

  // Visualização
  for (const r of document.querySelectorAll('input[name="modo"]')) {
    r.addEventListener('change', () => {
      estado.modo = document.querySelector('input[name="modo"]:checked').value;
      cancelarDesenho();
      atualizarVisibilidade();
      agendarRender();
    });
  }
  $('inp-zoom').addEventListener('input', (e) => {
    estado.zoom = Math.min(16, Math.max(1, Math.round(Number(e.target.value)) || 1));
    $('out-zoom').textContent = `${estado.zoom}×`;
    for (const item of estado.resultados) aplicarZoom(item.canvas);
  });

  // Desenho com mouse
  $('sel-ferramenta').addEventListener('change', (e) => {
    estado.ferramenta = e.target.value;
    cancelarDesenho();
  });
  const canvasUnico = $('canvas-unico');
  ligarEventosCanvas(canvasUnico);
  canvasUnico.addEventListener('click', aoClicarCanvasUnico);
  canvasUnico.addEventListener('dblclick', aoDuploCliqueCanvasUnico);
  canvasUnico.addEventListener('contextmenu', (e) => { if (estado.desenho) { e.preventDefault(); cancelarDesenho(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancelarDesenho(); });
  for (const id of ['inp-espessura', 'inp-cor', 'inp-cor-preench', 'chk-preenchido', 'chk-contorno']) {
    $(id).addEventListener('change', () => { if (estado.desenho) agendarRender(); });
  }

  // Editor por coordenadas
  $('btn-add-reta').addEventListener('click', () => {
    try {
      const s = lerEstilo();
      adicionarPrimitiva({ tipo: 'reta', x1: numeroCampo('r-x1'), y1: numeroCampo('r-y1'), x2: numeroCampo('r-x2'), y2: numeroCampo('r-y2'), espessura: s.espessura, cor: s.cor });
    } catch (e) { mostrarStatus(e.message, true); }
  });
  $('btn-add-circ').addEventListener('click', () => {
    try {
      const s = lerEstilo();
      adicionarPrimitiva({ tipo: 'circunferencia', cx: numeroCampo('c-cx'), cy: numeroCampo('c-cy'), r: numeroCampo('c-r'), preenchida: s.preenchido, espessura: s.espessura, cor: s.cor });
    } catch (e) { mostrarStatus(e.message, true); }
  });
  $('btn-add-poli').addEventListener('click', () => {
    try {
      const s = lerEstilo();
      adicionarPrimitiva({
        tipo: 'poligono', vertices: lerVertices($('p-vertices').value), preenchido: s.preenchido,
        contorno: s.contorno || !s.preenchido, espessura: s.espessura, cor: s.cor, corPreenchimento: s.corPreenchimento,
      });
    } catch (e) { mostrarStatus(e.message, true); }
  });

  // Exportação
  $('btn-png').addEventListener('click', exportarPNG);
  $('btn-png-todas').addEventListener('click', exportarTodasComparacoes);

  // Benchmark
  $('btn-benchmark').addEventListener('click', rodarBenchmark);
  $('btn-cancelar-benchmark').addEventListener('click', () => { estado.benchmarkCancelado = true; });
  $('btn-csv').addEventListener('click', () => {
    if (!estado.ultimoBenchmark) return;
    baixar(new Blob([linhasParaCSV(estado.ultimoBenchmark)], { type: 'text/csv' }), `benchmark_${sanitizarNome(estado.cena.nome).replace(/\s+/g, '-')}.csv`);
  });

  aplicarParametrosDaURL();
  window.addEventListener('hashchange', () => {
    aplicarParametrosDaURL();
    estado.zoom = Number($('inp-zoom').value) || 2;
    $('out-zoom').textContent = `${estado.zoom}×`;
    atualizarVisibilidade();
    atualizarLista();
    agendarRender();
  });
  estado.zoom = Number($('inp-zoom').value) || 2;
  $('out-zoom').textContent = `${estado.zoom}×`;
  $('info-lupa-unica').textContent = 'Passe o mouse sobre a imagem.';
  atualizarVisibilidade();
  atualizarLista();
  agendarRender();
}

iniciar();
