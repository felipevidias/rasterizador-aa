/**
 * gerar-pdf.mjs — Converte a documentação Markdown em PDF (com capa), sem dependências.
 *
 * Uso:   node scripts/gerar-pdf.mjs
 * Saída: docs/documento-tecnico.pdf e docs/manual-de-uso.pdf
 *
 * Como funciona:
 *  1. Um conversor Markdown → HTML mínimo (só os recursos usados nos nossos
 *     documentos: títulos, parágrafos, listas, tabelas, código, imagens, links,
 *     citações e linhas horizontais) gera um HTML com capa e CSS de impressão.
 *  2. O Edge/Chrome em modo headless imprime esse HTML em PDF (--print-to-pdf).
 *     Defina a variável NAVEGADOR para usar outro executável.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = join(RAIZ, 'docs');

const CAPA = {
  instituicao: 'Pontifícia Universidade Católica de Minas Gerais — PUC Minas',
  curso: 'Bacharelado em Ciência da Computação',
  disciplina: 'Computação Gráfica',
  trabalho: 'TP2 — Rasterizador 2D com Antialiasing',
  autores: ['Felipe Vilhena Dias', 'Iago Fereguetti Ribeiro'],
  data: '10/12/2026',
};

const DOCUMENTOS = [
  { md: 'documento-tecnico.md', pdf: 'documento-tecnico.pdf', titulo: 'Documento Técnico' },
  { md: 'manual-de-uso.md', pdf: 'manual-de-uso.pdf', titulo: 'Manual de Uso' },
];

/* ------------------------------------------------------------------ */
/* Markdown → HTML (mínimo)                                            */
/* ------------------------------------------------------------------ */
const escapar = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Formatação inline: `código`, imagens, links, **negrito**, *itálico*. */
function inline(texto, baseDir) {
  const codigos = [];
  let s = escapar(texto).replace(/`([^`]+)`/g, (_, c) => `\u0000${codigos.push(c) - 1}\u0000`);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
    const url = /^[a-z]+:/i.test(src) ? src : pathToFileURL(resolve(baseDir, src.replace(/&amp;/g, '&'))).href;
    return `<figure><img src="${url}" alt="${alt}"><figcaption>${alt}</figcaption></figure>`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => {
    // links para outros .md viram texto (no PDF não há navegação entre arquivos)
    return /\.md(#.*)?$/.test(href) ? `<em>${t}</em>` : `<a href="${href}">${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\s](?:[^*]*?[^*\s])?)\*(?![*\w])/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codigos[i]}</code>`);
}

function tabela(linhas, baseDir) {
  const celulas = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const cab = celulas(linhas[0]);
  const alin = celulas(linhas[1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : 'left'));
  const th = cab.map((c, i) => `<th style="text-align:${alin[i]}">${inline(c, baseDir)}</th>`).join('');
  const corpo = linhas.slice(2).map((l) => `<tr>${celulas(l).map((c, i) => `<td style="text-align:${alin[i]}">${inline(c, baseDir)}</td>`).join('')}</tr>`).join('\n');
  return `<table><thead><tr>${th}</tr></thead><tbody>${corpo}</tbody></table>`;
}

/** Listas (com aninhamento por indentação). */
function lista(linhas, baseDir) {
  const itens = linhas.map((l) => {
    const m = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(l);
    return { nivel: m[1].length, ordenada: /\d/.test(m[2]), texto: m[3] };
  });
  let i = 0;
  const montar = (nivel) => {
    const tag = itens[i].ordenada ? 'ol' : 'ul';
    let html = `<${tag}>`;
    while (i < itens.length && itens[i].nivel >= nivel) {
      if (itens[i].nivel > nivel) { html = html.replace(/<\/li>$/, '') + montar(itens[i].nivel) + '</li>'; continue; }
      html += `<li>${inline(itens[i].texto, baseDir)}</li>`;
      i++;
    }
    return html + `</${tag}>`;
  };
  let html = '';
  while (i < itens.length) html += montar(itens[i].nivel);
  return html;
}

export function markdownParaHTML(md, baseDir) {
  const L = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const ehLista = (l) => /^\s*([-*]|\d+\.)\s+/.test(l);
  while (i < L.length) {
    const l = L[i];
    if (/^```/.test(l)) {
      const bloco = [];
      for (i++; i < L.length && !/^```/.test(L[i]); i++) bloco.push(L[i]);
      i++;
      out.push(`<pre><code>${escapar(bloco.join('\n'))}</code></pre>`);
    } else if (/^#{1,6}\s/.test(l)) {
      const n = /^#+/.exec(l)[0].length;
      out.push(`<h${n}>${inline(l.slice(n).trim(), baseDir)}</h${n}>`);
      i++;
    } else if (/^\s*(---|\*\*\*)\s*$/.test(l)) {
      out.push('<hr>');
      i++;
    } else if (/^\s*\|/.test(l)) {
      const bloco = [];
      while (i < L.length && /^\s*\|/.test(L[i])) bloco.push(L[i++]);
      out.push(tabela(bloco, baseDir));
    } else if (/^>\s?/.test(l)) {
      const bloco = [];
      while (i < L.length && /^>\s?/.test(L[i])) bloco.push(L[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${inline(bloco.join(' '), baseDir)}</blockquote>`);
    } else if (ehLista(l)) {
      const bloco = [];
      while (i < L.length && ehLista(L[i])) bloco.push(L[i++]);
      out.push(lista(bloco, baseDir));
    } else if (l.trim() === '') {
      i++;
    } else {
      const bloco = [];
      while (i < L.length && L[i].trim() !== '' && !/^(#{1,6}\s|```|\s*\||>)/.test(L[i]) && !ehLista(L[i])) bloco.push(L[i++]);
      const html = inline(bloco.join('\n'), baseDir).replace(/\n/g, '<br>');
      // imagem sozinha no parágrafo: não envolver em <p>
      out.push(/^<figure>.*<\/figure>$/.test(html) ? html : `<p>${html}</p>`);
    }
  }
  return out.join('\n');
}

/* ------------------------------------------------------------------ */
/* Página HTML com capa e CSS de impressão                              */
/* ------------------------------------------------------------------ */
const CSS = `
@page { size: A4; margin: 22mm 20mm 20mm 20mm;
  @bottom-center { content: counter(page); font: 9pt "Segoe UI", sans-serif; color: #666; } }
@page :first { margin: 0; @bottom-center { content: none; } }
* { box-sizing: border-box; }
body { font: 10.5pt/1.5 "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #1f2328; margin: 0; }
.capa { height: 297mm; display: flex; flex-direction: column; justify-content: space-between; align-items: center;
  text-align: center; padding: 30mm 22mm 26mm; page-break-after: always; break-after: page; }
.capa .inst { font-size: 13pt; font-weight: 600; letter-spacing: .02em; }
.capa .curso { font-size: 11.5pt; color: #444; margin-top: 3mm; }
.capa .disc { font-size: 11.5pt; color: #444; }
.capa .meio .trab { font-size: 22pt; font-weight: 700; color: #111; line-height: 1.25; }
.capa .meio .doc { font-size: 15pt; color: #1d4ed8; margin-top: 6mm; }
.capa .meio .barra { width: 60mm; height: 1.2mm; background: #1d4ed8; margin: 10mm auto 0; }
.capa .autores { font-size: 12.5pt; line-height: 1.8; }
.capa .autores .rot { font-size: 10pt; color: #666; text-transform: uppercase; letter-spacing: .08em; }
.capa .data { font-size: 11pt; color: #444; margin-top: 10mm; }
main { padding: 0; }
h1 { font-size: 19pt; margin: 0 0 4mm; padding-bottom: 2mm; border-bottom: 2px solid #1d4ed8; }
h2 { font-size: 14.5pt; margin: 7mm 0 2.5mm; color: #111; page-break-after: avoid; break-after: avoid; }
h3 { font-size: 12pt; margin: 5mm 0 2mm; color: #1d4ed8; page-break-after: avoid; break-after: avoid; }
p { margin: 0 0 2.6mm; text-align: justify; hyphens: auto; }
p:has(+ table), p:has(+ pre), p:has(+ figure) { page-break-after: avoid; break-after: avoid; }
ul, ol { margin: 0 0 2.6mm; padding-left: 6mm; }
li { margin: .6mm 0; }
code { font: 9pt Consolas, "Cascadia Mono", monospace; background: #f3f4f6; padding: .2mm 1mm; border-radius: 1mm; }
pre { background: #f6f8fa; border: 1px solid #d8dee4; border-radius: 1.5mm; padding: 3mm 4mm; overflow: hidden;
  white-space: pre-wrap; page-break-inside: avoid; break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 8.8pt; line-height: 1.45; }
table { border-collapse: collapse; margin: 2mm 0 4mm; font-size: 9.3pt; page-break-inside: avoid; break-inside: avoid; }
th, td { border: 1px solid #d0d7de; padding: 1.3mm 2.6mm; vertical-align: top; }
thead th { background: #eef2ff; }
tbody tr:nth-child(even) td { background: #fafbfc; }
figure { margin: 3mm 0 5mm; text-align: center; page-break-inside: avoid; break-inside: avoid; }
figure img { max-width: 100%; max-height: 120mm; border: 1px solid #d0d7de; image-rendering: pixelated; }
figcaption { font-size: 8.8pt; color: #57606a; margin-top: 1.2mm; font-style: italic; }
blockquote { margin: 2mm 0 4mm; padding: 2mm 4mm; border-left: 1.2mm solid #1d4ed8; background: #f5f8ff; color: #333; }
hr { border: 0; border-top: 1px solid #d0d7de; margin: 5mm 0; }
a { color: #1d4ed8; text-decoration: none; }
`;

function paginaHTML(tituloDoc, corpo) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapar(CAPA.trabalho)} — ${escapar(tituloDoc)}</title>
<style>${CSS}</style></head><body>
<section class="capa">
  <div><div class="inst">${escapar(CAPA.instituicao)}</div><div class="curso">${escapar(CAPA.curso)}</div><div class="disc">${escapar(CAPA.disciplina)}</div></div>
  <div class="meio"><div class="trab">${escapar(CAPA.trabalho)}</div><div class="doc">${escapar(tituloDoc)}</div><div class="barra"></div></div>
  <div><div class="autores"><div class="rot">Integrantes</div>${CAPA.autores.map((a) => `<div>${escapar(a)}</div>`).join('')}</div>
  <div class="data">${escapar(CAPA.data)}</div></div>
</section>
<main>${corpo}</main></body></html>`;
}

/** Remove o bloco de identificação do início do .md (vai para a capa): tudo antes do primeiro "---". */
function semCabecalho(md) {
  const m = /^#[^\n]*\n[\s\S]*?\n---\s*\n/.exec(md);
  return m && m[0].length < 600 ? md.slice(m[0].length) : md.replace(/^#[^\n]*\n/, '');
}

/* ------------------------------------------------------------------ */
/* Impressão com o navegador headless                                   */
/* ------------------------------------------------------------------ */
function acharNavegador() {
  const candidatos = [
    process.env.NAVEGADOR,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter(Boolean);
  const achado = candidatos.find((c) => existsSync(c));
  if (!achado) throw new Error('Nenhum Edge/Chrome encontrado. Defina a variável NAVEGADOR com o caminho do executável.');
  return achado;
}

const navegador = acharNavegador();
const temp = mkdtempSync(join(tmpdir(), 'rasterizador-pdf-'));
try {
  for (const d of DOCUMENTOS) {
    const md = readFileSync(join(DOCS, d.md), 'utf8');
    const html = paginaHTML(d.titulo, markdownParaHTML(semCabecalho(md), DOCS));
    const arqHTML = join(temp, d.md.replace(/\.md$/, '.html'));
    writeFileSync(arqHTML, html);
    const saida = join(DOCS, d.pdf);
    execFileSync(navegador, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--allow-file-access-from-files',
      `--user-data-dir=${join(temp, 'perfil')}`, '--no-pdf-header-footer', '--virtual-time-budget=8000',
      `--print-to-pdf=${saida}`, pathToFileURL(arqHTML).href,
    ], { stdio: 'ignore', timeout: 120000 });
    if (!existsSync(saida)) throw new Error(`Falha ao gerar ${d.pdf}`);
    console.log(`✔ ${join('docs', d.pdf)}`);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
