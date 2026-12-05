import { PRESET_GROUPS, PRESETS, CUSTOM_ID, PAPERS, UNITS } from './presets.js';
import { layoutPages } from './layout.js';
import { warp, sharpen } from './warp.js';
import { openCropper, rotateCanvas, scaledCanvas, defaultQuad, releaseCanvas } from './cropper.js';
import { buildPdf } from './pdf.js';

const $ = (s, el = document) => el.querySelector(s);
const MAX_SOURCE_DIM = 3200; // downscale huge camera photos to keep memory sane
const OUTPUT_DPI = 400; // resolution of the processed card image
const PX_PER_MM_CSS = 96 / 25.4;

// ---------------------------------------------------------------- state

const DEFAULT_SETTINGS = {
  paper: 'a4', orient: 'portrait', paperW: 210, paperH: 297,
  margin: 10, gap: 6, align: 'top-left', cutlines: true, rounded: true,
  calibX: 100, calibY: 100, dpi: 300,
};

const state = {
  settings: { ...DEFAULT_SETTINGS, ...loadSettings() },
  items: [],
};
let uidCounter = 1;

function loadSettings() {
  try { return JSON.parse(localStorage.getItem('idprint.settings') || '{}'); } catch { return {}; }
}
function saveSettings() {
  localStorage.setItem('idprint.settings', JSON.stringify(state.settings));
}

function newItem(presetId = 'aadhaar') {
  const p = PRESETS[presetId] || PRESETS.aadhaar;
  return {
    uid: uidCounter++,
    preset: presetId,
    label: p.name,
    w: p.w, h: p.h, radius: p.radius,
    unit: 'mm',
    copies: 1,
    pair: 'h',
    hasBack: p.back,
    fill: !!p.photo,
    border: 0, // white border in mm (0 = none)
    borderMode: 'outside', // 'outside': photo keeps its size; 'inside': border is within the size
    front: null,
    back: null,
  };
}

function paperSize(orient = state.settings.orient) {
  const s = state.settings;
  let { w, h } = s.paper === 'custom' || !PAPERS[s.paper] ? { w: +s.paperW || 210, h: +s.paperH || 297 } : PAPERS[s.paper];
  if (orient === 'landscape') [w, h] = [h, w];
  return { w, h };
}

// ---------------------------------------------------------------- image handling

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      // Browsers apply EXIF orientation when drawing <img> elements.
      const k = Math.min(1, MAX_SOURCE_DIM / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ canvas: c, scale: k });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This file could not be opened as an image. Try a JPG or PNG.'));
    };
    img.src = url;
  });
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Flatten the cropped area of a face to the item's exact size and cache the result. */
async function processFace(item, face) {
  const outW = Math.max(16, Math.round((item.w / 25.4) * OUTPUT_DPI));
  const outH = Math.max(16, Math.round((item.h / 25.4) * OUTPUT_DPI));
  const rotated = rotateCanvas(face.source, face.rotation);
  if (!face.quad) face.quad = defaultQuad(rotated.width, rotated.height, item.w / item.h);
  const q = face.quad;
  const srcW = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  const srcH = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  // Effective print resolution, relative to the original file
  face.dpi = Math.round(Math.min(srcW / (item.w / 25.4), srcH / (item.h / 25.4)) / face.scale);

  // If the source is much larger than needed, pre-shrink it (better than bilinear aliasing).
  const shrink = Math.min(1, (1.5 * outW) / srcW, (1.5 * outH) / srcH);
  let src = rotated;
  let quad = q;
  if (shrink < 0.95) {
    const sc = scaledCanvas(rotated, Math.max(rotated.width, rotated.height) * shrink);
    src = sc.canvas;
    quad = q.map(([x, y]) => [x * sc.k, y * sc.k]);
  }
  const data = src.getContext('2d').getImageData(0, 0, src.width, src.height);
  if (src !== rotated) releaseCanvas(src);
  if (rotated !== face.source) releaseCanvas(rotated);
  const out = warp(data, quad, outW, outH, face.adj);
  sharpen(out, face.adj?.sharpness, 2);
  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  c.getContext('2d').putImageData(out, 0, 0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
  if (face.url) URL.revokeObjectURL(face.url);
  if (face.bitmap && face.bitmap !== c) releaseCanvas(face.bitmap);
  face.url = URL.createObjectURL(blob);
  face.bitmap = c;
}

async function setFaceFromFile(item, side, file) {
  try {
    const { canvas, scale } = await loadImageFile(file);
    const face = { source: canvas, scale, name: file.name || 'pasted image', rotation: 0, quad: null, adj: {} };
    const ok = await editFace(item, side, face, true);
    if (!ok) return freeFace(face);
    freeFace(item[side]);
    item[side] = face;
    renderItems();
    renderPreview();
  } catch (e) {
    toast(e.message || String(e));
  }
}

function freeFace(face) {
  if (!face) return;
  if (face.url) URL.revokeObjectURL(face.url);
  releaseCanvas(face.bitmap);
  releaseCanvas(face.source);
  face.url = null;
  face.bitmap = null;
}

async function editFace(item, side, face, isNew = false) {
  let res;
  try {
    res = await openCropper({
    source: face.source,
    rotation: face.rotation,
    quad: face.quad,
    adj: face.adj,
    aspect: item.w / item.h,
      title: `${item.label} – ${side === 'front' ? 'front' : 'back'}`,
    });
  } catch (e) {
    const dlg = document.querySelector('#cropper');
    if (dlg.open) dlg.close();
    toast('Could not open the editor: ' + (e.message || e) + '. Try a smaller image or reload the page.');
    return false;
  }
  if (!res) return false;
  Object.assign(face, res);
  try {
    await processFace(item, face);
  } catch (e) {
    toast('Could not straighten that shape – try moving the corners. ' + e.message);
    if (isNew) return false;
  }
  return true;
}

async function reprocessItem(item) {
  for (const side of ['front', 'back']) {
    const f = item[side];
    if (f) await processFace(item, f);
  }
}

// ---------------------------------------------------------------- items UI

function presetOptions(selected) {
  let html = '';
  for (const g of PRESET_GROUPS) {
    html += `<optgroup label="${g.label}">`;
    for (const p of g.presets) html += `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${p.name}</option>`;
    html += '</optgroup>';
  }
  html += `<optgroup label="Manual"><option value="${CUSTOM_ID}" ${selected === CUSTOM_ID ? 'selected' : ''}>Custom size…</option></optgroup>`;
  return html;
}

const fmt = (mm, unit) => +(mm / UNITS[unit].factor).toFixed(UNITS[unit].digits);

function faceSlot(item, side) {
  const f = item[side];
  const label = side === 'front' ? 'Front' : 'Back';
  const ratio = `${item.w} / ${item.h}`;
  if (!f) {
    return `<div class="slot empty" data-side="${side}" style="aspect-ratio:${ratio}">
      <label class="slot-drop">
        <input type="file" accept="image/*" data-act="file" data-side="${side}" hidden />
        <span class="slot-icon">＋</span>
        <span>${label} image</span>
        <small>tap to choose or drop here</small>
      </label>
    </div>`;
  }
  const low = f.dpi < 150;
  return `<div class="slot filled" data-side="${side}">
      <img src="${f.url}" alt="${label} – tap to edit" title="Tap to edit" data-act="edit" data-side="${side}" style="aspect-ratio:${ratio}" />
      <div class="slot-bar">
        <span class="slot-name">${label}${f.dpi ? ` · <span class="${low ? 'warn' : 'ok'}" title="Effective print resolution">${f.dpi} DPI</span>` : ''}</span>
        <span class="slot-btns">
          <button class="btn small" data-act="edit" data-side="${side}">✎ Edit</button>
          <label class="btn small">Replace<input type="file" accept="image/*" data-act="file" data-side="${side}" hidden /></label>
          <button class="btn small ghost" data-act="clear" data-side="${side}" aria-label="Remove image">✕</button>
        </span>
      </div>
      ${low ? '<p class="warn small">Low resolution – the print may look blurry.</p>' : ''}
    </div>`;
}

/** "Fits N" summary for items that fill the page, plus a tip if the other orientation fits more. */
function fillInfo(item, cur, alt) {
  if (!item.fill) return '';
  const n = cur.counts.get(item.uid) || 0;
  const m = alt.counts.get(item.uid) || 0;
  const what = item.hasBack ? 'sets' : 'copies';
  const pages = Math.max(1, item.copies);
  let html = `<p class="fill-info">▦ <b>${n}</b> ${what} ${pages > 1 ? `on ${pages} pages` : 'fit on the page'}`;
  if (m > n) {
    const o = state.settings.orient === 'portrait' ? 'landscape' : 'portrait';
    html += ` · <button class="linkish" data-act="orient" data-orient="${o}">${o[0].toUpperCase() + o.slice(1)} fits ${m} – switch</button>`;
  }
  if ((+state.settings.margin || 0) > 5 || (+state.settings.gap || 0) > 3) {
    html += ` · <button class="linkish" data-act="tight">Use small margins to fit more</button>`;
  }
  return html + '</p>';
}

function renderItems() {
  const wrap = $('#items');
  wrap.innerHTML = '';
  const anyFill = state.items.some((i) => i.fill);
  const cur = anyFill ? currentLayout() : null;
  const alt = anyFill ? currentLayout(state.settings.orient === 'portrait' ? 'landscape' : 'portrait') : null;
  state.items.forEach((item) => {
    const el = document.createElement('div');
    el.className = 'item';
    el.dataset.uid = item.uid;
    const u = UNITS[item.unit];
    el.innerHTML = `
      <div class="item-head">
        <select data-f="preset" aria-label="ID type">${presetOptions(item.preset)}</select>
        ${state.items.length > 1 ? `<button class="btn ghost small" data-act="remove" aria-label="Remove this ID">Remove</button>` : ''}
      </div>
      <div class="dims">
        <label>Width<input type="number" data-f="w" min="5" max="1000" step="${u.step}" value="${fmt(item.w, item.unit)}" /></label>
        <span class="x">×</span>
        <label>Height<input type="number" data-f="h" min="5" max="1000" step="${u.step}" value="${fmt(item.h, item.unit)}" /></label>
        <label>Unit<select data-f="unit">${Object.keys(UNITS).map((k) => `<option ${k === item.unit ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <button class="btn small" data-act="swap" title="Swap width and height (portrait / landscape card)">⇄</button>
      </div>
      <div class="slots ${item.hasBack ? 'two' : ''}">
        ${faceSlot(item, 'front')}
        ${item.hasBack ? faceSlot(item, 'back') : ''}
      </div>
      <div class="item-opts">
        <label class="check"><input type="checkbox" data-f="hasBack" ${item.hasBack ? 'checked' : ''} /> Print back side too</label>
        ${item.hasBack ? `<label>Back placed<select data-f="pair">
            <option value="h" ${item.pair === 'h' ? 'selected' : ''}>beside front</option>
            <option value="v" ${item.pair === 'v' ? 'selected' : ''}>below front</option>
          </select></label>` : ''}
        <label class="check"><input type="checkbox" data-f="fill" ${item.fill ? 'checked' : ''} /> Fill page (repeat in grid)</label>
        <label class="check"><input type="checkbox" data-f="hasBorder" ${item.border > 0 ? 'checked' : ''} /> White border</label>
        ${item.border > 0 ? `<label>Border (mm)<input type="number" data-f="border" min="0.5" max="20" step="0.5" value="${item.border}" /></label>
        <label class="wide">Border position<select data-f="borderMode">
            <option value="outside" ${item.borderMode === 'outside' ? 'selected' : ''}>Outside – photo stays ${fmt(item.w, item.unit)} × ${fmt(item.h, item.unit)} ${item.unit}</option>
            <option value="inside" ${item.borderMode === 'inside' ? 'selected' : ''}>Inside – total stays ${fmt(item.w, item.unit)} × ${fmt(item.h, item.unit)} ${item.unit}</option>
          </select></label>` : ''}
        <label>${item.fill ? 'Pages to fill' : 'Copies'}<input type="number" data-f="copies" min="1" max="100" step="1" value="${item.copies}" /></label>
      </div>
      ${fillInfo(item, cur, alt)}`;
    wrap.appendChild(el);
  });
}

function itemFromEvent(e) {
  const el = e.target.closest('.item');
  return el && state.items.find((i) => i.uid === +el.dataset.uid);
}

async function onItemChange(e) {
  const item = itemFromEvent(e);
  if (!item) return;
  const t = e.target;
  if (t.dataset.act === 'file') {
    if (t.files[0]) await setFaceFromFile(item, t.dataset.side, t.files[0]);
    return;
  }
  const f = t.dataset.f;
  if (!f) return;
  let resize = false;
  switch (f) {
    case 'preset': {
      item.preset = t.value;
      if (t.value === CUSTOM_ID) {
        item.label = 'Custom size';
      } else {
        const p = PRESETS[t.value];
        item.label = p.name;
        resize = item.w !== p.w || item.h !== p.h;
        item.w = p.w; item.h = p.h; item.radius = p.radius;
        item.hasBack = p.back;
        item.fill = !!p.photo;
      }
      break;
    }
    case 'w':
    case 'h': {
      const v = parseFloat(t.value);
      if (!(v > 0)) return renderItems();
      item[f] = Math.min(1000, Math.max(5, v * UNITS[item.unit].factor));
      item.preset = CUSTOM_ID;
      item.label = 'Custom size';
      item.radius = 0;
      resize = true;
      break;
    }
    case 'unit': item.unit = t.value; break;
    case 'hasBack': item.hasBack = t.checked; break;
    case 'pair': item.pair = t.value; break;
    case 'copies': item.copies = Math.min(100, Math.max(1, parseInt(t.value, 10) || 1)); break;
    case 'fill': item.fill = t.checked; item.copies = 1; break;
    case 'hasBorder': item.border = t.checked ? 2 : 0; break;
    case 'border': item.border = Math.min(20, Math.max(0, parseFloat(t.value) || 0)); break;
    case 'borderMode': item.borderMode = t.value; break;
  }
  if (resize) await reprocessItem(item);
  renderItems();
  renderPreview();
}

async function onItemClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn || btn.tagName === 'INPUT') return;
  const item = itemFromEvent(e);
  if (!item) return;
  const side = btn.dataset.side;
  try {
    switch (btn.dataset.act) {
      case 'remove':
        freeFace(item.front);
        freeFace(item.back);
        state.items = state.items.filter((i) => i !== item);
        break;
      case 'clear':
        freeFace(item[side]);
        item[side] = null;
        break;
      case 'edit':
        if (!item[side]) return;
        if (!(await editFace(item, side, item[side]))) return;
        break;
      case 'orient':
        state.settings.orient = btn.dataset.orient;
        saveSettings();
        $('#orient').value = state.settings.orient;
        break;
      case 'tight':
        state.settings.margin = 4;
        state.settings.gap = 2;
        saveSettings();
        $('#margin').value = 4;
        $('#gap').value = 2;
        break;
      case 'swap':
        [item.w, item.h] = [item.h, item.w];
        // the card's shape changed, so start from a fresh crop
        for (const s of ['front', 'back']) if (item[s]) item[s].quad = null;
        if (item.front || item.back) toast('Card turned. Use “Edit” to re-adjust the image if needed.');
        await reprocessItem(item);
        break;
      default:
        return;
    }
  } catch (err) {
    toast(err.message || String(err));
  }
  renderItems();
  renderPreview();
}

function setupDropAndPaste() {
  const wrap = $('#items');
  wrap.addEventListener('dragover', (e) => {
    const slot = e.target.closest('.slot');
    if (!slot) return;
    e.preventDefault();
    slot.classList.add('drag');
  });
  wrap.addEventListener('dragleave', (e) => e.target.closest('.slot')?.classList.remove('drag'));
  wrap.addEventListener('drop', (e) => {
    const slot = e.target.closest('.slot');
    if (!slot) return;
    e.preventDefault();
    slot.classList.remove('drag');
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
    const item = itemFromEvent(e);
    if (file && item) setFaceFromFile(item, slot.dataset.side, file);
  });
  document.addEventListener('paste', (e) => {
    if (document.querySelector('dialog[open]')) return;
    const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    for (const item of state.items) {
      if (!item.front) return setFaceFromFile(item, 'front', file);
      if (item.hasBack && !item.back) return setFaceFromFile(item, 'back', file);
    }
    const item = newItem('id1');
    state.items.push(item);
    renderItems();
    setFaceFromFile(item, 'front', file);
  });
}

// ---------------------------------------------------------------- layout & preview

function currentLayout(orient = state.settings.orient) {
  const s = state.settings;
  const { w, h } = paperSize(orient);
  const items = state.items.map((it) => {
    const b = Math.max(0, +it.border || 0);
    const grow = it.borderMode === 'outside' ? 2 * b : 0;
    return {
      ...it,
      w: it.w + grow, // cell size, including an outside border
      h: it.h + grow,
      inset: b,
      radius: s.rounded ? it.radius : 0,
      faces: it.hasBack ? [it.front, it.back] : [it.front],
    };
  });
  const res = layoutPages(items, { paperW: w, paperH: h, margin: +s.margin || 0, gap: +s.gap || 0, align: s.align });
  return { ...res, paper: { w, h } };
}

/** Build one sheet in real millimetres. `sx`/`sy` apply printer calibration. */
function buildSheet(page, paper, { preview = false, sx = 1, sy = 1 } = {}) {
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.style.width = `${paper.w}mm`;
  sheet.style.height = `${preview ? paper.h : paper.h - 0.2}mm`;
  for (const p of page.placements) {
    const box = document.createElement('div');
    box.className = 'card';
    Object.assign(box.style, {
      left: `${p.x * sx}mm`, top: `${p.y * sy}mm`,
      width: `${p.w * sx}mm`, height: `${p.h * sy}mm`,
      borderRadius: `${p.radius}mm`,
    });
    if (p.face?.url) {
      const img = document.createElement('img');
      img.src = p.face.url;
      img.alt = '';
      if (p.inset) {
        box.classList.add('bordered');
        Object.assign(img.style, {
          left: `${p.inset * sx}mm`, top: `${p.inset * sy}mm`,
          width: `${(p.w - 2 * p.inset) * sx}mm`, height: `${(p.h - 2 * p.inset) * sy}mm`,
        });
      }
      box.appendChild(img);
    } else if (preview) {
      box.classList.add('placeholder');
      box.textContent = 'No image yet';
    }
    sheet.appendChild(box);
    if (state.settings.cutlines) {
      const cut = document.createElement('div');
      cut.className = 'cut';
      const t = 0.2;
      Object.assign(cut.style, {
        left: `${p.x * sx - t / 2}mm`, top: `${p.y * sy - t / 2}mm`,
        width: `${p.w * sx + t}mm`, height: `${p.h * sy + t}mm`,
        borderRadius: `${p.radius}mm`, borderWidth: `${t}mm`,
      });
      sheet.appendChild(cut);
    }
  }
  return sheet;
}

function renderPreview() {
  const { pages, warnings, paper } = currentLayout();
  const box = $('#preview');
  box.innerHTML = '';
  const avail = Math.min(box.clientWidth - 8, 560);
  const scale = avail / (paper.w * PX_PER_MM_CSS);
  pages.forEach((page, i) => {
    const holder = document.createElement('div');
    holder.className = 'sheet-holder';
    holder.style.width = `${paper.w * PX_PER_MM_CSS * scale}px`;
    holder.style.height = `${paper.h * PX_PER_MM_CSS * scale}px`;
    const sheet = buildSheet(page, paper, { preview: true });
    sheet.style.transform = `scale(${scale})`;
    holder.appendChild(sheet);
    if (pages.length > 1) {
      const n = document.createElement('span');
      n.className = 'page-no';
      n.textContent = `Page ${i + 1}`;
      holder.appendChild(n);
    }
    box.appendChild(holder);
  });
  $('#page-count').textContent = `${pages.length} page${pages.length > 1 ? 's' : ''} · ${paper.w.toFixed(1)} × ${paper.h.toFixed(1)} mm`;
  const missing = state.items.some((it) => !it.front || (it.hasBack && !it.back));
  const w = [...warnings];
  if (missing) w.push('Add an image to every card slot – empty slots print as blank space.');
  $('#warnings').innerHTML = w.map((m) => `<p class="warning">${m}</p>`).join('');
}

// ---------------------------------------------------------------- printing

function setPageStyle(paper) {
  $('#page-style').textContent = `@page { size: ${paper.w}mm ${paper.h}mm; margin: 0; }`;
}

async function preparePrint(pagesBuilder) {
  const root = $('#print-root');
  root.innerHTML = '';
  const { sheets, paper } = pagesBuilder();
  setPageStyle(paper);
  sheets.forEach((s) => root.appendChild(s));
  await Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
}

function cardSheets() {
  const { pages, paper } = currentLayout();
  const s = state.settings;
  const sx = (+s.calibX || 100) / 100;
  const sy = (+s.calibY || 100) / 100;
  return { sheets: pages.map((p) => buildSheet(p, paper, { sx, sy })), paper };
}

async function doPrint() {
  if (!state.items.some((i) => i.front || i.back)) return toast('Add at least one image first.');
  await preparePrint(cardSheets);
  window.print();
}

function calibrationSheets() {
  const paper = paperSize();
  const s = state.settings;
  const sx = (+s.calibX || 100) / 100;
  const sy = (+s.calibY || 100) / 100;
  const sheet = document.createElement('div');
  sheet.className = 'sheet calib';
  sheet.style.width = `${paper.w}mm`;
  sheet.style.height = `${paper.h - 0.2}mm`;
  let html = `<div class="calib-title" style="left:20mm;top:12mm">PrintMyId – calibration test page. Print at 100% / Actual size, then measure the lines.</div>`;
  html += `<div class="calib-h" style="left:20mm;top:30mm;width:${100 * sx}mm"></div>`;
  for (let i = 0; i <= 10; i++) html += `<div class="tick-v" style="left:${20 + i * 10 * sx}mm;top:${i % 5 ? 27 : 25}mm;height:${i % 5 ? 3 : 5}mm"></div><div class="tick-lab" style="left:${18 + i * 10 * sx}mm;top:22mm">${i * 10}</div>`;
  html += `<div class="calib-label" style="left:20mm;top:33mm">Horizontal: should be exactly 100 mm</div>`;
  html += `<div class="calib-vline" style="left:30mm;top:${50}mm;height:${100 * sy}mm"></div>`;
  for (let i = 0; i <= 10; i++) html += `<div class="tick-h" style="top:${50 + i * 10 * sy}mm;left:${i % 5 ? 27 : 25}mm;width:${i % 5 ? 3 : 5}mm"></div>`;
  html += `<div class="calib-label" style="left:34mm;top:95mm">Vertical:<br>should be exactly<br>100 mm</div>`;
  html += `<div class="calib-card" style="left:80mm;top:60mm;width:${85.6 * sx}mm;height:${53.98 * sy}mm">A credit/debit card should fit this box exactly<br>(85.6 × 54 mm)</div>`;
  sheet.innerHTML = html;
  return { sheets: [sheet], paper };
}

window.addEventListener('beforeprint', () => {
  // Ctrl+P / browser menu: make sure there is something sensible to print.
  if (!$('#print-root').children.length) {
    const { sheets, paper } = cardSheets();
    setPageStyle(paper);
    sheets.forEach((s) => $('#print-root').appendChild(s));
  }
});
window.addEventListener('afterprint', () => { $('#print-root').innerHTML = ''; });

// ---------------------------------------------------------------- PDF / PNG export

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderPageCanvas(page, paper, dpi) {
  const k = dpi / 25.4; // px per mm
  const c = document.createElement('canvas');
  c.width = Math.round(paper.w * k);
  c.height = Math.round(paper.h * k);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  for (const p of page.placements) {
    const [x, y, w, h, r] = [p.x * k, p.y * k, p.w * k, p.h * k, p.radius * k];
    if (p.face?.bitmap) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      ctx.clip();
      if (p.inset) {
        // white frame, photo scaled to cover the inner area (centred)
        ctx.fillStyle = '#fff';
        ctx.fillRect(x, y, w, h);
        const bmp = p.face.bitmap;
        const [ix, iy, iw, ih] = [x + p.inset * k, y + p.inset * k, w - 2 * p.inset * k, h - 2 * p.inset * k];
        if (iw > 0 && ih > 0) {
          const ab = iw / ih;
          let sw = bmp.width;
          let sh = bmp.height;
          if (sw / sh > ab) sw = sh * ab; else sh = sw / ab;
          ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, ix, iy, iw, ih);
        }
      } else {
        ctx.drawImage(p.face.bitmap, x, y, w, h);
      }
      ctx.restore();
    }
    if (state.settings.cutlines) {
      ctx.save();
      ctx.strokeStyle = '#8a8a8a';
      ctx.lineWidth = Math.max(1, 0.2 * k);
      ctx.setLineDash([1.5 * k, 1 * k]);
      roundRectPath(ctx, x, y, w, h, r);
      ctx.stroke();
      ctx.restore();
    }
  }
  return c;
}

const canvasToBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));

async function makePdfBlob() {
  const { pages, paper } = currentLayout();
  const dpi = +state.settings.dpi || 300;
  const out = [];
  for (const page of pages) {
    const c = renderPageCanvas(page, paper, dpi);
    const blob = await canvasToBlob(c, 'image/jpeg', 0.92);
    out.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), pxW: c.width, pxH: c.height });
  }
  return buildPdf(out, paper.w, paper.h);
}

function fileBase() {
  const names = [...new Set(state.items.map((i) => (PRESETS[i.preset]?.id || 'custom')))];
  return `printmyid-${names.join('-')}`;
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function withBusy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Working…';
  try { await fn(); } catch (e) { toast(e.message || String(e)); } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

function hasImages() {
  if (state.items.some((i) => i.front || i.back)) return true;
  toast('Add at least one image first.');
  return false;
}

// ---------------------------------------------------------------- settings UI

function bindSettings() {
  const s = state.settings;
  const paperSel = $('#paper');
  paperSel.innerHTML = Object.entries(PAPERS).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join('');
  const fields = {
    paper: paperSel, orient: $('#orient'), paperW: $('#paper-w'), paperH: $('#paper-h'),
    margin: $('#margin'), gap: $('#gap'), align: $('#align'), cutlines: $('#cutlines'),
    rounded: $('#rounded'), calibX: $('#calib-x'), calibY: $('#calib-y'), dpi: $('#dpi'),
  };
  const sync = () => {
    for (const [k, el] of Object.entries(fields)) {
      if (el.type === 'checkbox') el.checked = !!s[k];
      else el.value = s[k];
    }
    $('#custom-paper').hidden = s.paper !== 'custom';
  };
  sync();
  for (const [k, el] of Object.entries(fields)) {
    el.addEventListener('change', () => {
      if (el.type === 'checkbox') s[k] = el.checked;
      else if (el.type === 'number') {
        const v = parseFloat(el.value);
        s[k] = Number.isFinite(v) ? v : DEFAULT_SETTINGS[k];
      } else s[k] = el.value;
      if (k === 'paper' && s.paper === 'custom' && !(s.paperW > 0)) { s.paperW = 210; s.paperH = 297; }
      saveSettings();
      sync();
      renderItems();
      renderPreview();
    });
  }
  $('#calib-apply').addEventListener('click', () => {
    const mx = parseFloat($('#meas-x').value);
    const my = parseFloat($('#meas-y').value);
    if (!(mx > 0) && !(my > 0)) return toast('Enter the length you measured for at least one line.');
    if (mx > 0) s.calibX = +((s.calibX * 100) / mx).toFixed(2);
    if (my > 0) s.calibY = +((s.calibY * 100) / my).toFixed(2);
    $('#meas-x').value = '';
    $('#meas-y').value = '';
    saveSettings();
    sync();
    toast(`Calibration set to ${s.calibX}% × ${s.calibY}%. Print the test page again to verify.`);
  });
  $('#calib-reset').addEventListener('click', () => {
    s.calibX = 100; s.calibY = 100;
    saveSettings(); sync();
  });
  $('#calib-print').addEventListener('click', async () => {
    await preparePrint(calibrationSheets);
    window.print();
  });
}

// ---------------------------------------------------------------- misc

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4500);
}

function setupInstall() {
  let deferred;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    $('#install-btn').hidden = false;
  });
  $('#install-btn').addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    $('#install-btn').hidden = true;
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

function init() {
  state.items.push(newItem('aadhaar'));
  bindSettings();
  renderItems();
  renderPreview();
  setupDropAndPaste();
  setupInstall();

  $('#items').addEventListener('change', onItemChange);
  $('#items').addEventListener('click', onItemClick);
  $('#add-item').addEventListener('click', () => {
    state.items.push(newItem('pan'));
    renderItems();
    renderPreview();
  });
  $('#print-btn').addEventListener('click', doPrint);
  $('#pdf-btn').addEventListener('click', (e) => hasImages() && withBusy(e.currentTarget, async () => {
    download(await makePdfBlob(), `${fileBase()}.pdf`);
  }));
  $('#png-btn').addEventListener('click', (e) => hasImages() && withBusy(e.currentTarget, async () => {
    const { pages, paper } = currentLayout();
    const dpi = +state.settings.dpi || 300;
    for (let i = 0; i < pages.length; i++) {
      const blob = await canvasToBlob(renderPageCanvas(pages[i], paper, dpi), 'image/png');
      download(blob, `${fileBase()}${pages.length > 1 ? `-page${i + 1}` : ''}.png`);
    }
  }));
  const shareBtn = $('#share-btn');
  if (navigator.canShare && navigator.canShare({ files: [new File([''], 'a.pdf', { type: 'application/pdf' })] })) {
    shareBtn.hidden = false;
    shareBtn.addEventListener('click', (e) => hasImages() && withBusy(e.currentTarget, async () => {
      const file = new File([await makePdfBlob()], `${fileBase()}.pdf`, { type: 'application/pdf' });
      try { await navigator.share({ files: [file], title: 'PrintMyId' }); } catch (err) {
        if (err.name !== 'AbortError') throw err;
      }
    }));
  }
  $('#help-btn').addEventListener('click', () => $('#help').showModal());
  $('#help-close').addEventListener('click', () => $('#help').close());
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(renderPreview, 150); });
}

init();
