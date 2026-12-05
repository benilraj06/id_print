// Full-screen crop / perspective editor. Lets the user drag the four corners
// of the card in the photo; the result is flattened to the exact card shape.

import { warp, sharpen } from './warp.js';

/** Free a canvas' pixel memory right away (important on iOS Safari, which caps total canvas memory). */
export function releaseCanvas(c) {
  if (c && c.width) { c.width = 0; c.height = 0; }
}

export function rotateCanvas(src, rotation) {
  if (!rotation) return src;
  const c = document.createElement('canvas');
  const swap = rotation % 180 !== 0;
  c.width = swap ? src.height : src.width;
  c.height = swap ? src.width : src.height;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

export function scaledCanvas(src, maxDim) {
  const k = Math.min(1, maxDim / Math.max(src.width, src.height));
  if (k === 1) return { canvas: src, k };
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * k));
  c.height = Math.max(1, Math.round(src.height * k));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return { canvas: c, k };
}

/** Sensible starting crop: whole image if its shape is close to the card, else a centred box. */
export function defaultQuad(w, h, aspect) {
  const imgAspect = w / h;
  if (Math.abs(imgAspect / aspect - 1) < 0.1) return [[0, 0], [w, 0], [w, h], [0, h]];
  let qw = w * 0.9;
  let qh = qw / aspect;
  if (qh > h * 0.9) { qh = h * 0.9; qw = qh * aspect; }
  const x = (w - qw) / 2;
  const y = (h - qh) / 2;
  return [[x, y], [x + qw, y], [x + qw, y + qh], [x, y + qh]];
}

const $ = (sel) => document.querySelector(sel);

/**
 * @param {{source: HTMLCanvasElement, rotation:number, quad:number[][]|null, adj:object, aspect:number, title:string}} opts
 * @returns {Promise<{rotation:number, quad:number[][], adj:object}|null>}
 */
export function openCropper(opts) {
  return new Promise((resolve) => {
    const dlg = $('#cropper');
    const canvas = $('#crop-canvas');
    const prev = $('#crop-preview');
    const ctx = canvas.getContext('2d');
    const pctx = prev.getContext('2d');
    const rectToggle = $('#crop-rect');
    const bright = $('#crop-brightness');
    const contrast = $('#crop-contrast');
    const gray = $('#crop-gray');
    const sharp = $('#crop-sharpness');
    const stage = canvas.parentElement;
    $('#crop-title').textContent = opts.title || 'Adjust crop';

    let rotation = opts.rotation || 0;
    let rotated = rotateCanvas(opts.source, rotation);
    let small = scaledCanvas(rotated, 1400);
    let smallData = small.canvas.getContext('2d').getImageData(0, 0, small.canvas.width, small.canvas.height);
    let quad = (opts.quad || defaultQuad(rotated.width, rotated.height, opts.aspect)).map((p) => [...p]);
    bright.value = opts.adj?.brightness ?? 0;
    contrast.value = opts.adj?.contrast ?? 0;
    gray.checked = !!opts.adj?.gray;
    sharp.value = opts.adj?.sharpness ?? 0;
    const showValues = () => {
      for (const el of [bright, contrast, sharp]) {
        const out = document.querySelector(`output[for="${el.id}"]`);
        if (out) out.textContent = (el === sharp || +el.value <= 0 ? '' : '+') + el.value;
      }
    };
    showValues();
    rectToggle.checked = isAxisRect(quad);

    let view = { k: 1, ox: 0, oy: 0 };
    let drag = null; // { kind: 'corner'|'move', idx, start, startQuad }
    let raf = 0;

    function isAxisRect(q) {
      const e = 0.5;
      return Math.abs(q[0][1] - q[1][1]) < e && Math.abs(q[2][1] - q[3][1]) < e &&
        Math.abs(q[0][0] - q[3][0]) < e && Math.abs(q[1][0] - q[2][0]) < e;
    }

    function resize() {
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      const pad = 24 * dpr;
      const k = Math.min((canvas.width - 2 * pad) / rotated.width, (canvas.height - 2 * pad) / rotated.height);
      view = { k, ox: (canvas.width - rotated.width * k) / 2, oy: (canvas.height - rotated.height * k) / 2, dpr };
      schedule();
    }

    const toView = ([x, y]) => [view.ox + x * view.k, view.oy + y * view.k];
    const toImg = ([x, y]) => [(x - view.ox) / view.k, (y - view.oy) / view.k];
    const clamp = ([x, y]) => [Math.min(rotated.width, Math.max(0, x)), Math.min(rotated.height, Math.max(0, y))];

    function schedule() {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; draw(); drawPreview(); });
    }

    function draw() {
      const { dpr } = view;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#1b1d22';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(small.canvas, view.ox, view.oy, rotated.width * view.k, rotated.height * view.k);
      const v = quad.map(toView);
      // dim outside the crop
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, canvas.height);
      ctx.moveTo(...v[0]); ctx.lineTo(...v[1]); ctx.lineTo(...v[2]); ctx.lineTo(...v[3]); ctx.closePath();
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fill('evenodd');
      // outline
      ctx.beginPath();
      ctx.moveTo(...v[0]); ctx.lineTo(...v[1]); ctx.lineTo(...v[2]); ctx.lineTo(...v[3]); ctx.closePath();
      ctx.lineWidth = 2 * dpr;
      ctx.strokeStyle = '#4f9cff';
      ctx.stroke();
      // top edge marker so the user knows which way is "up" on the card
      ctx.beginPath();
      ctx.moveTo(...v[0]); ctx.lineTo(...v[1]);
      ctx.lineWidth = 4 * dpr;
      ctx.strokeStyle = '#ffb547';
      ctx.stroke();
      // handles
      v.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(p[0], p[1], (drag && drag.idx === i ? 12 : 9) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(79,156,255,0.35)';
        ctx.fill();
        ctx.lineWidth = 2 * dpr;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      });
      if (drag && drag.kind === 'corner') drawLoupe(quad[drag.idx], v[drag.idx]);
    }

    function drawLoupe(imgPt, viewPt) {
      const { dpr } = view;
      const size = 140 * dpr;
      const zoom = 3; // relative to current view
      const left = viewPt[0] < canvas.width / 2;
      const lx = left ? canvas.width - size - 12 * dpr : 12 * dpr;
      const ly = 12 * dpr;
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx + size / 2, ly + size / 2, size / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#000';
      ctx.fillRect(lx, ly, size, size);
      const k = view.k * zoom;
      const sx = imgPt[0] - size / 2 / k;
      const sy = imgPt[1] - size / 2 / k;
      ctx.translate(lx, ly);
      ctx.scale(k, k);
      ctx.translate(-sx, -sy);
      // draw from the full-res source for crisp detail
      ctx.drawImage(rotated, 0, 0);
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.arc(lx + size / 2, ly + size / 2, size / 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ff4f6d';
      ctx.beginPath();
      ctx.moveTo(lx + size / 2 - 10 * dpr, ly + size / 2); ctx.lineTo(lx + size / 2 + 10 * dpr, ly + size / 2);
      ctx.moveTo(lx + size / 2, ly + size / 2 - 10 * dpr); ctx.lineTo(lx + size / 2, ly + size / 2 + 10 * dpr);
      ctx.stroke();
      ctx.restore();
    }

    function drawPreview() {
      const PW = 320;
      const PH = Math.round(PW / opts.aspect);
      prev.width = PW;
      prev.height = PH;
      try {
        const q = quad.map(([x, y]) => [x * small.k, y * small.k]);
        const adj = readAdj();
        const out = warp(smallData, q, PW, PH, adj);
        // preview is smaller than the final image, so use a proportionally smaller radius
        sharpen(out, adj.sharpness, 1);
        pctx.putImageData(out, 0, 0);
      } catch {
        pctx.fillStyle = '#eee';
        pctx.fillRect(0, 0, PW, PH);
      }
    }

    function readAdj() {
      return { brightness: +bright.value, contrast: +contrast.value, gray: gray.checked, sharpness: +sharp.value };
    }

    function pointerPos(e) {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * view.dpr, (e.clientY - r.top) * view.dpr];
    }

    function inside(pt, poly) {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    }

    function onDown(e) {
      const p = pointerPos(e);
      const v = quad.map(toView);
      const hit = 28 * view.dpr;
      let best = -1;
      let bestD = Infinity;
      v.forEach((q, i) => {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < hit && d < bestD) { best = i; bestD = d; }
      });
      if (best >= 0) drag = { kind: 'corner', idx: best, offset: [v[best][0] - p[0], v[best][1] - p[1]] };
      else if (inside(p, v)) drag = { kind: 'move', start: toImg(p), startQuad: quad.map((q) => [...q]) };
      else return;
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      schedule();
    }

    function onMove(e) {
      if (!drag) return;
      const p = pointerPos(e);
      if (drag.kind === 'move') {
        const cur = toImg(p);
        let dx = cur[0] - drag.start[0];
        let dy = cur[1] - drag.start[1];
        const xs = drag.startQuad.map((q) => q[0]);
        const ys = drag.startQuad.map((q) => q[1]);
        dx = Math.min(rotated.width - Math.max(...xs), Math.max(-Math.min(...xs), dx));
        dy = Math.min(rotated.height - Math.max(...ys), Math.max(-Math.min(...ys), dy));
        quad = drag.startQuad.map(([x, y]) => [x + dx, y + dy]);
      } else {
        const pt = clamp(toImg([p[0] + drag.offset[0], p[1] + drag.offset[1]]));
        if (rectToggle.checked) {
          const opp = quad[(drag.idx + 2) % 4];
          let w = Math.abs(pt[0] - opp[0]);
          let h = Math.abs(pt[1] - opp[1]);
          const a = opts.aspect;
          if (w / h > a) h = w / a; else w = h * a;
          const sxn = drag.idx === 0 || drag.idx === 3 ? -1 : 1; // corner is left of opposite?
          const syn = drag.idx === 0 || drag.idx === 1 ? -1 : 1;
          let x = opp[0] + sxn * w;
          let y = opp[1] + syn * h;
          // keep inside the image while preserving the aspect ratio
          const maxW = sxn < 0 ? opp[0] : rotated.width - opp[0];
          const maxH = syn < 0 ? opp[1] : rotated.height - opp[1];
          const f = Math.min(1, maxW / w, maxH / h);
          w *= f; h *= f;
          x = opp[0] + sxn * w;
          y = opp[1] + syn * h;
          const L = Math.min(x, opp[0]);
          const R = Math.max(x, opp[0]);
          const T = Math.min(y, opp[1]);
          const B = Math.max(y, opp[1]);
          if (w > 4 && h > 4) quad = [[L, T], [R, T], [R, B], [L, B]];
        } else {
          quad[drag.idx] = pt;
        }
      }
      schedule();
    }

    function onUp() {
      drag = null;
      schedule();
    }

    function rotate(delta) {
      const oldW = rotated.width;
      const oldH = rotated.height;
      rotation = (rotation + delta + 360) % 360;
      freeWorkCanvases();
      rotated = rotateCanvas(opts.source, rotation);
      small = scaledCanvas(rotated, 1400);
      smallData = small.canvas.getContext('2d').getImageData(0, 0, small.canvas.width, small.canvas.height);
      // Rotate the crop with the picture, so the output rotates as well.
      if (delta === 90) {
        quad = [quad[3], quad[0], quad[1], quad[2]].map(([x, y]) => [oldH - y, x]);
      } else {
        quad = [quad[1], quad[2], quad[3], quad[0]].map(([x, y]) => [y, oldW - x]);
      }
      resize();
    }

    function makeRect() {
      rectToggle.checked = true;
      quad = defaultQuad(rotated.width, rotated.height, opts.aspect);
      if (Math.abs(rotated.width / rotated.height / opts.aspect - 1) >= 0.1) {
        // fit the largest box of the card's shape
        let w = rotated.width;
        let h = w / opts.aspect;
        if (h > rotated.height) { h = rotated.height; w = h * opts.aspect; }
        const x = (rotated.width - w) / 2;
        const y = (rotated.height - h) / 2;
        quad = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
      }
      schedule();
    }

    function wholeImage() {
      rectToggle.checked = false;
      quad = [[0, 0], [rotated.width, 0], [rotated.width, rotated.height], [0, rotated.height]];
      schedule();
    }

    const handlers = [
      [canvas, 'pointerdown', onDown],
      [canvas, 'pointermove', onMove],
      [canvas, 'pointerup', onUp],
      [canvas, 'pointercancel', onUp],
      [window, 'resize', resize],
      [$('#crop-rot-l'), 'click', () => rotate(-90)],
      [$('#crop-rot-r'), 'click', () => rotate(90)],
      [$('#crop-fit'), 'click', makeRect],
      [$('#crop-whole'), 'click', wholeImage],
      [bright, 'input', onAdj],
      [contrast, 'input', onAdj],
      [sharp, 'input', onAdj],
      [gray, 'change', onAdj],
      [$('#crop-reset-adj'), 'click', () => {
        bright.value = 0; contrast.value = 0; sharp.value = 0; gray.checked = false; onAdj();
      }],
      [$('#crop-ok'), 'click', () => finish({ rotation, quad, adj: readAdj() })],
      [$('#crop-cancel'), 'click', () => finish(null)],
      [dlg, 'cancel', (e) => { e.preventDefault(); finish(null); }],
    ];
    handlers.forEach(([el, ev, fn]) => el.addEventListener(ev, fn));

    function onAdj() { showValues(); schedule(); }

    function freeWorkCanvases() {
      if (small.canvas !== rotated) releaseCanvas(small.canvas);
      if (rotated !== opts.source) releaseCanvas(rotated);
      smallData = null;
    }

    const ro = new ResizeObserver(resize);

    function finish(result) {
      handlers.forEach(([el, ev, fn]) => el.removeEventListener(ev, fn));
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      freeWorkCanvases();
      if (dlg.open) dlg.close();
      resolve(result);
    }

    try {
      dlg.showModal();
    } catch {
      dlg.setAttribute('open', '');
    }
    ro.observe(stage);
    requestAnimationFrame(resize);
  });
}
