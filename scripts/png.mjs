/**
 * png.mjs — Encoder PNG mínimo (somente Node, sem dependências).
 *
 * Estrutura de um PNG:
 *   assinatura (8 bytes) + chunks [comprimento(4) | tipo(4) | dados | CRC32(4)]
 *   IHDR: largura, altura, profundidade 8, tipo de cor 2 (RGB)
 *   IDAT: linhas da imagem, cada uma precedida do byte de filtro 0 (nenhum),
 *         comprimidas com zlib/deflate (módulo nativo do Node)
 *   IEND: fim do arquivo
 */
import { deflateSync } from 'node:zlib';

const TABELA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABELA_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(tipo, dados) {
  const comp = Buffer.alloc(4);
  comp.writeUInt32BE(dados.length);
  const tipoDados = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tipoDados));
  return Buffer.concat([comp, tipoDados, crc]);
}

/**
 * Codifica uma imagem RGBA 8 bits (Uint8Array/Uint8ClampedArray) em PNG RGB.
 * @returns {Buffer}
 */
export function codificarPNG(rgba, largura, altura) {
  const linha = largura * 3 + 1;
  const bruto = Buffer.alloc(linha * altura);
  for (let y = 0; y < altura; y++) {
    bruto[y * linha] = 0; // filtro "None"
    for (let x = 0; x < largura; x++) {
      const s = (y * largura + x) * 4, d = y * linha + 1 + x * 3;
      bruto[d] = rgba[s];
      bruto[d + 1] = rgba[s + 1];
      bruto[d + 2] = rgba[s + 2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8;   // bits por canal
  ihdr[9] = 2;   // RGB
  ihdr[10] = 0;  // compressão deflate
  ihdr[11] = 0;  // filtro padrão
  ihdr[12] = 0;  // sem entrelaçamento
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(bruto, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
