// Packs ID faces onto pages. Everything is in millimetres.

const MAX_PER_PAGE = 2000; // safety cap for tiny custom sizes

/**
 * @param {Array} items  [{ uid, label, w, h, radius, faces: [face, face?], copies, pair: 'h'|'v', fill: boolean }]
 *   When `fill` is true the item is repeated in a grid until the page is full,
 *   and `copies` means "number of pages to fill".
 * @param {{paperW:number, paperH:number, margin:number, gap:number, align:string}} s
 * @returns {{pages: Array<{placements: Array}>, warnings: string[], counts: Map<any, number>}}
 */
export function layoutPages(items, s) {
  const usableW = s.paperW - 2 * s.margin;
  const usableH = s.paperH - 2 * s.margin;
  const warnings = [];
  const counts = new Map(); // item uid -> copies placed

  const pages = [];
  let page;
  let x = 0;
  let y = 0;
  let rowH = 0;
  const newPage = () => {
    page = { placements: [] };
    pages.push(page);
    x = 0; y = 0; rowH = 0;
  };
  newPage();

  /** Place one unit. Returns false (and changes nothing) if it would need a new page and that's not allowed. */
  const place = (u, allowNewPage) => {
    let nx = x;
    let ny = y;
    let nRowH = rowH;
    if (nx > 0 && nx + u.W > usableW + 0.01) {
      ny = y + rowH + s.gap;
      nx = 0;
      nRowH = 0;
    }
    if (ny > 0 && ny + u.H > usableH + 0.01) {
      if (!allowNewPage) return false;
      newPage();
      nx = 0; ny = 0; nRowH = 0;
    }
    for (const f of u.faces) {
      page.placements.push({
        x: nx + f.dx, y: ny + f.dy, w: u.item.w, h: u.item.h,
        radius: u.item.radius, inset: u.item.inset || 0, face: f.face, item: u.item,
      });
    }
    x = nx + u.W + s.gap;
    y = ny;
    rowH = Math.max(nRowH, u.H);
    counts.set(u.item.uid, (counts.get(u.item.uid) || 0) + 1);
    return true;
  };

  // Fixed-count items first, so "fill" items can use whatever space is left over.
  const ordered = [...items.filter((i) => !i.fill), ...items.filter((i) => i.fill)];
  for (const it of ordered) {
    const n = it.faces.length;
    let dir = it.pair;
    if (n === 2) {
      if (dir === 'h' && 2 * it.w + s.gap > usableW) dir = 'v';
      else if (dir === 'v' && 2 * it.h + s.gap > usableH) dir = 'h';
    }
    const W = n === 2 && dir === 'h' ? 2 * it.w + s.gap : it.w;
    const H = n === 2 && dir === 'v' ? 2 * it.h + s.gap : it.h;
    const tooBig = W > usableW + 0.01 || H > usableH + 0.01;
    if (tooBig) {
      warnings.push(`"${it.label}" (${it.w.toFixed(1)} × ${it.h.toFixed(1)} mm) does not fit inside the printable area of the paper.`);
    }
    const unit = {
      W, H, item: it,
      faces: it.faces.map((face, i) => ({
        face,
        dx: n === 2 && dir === 'h' ? i * (it.w + s.gap) : 0,
        dy: n === 2 && dir === 'v' ? i * (it.h + s.gap) : 0,
      })),
    };
    const reps = Math.max(1, it.copies | 0);

    if (!it.fill || tooBig) {
      for (let c = 0; c < reps; c++) place(unit, true);
      continue;
    }
    for (let pg = 0; pg < reps; pg++) {
      // Fill the space left on the current page first; later pages start fresh.
      if (pg > 0 || !place(unit, false)) {
        if (page.placements.length) newPage();
        place(unit, true);
      }
      let guard = 0;
      while (guard++ < MAX_PER_PAGE && place(unit, false));
    }
  }

  // Alignment within the printable area, then offset by the margin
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
  return { pages, warnings, counts };
}
