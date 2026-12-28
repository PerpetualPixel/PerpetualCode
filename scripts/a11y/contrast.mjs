// Text contrast measured from pixels: the page is drawn once with its text made transparent, and each run of text's colour is
// compared with the pixels really behind it (so gradients, translucent layers and images all count). WCAG 1.4.3: 4.5:1, or 3:1
// for large text (24px, or 18.66px bold). Gradient-filled text is listed apart, measured against its own gradient's ends.
import { launch, context, walk, need } from './harness.mjs';
const { PNG } = need('pngjs');
const view = process.argv[2] ?? 'desktop';
const collect = () => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[,/ ]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const runs = [];
  const sx = window.scrollX, sy = window.scrollY;
  const keyOf = (el) => { const own = el.tagName.toLowerCase() + [...el.classList].slice(0, 2).map((c) => '.' + c).join(''); const p = el.parentElement; const par = p ? (p.id ? '#' + p.id : p.tagName.toLowerCase() + [...p.classList].slice(0, 1).map((c) => '.' + c).join('')) : ''; return `${par} > ${own}`; };
  const visible = (el) => { if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { if (e.tagName === 'DETAILS' && !e.open && !el.closest('summary')) return false; } return true; };
  const vw = window.innerWidth, vh = window.innerHeight;
  // Covered by something else (an open sheet, a sticky bar): what is drawn at the run's middle is neither it nor its kin.
  const covered = (el, r) => { const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; if (cx < 0 || cy < 0 || cx >= vw || cy >= vh) return false; const top = document.elementFromPoint(cx, cy); return Boolean(top) && !(top === el || el.contains(top) || top.contains(el)); };
  const clipOf = (el) => { let box = { l: -1e9, t: -1e9, r: 1e9, b: 1e9 }; for (let e = el.parentElement; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const r = e.getBoundingClientRect(); box = { l: Math.max(box.l, r.left), t: Math.max(box.t, r.top), r: Math.min(box.r, r.right), b: Math.min(box.b, r.bottom) }; } } return box; };
  const push = (el, rects, colour, text, kind) => {
    const cs = getComputedStyle(el); const c = parse(colour); if (!c) return;
    let op = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    const size = parseFloat(cs.fontSize); const bold = Number(cs.fontWeight) >= 700;
    let grad = null; for (let e = el; e && e.nodeType === 1 && !grad; e = e.parentElement) { const s = getComputedStyle(e); if ((s.webkitBackgroundClip === 'text' || s.backgroundClip === 'text') && s.backgroundImage.includes('gradient')) grad = [...s.backgroundImage.matchAll(/rgba?\([^)]+\)/g)].map((m) => parse(m[0])); }
    const fill = kind === 'svg' ? c : (parse(cs.webkitTextFillColor ?? '') ?? c);
    const clip = clipOf(el);
    for (const r of rects) { if (covered(el, r)) continue; const l = Math.max(r.left, clip.l), t = Math.max(r.top, clip.t), rr = Math.min(r.right, clip.r), b = Math.min(r.bottom, clip.b); if (rr - l < 2 || b - t < 2) continue; runs.push({ x: l + sx, y: t + sy, w: rr - l, h: b - t, c: [fill[0], fill[1], fill[2], fill[3] * op], size, bold, key: keyOf(el), text: text.slice(0, 40), kind, grad: fill[3] === 0 ? grad : null, off: Boolean(el.closest('[disabled], [aria-disabled="true"]')) }); }
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent.replace(/\s+/g, ' ').trim(); if (!text) continue;
    const el = n.parentElement; if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION'].includes(el.tagName) || !visible(el)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    const svgText = el instanceof SVGElement; const cs0 = getComputedStyle(el);
    push(el, [...range.getClientRects()], svgText ? cs0.fill : cs0.color, text, svgText ? 'svg' : 'text');
  }
  for (const el of document.querySelectorAll('input[placeholder], textarea[placeholder]')) { if (el.value || !visible(el) || el.type === 'hidden') continue; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const pl = parseFloat(cs.paddingLeft) || 0; const h = Math.min(r.height, parseFloat(cs.fontSize) * 1.3); push(el, [{ left: r.left + pl, right: r.left + pl + Math.min(r.width - 2 * pl, el.placeholder.length * parseFloat(cs.fontSize) * 0.5), top: r.top + (r.height - h) / 2, bottom: r.top + (r.height + h) / 2 }], getComputedStyle(el, '::placeholder').color, el.placeholder, 'placeholder'); }
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]), select, textarea')) { if (!el.value || !visible(el)) continue; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const pl = parseFloat(cs.paddingLeft) || 0; const h = Math.min(r.height, parseFloat(cs.fontSize) * 1.3); push(el, [{ left: r.left + pl, right: r.left + pl + Math.min(r.width - 2 * pl, 60), top: r.top + (r.height - h) / 2, bottom: r.top + (r.height + h) / 2 }], cs.color, String(el.value), 'value'); }
  return runs;
};
const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const found = new Map(); const grads = new Map();
const browser = await launch(); const ctx = await context(browser, view);
const only = process.argv[3] ? (label) => label.toLowerCase().includes(process.argv[3].toLowerCase()) : null;
await walk(ctx, async (page, label) => {
  const runs = await page.evaluate(collect);
  const style = await page.addStyleTag({ content: '*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; animation-play-state: paused !important; transition: none !important; } ::placeholder { color: transparent !important; } svg text, svg tspan { fill: transparent !important; stroke: transparent !important; }' });
  await page.waitForTimeout(150);
  const png = PNG.sync.read(await page.screenshot({ fullPage: true, scale: 'css' }));
  await style.evaluate((n) => n.remove());
  let low = 0;
  for (const r of runs) {
    if (r.off) continue;
    const need = r.size >= 24 || (r.size >= 18.66 && r.bold) ? 3 : 4.5;
    if (r.grad) { // gradient text: its two ends against the page behind the glyph box's corner
      const k = r.key; if (!grads.has(k)) grads.set(k, { label, text: r.text, need, grad: r.grad, x: r.x, y: r.y, w: r.w, h: r.h });
      continue;
    }
    const vals = [];
    for (let i = 0; i < 5; i += 1) for (let j = 0; j < 9; j += 1) {
      const x = Math.round(r.x + (r.w * (j + 0.5)) / 9), y = Math.round(r.y + (r.h * (i + 0.5)) / 5);
      if (x < 0 || y < 0 || x >= png.width || y >= png.height) continue;
      const o = (y * png.width + x) * 4; const bg = [png.data[o], png.data[o + 1], png.data[o + 2]];
      const a = r.c[3]; const fg = [r.c[0] * a + bg[0] * (1 - a), r.c[1] * a + bg[1] * (1 - a), r.c[2] * a + bg[2] * (1 - a)];
      vals.push({ v: ratio(lum(...fg), lum(...bg)), bg });
    }
    if (vals.length < 10) continue;
    vals.sort((p, q) => p.v - q.v); const at = vals[Math.floor(vals.length * 0.2)]; // the lower fifth: a border or a neighbour at the edge does not decide it
    if (at.v >= need) continue;
    low += 1;
    const cur = found.get(r.key); const row = { ratio: Math.round(at.v * 100) / 100, need, fg: `rgb(${r.c.slice(0, 3).join(',')})${r.c[3] < 1 ? ` a${Math.round(r.c[3] * 100) / 100}` : ''}`, bg: `rgb(${at.bg.join(',')})`, size: Math.round(r.size * 10) / 10, bold: r.bold, text: r.text, kind: r.kind, where: label, n: (cur?.n ?? 0) + 1 };
    if (!cur || row.ratio < cur.ratio) found.set(r.key, row); else cur.n += 1;
  }
  console.log(`${view} ${label}: ${runs.length} runs of text, ${low} under the contrast needed`);
}, { only });
await browser.close();
const rows = [...found.entries()].sort((a, b) => a[1].ratio - b[1].ratio);
console.log(`\n${rows.length} kind(s) of text under the contrast needed (${view})`);
for (const [k, v] of rows) console.log(`${String(v.ratio).padStart(5)} / ${v.need} ${String(v.n).padStart(4)}x ${k}  ${v.fg} on ${v.bg} ${v.size}px${v.bold ? ' bold' : ''} ${v.kind} [${v.where}] "${v.text}"`);
console.log(`\nGradient-filled text (${grads.size}): check by eye / by the gradient's ends`);
for (const [k, g] of grads) console.log(`  ${k} [${g.label}] "${g.text}" needs ${g.need}: ${g.grad.map((c) => `rgb(${c.slice(0, 3).join(',')})`).join(' → ')}`);
// The wordmark is the site's logo (WCAG 1.4.3 exempts logotypes); anything else listed fails the run.
process.exitCode = rows.some(([k]) => !k.includes('wordmark')) ? 1 : 0;
