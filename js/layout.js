// Packs ID faces onto pages. Everything is in millimetres.

/**
 * @param {Array} items  [{ id, w, h, radius, faces: [face, face?], copies, pair: 'h'|'v' }]
 * @param {{paperW:number, paperH:number, margin:number, gap:number, align:string}} s
 * @returns {{pages: Array<{placements: Array}>, warnings: string[]}}
 */
export function layoutPages(items, s) {
  const usableW = s.paperW - 2 * s.margin;
  const usableH = s.paperH - 2 * s.margin;
  const warnings = [];

  // 1. Build units (one copy of one item = its faces grouped together)
  const units = [];
  for (const it of items) {
    const n = it.faces.length;
    let dir = it.pair;
    if (n === 2) {
      if (dir === 'h' && 2 * it.w + s.gap > usableW) dir = 'v';
      else if (dir === 'v' && 2 * it.h + s.gap > usableH) dir = 'h';
    }
    const W = n === 2 && dir === 'h' ? 2 * it.w + s.gap : it.w;
    const H = n === 2 && dir === 'v' ? 2 * it.h + s.gap : it.h;
    if (W > usableW + 0.01 || H > usableH + 0.01) {
      warnings.push(`"${it.label}" (${it.w.toFixed(1)} × ${it.h.toFixed(1)} mm) does not fit inside the printable area of the paper.`);
    }
    for (let c = 0; c < Math.max(1, it.copies | 0); c++) {
      const faces = it.faces.map((face, i) => ({
        face,
        item: it,
        dx: n === 2 && dir === 'h' ? i * (it.w + s.gap) : 0,
        dy: n === 2 && dir === 'v' ? i * (it.h + s.gap) : 0,
      }));
      units.push({ W, H, faces });
    }
  }

  // 2. Shelf packing, row by row
  const pages = [];
  let page = null;
  let x = 0;
  let y = 0;
  let rowH = 0;
  const newPage = () => {
    page = { placements: [], rows: [] };
    pages.push(page);
    x = 0; y = 0; rowH = 0;
  };
  newPage();
  for (const u of units) {
    if (x > 0 && x + u.W > usableW + 0.01) {
      y += rowH + s.gap;
      x = 0;
      rowH = 0;
    }
    if (y > 0 && y + u.H > usableH + 0.01) newPage();
    for (const f of u.faces) {
      page.placements.push({
        x: x + f.dx,
        y: y + f.dy,
        w: f.item.w,
        h: f.item.h,
        radius: f.item.radius,
        face: f.face,
        item: f.item,
      });
    }
    x += u.W + s.gap;
    rowH = Math.max(rowH, u.H);
  }

  // 3. Alignment within the printable area, then offset by the margin
  for (const p of pages) {
    if (!p.placements.length) continue;
    const maxX = Math.max(...p.placements.map((q) => q.x + q.w));
    const maxY = Math.max(...p.placements.map((q) => q.y + q.h));
    let ox = 0;
    let oy = 0;
    if (s.align === 'top-center' || s.align === 'center') ox = Math.max(0, (usableW - maxX) / 2);
    if (s.align === 'center') oy = Math.max(0, (usableH - maxY) / 2);
    for (const q of p.placements) {
      q.x += s.margin + ox;
      q.y += s.margin + oy;
    }
  }
  return { pages, warnings };
}
