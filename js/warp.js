// Perspective correction: maps an arbitrary quadrilateral in a source image
// onto a rectangle of the requested pixel size, with bilinear sampling and
// optional brightness / contrast / grayscale adjustments.

function solve(A, b) {
  // Gaussian elimination with partial pivoting. A is n x n, b is n.
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let max = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[max][i])) max = r;
    [A[i], A[max]] = [A[max], A[i]];
    [b[i], b[max]] = [b[max], b[i]];
    const p = A[i][i];
    if (Math.abs(p) < 1e-12) throw new Error('Degenerate crop shape');
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / p;
      if (!f) continue;
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
    x[i] = s / A[i][i];
  }
  return x;
}

/** Homography H such that H * (u, v, 1) ~ (x, y, 1) for each from[i] -> to[i]. */
export function homography(from, to) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = from[i];
    const [x, y] = to[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }
  const h = solve(A, b);
  return [...h, 1];
}

/**
 * @param {ImageData} src      source pixels
 * @param {number[][]} quad    4 points [TL, TR, BR, BL] in source pixel coords
 * @param {number} W,H         output size in px
 * @param {{brightness:number, contrast:number, gray:boolean}} adj
 * @returns {ImageData}
 */
export function warp(src, quad, W, H, adj = {}) {
  const dst = new ImageData(W, H);
  const d = dst.data;
  const s = src.data;
  const sw = src.width;
  const sh = src.height;
  const h = homography(
    [[0, 0], [W, 0], [W, H], [0, H]],
    quad
  );
  const bright = (adj.brightness ?? 0) * 2.55; // -100..100 -> -255..255
  const con = adj.contrast ?? 0; // -100..100
  const cf = (259 * (con * 2.55 + 255)) / (255 * (259 - con * 2.55));
  const gray = !!adj.gray;
  const needAdj = bright !== 0 || con !== 0 || gray;

  let o = 0;
  for (let y = 0; y < H; y++) {
    const vy = y + 0.5;
    for (let x = 0; x < W; x++) {
      const ux = x + 0.5;
      const den = h[6] * ux + h[7] * vy + 1;
      let sx = (h[0] * ux + h[1] * vy + h[2]) / den - 0.5;
      let sy = (h[3] * ux + h[4] * vy + h[5]) / den - 0.5;
      if (sx < 0) sx = 0; else if (sx > sw - 1) sx = sw - 1;
      if (sy < 0) sy = 0; else if (sy > sh - 1) sy = sh - 1;
      const x0 = sx | 0;
      const y0 = sy | 0;
      const x1 = x0 + 1 < sw ? x0 + 1 : x0;
      const y1 = y0 + 1 < sh ? y0 + 1 : y0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      let r = s[i00] * w00 + s[i10] * w10 + s[i01] * w01 + s[i11] * w11;
      let g = s[i00 + 1] * w00 + s[i10 + 1] * w10 + s[i01 + 1] * w01 + s[i11 + 1] * w11;
      let bl = s[i00 + 2] * w00 + s[i10 + 2] * w10 + s[i01 + 2] * w01 + s[i11 + 2] * w11;
      if (needAdj) {
        if (gray) r = g = bl = 0.299 * r + 0.587 * g + 0.114 * bl;
        r = cf * (r - 128) + 128 + bright;
        g = cf * (g - 128) + 128 + bright;
        bl = cf * (bl - 128) + 128 + bright;
      }
      d[o] = r; // Uint8ClampedArray clamps for us
      d[o + 1] = g;
      d[o + 2] = bl;
      d[o + 3] = 255;
      o += 4;
    }
  }
  return dst;
}

/**
 * Unsharp mask: out = img + k * (img - blur(img)). Works in place.
 * @param {ImageData} img
 * @param {number} amount  0..100
 * @param {number} radius  blur radius in px (box blur, run twice ~ gaussian)
 */
export function sharpen(img, amount, radius = 2) {
  if (!amount || amount <= 0) return img;
  const { width: w, height: h, data: d } = img;
  const r = Math.max(1, Math.round(radius));
  const n = w * h;
  let a = new Float32Array(n * 3);
  let b = new Float32Array(n * 3);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    a[i * 3] = d[j]; a[i * 3 + 1] = d[j + 1]; a[i * 3 + 2] = d[j + 2];
  }
  const orig = a.slice();
  const norm = 1 / (2 * r + 1);
  const pass = (src, dst, horizontal) => {
    const len = horizontal ? w : h;
    const lines = horizontal ? h : w;
    for (let l = 0; l < lines; l++) {
      for (let c = 0; c < 3; c++) {
        const idx = (p) => (horizontal ? l * w + p : p * w + l) * 3 + c;
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += src[idx(Math.min(len - 1, Math.max(0, k)))];
        for (let p = 0; p < len; p++) {
          dst[idx(p)] = sum * norm;
          sum += src[idx(Math.min(len - 1, p + r + 1))] - src[idx(Math.max(0, p - r))];
        }
      }
    }
  };
  // two box-blur rounds (horizontal + vertical each) approximate a gaussian
  pass(a, b, true); pass(b, a, false);
  pass(a, b, true); pass(b, a, false);
  const k = (amount / 100) * 2.5;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    d[j] = orig[i * 3] + k * (orig[i * 3] - a[i * 3]);
    d[j + 1] = orig[i * 3 + 1] + k * (orig[i * 3 + 1] - a[i * 3 + 1]);
    d[j + 2] = orig[i * 3 + 2] + k * (orig[i * 3 + 2] - a[i * 3 + 2]);
  }
  b = null; a = null;
  return img;
}
