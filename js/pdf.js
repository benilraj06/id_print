// Minimal PDF writer: one full-page JPEG per page, at exact physical size.

const enc = new TextEncoder();
const MM_TO_PT = 72 / 25.4;

/**
 * @param {Array<{jpeg: Uint8Array, pxW:number, pxH:number}>} pages
 * @param {number} wMm, hMm  page size in millimetres
 * @returns {Blob}
 */
export function buildPdf(pages, wMm, hMm) {
  const W = (wMm * MM_TO_PT).toFixed(3);
  const H = (hMm * MM_TO_PT).toFixed(3);
  const chunks = [];
  const offsets = [];
  let pos = 0;
  const push = (data) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    pos += bytes.length;
  };
  const obj = (num, body) => {
    offsets[num] = pos;
    push(`${num} 0 obj\n`);
    for (const part of [].concat(body)) push(part);
    push('\nendobj\n');
  };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length;
  // object numbering: 1 catalog, 2 pages, then for each page k: page, image, content
  const pageObj = (k) => 3 + k * 3;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, k) => `${pageObj(k)} 0 R`).join(' ')}] >>`);
  pages.forEach((p, k) => {
    const po = pageObj(k);
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(po, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${po + 1} 0 R >> >> /Contents ${po + 2} 0 R >>`);
    obj(po + 1, [
      `<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      p.jpeg,
      '\nendstream',
    ]);
    obj(po + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const total = 3 + n * 3;
  const xref = pos;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
