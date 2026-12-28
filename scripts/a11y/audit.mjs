// The accessibility audit: axe-core (WCAG 2.0/2.1/2.2 A and AA, and its best-practice rules) on every page, app tab and opened
// overlay; plus what a mouse can press that a keyboard cannot reach, and whether the page scrolls sideways.
import fs from 'node:fs';
import { launch, context, walk, need } from './harness.mjs';
const AXE = fs.readFileSync(need.resolve('axe-core/axe.min.js'), 'utf8');
const views = process.argv[2] ? process.argv[2].split(',') : ['desktop', 'phone'];
const only = process.argv[3] ? (label) => label.toLowerCase().includes(process.argv[3].toLowerCase()) : null;
const out = []; const deadAll = []; const wide = [];
const browser = await launch();
for (const view of views) {
  const ctx = await context(browser, view);
  await walk(ctx, async (page, label) => {
    await page.addScriptTag({ content: AXE });
    const res = await page.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }, resultTypes: ['violations'] }));
    for (const v of res.violations) out.push({ label: `${view} ${label}`, id: v.id, impact: v.impact, help: v.help, wcag: v.tags.some((t) => /^wcag/.test(t)), n: v.nodes.length, nodes: v.nodes.slice(0, 8).map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 170), why: (n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 220) })) });
    const dead = await page.evaluate(() => { const seen = []; for (const e of document.querySelectorAll('body *')) { if (!e.checkVisibility()) continue; const cs = getComputedStyle(e); if (cs.cursor !== 'pointer') continue; if (e.closest('a[href], button, input, select, textarea, summary, label, [tabindex], [role="button"], [role="tab"], [role="link"], [contenteditable]')) continue; const p = e.parentElement; if (p && getComputedStyle(p).cursor === 'pointer') continue; if (e.querySelector('a[href], button, [tabindex]')) continue; seen.push((e.id ? '#' + e.id : '') + '.' + String(e.className.baseVal ?? e.className).split(' ').slice(0, 2).join('.') + ' <' + e.tagName.toLowerCase() + '> ' + (e.textContent || '').trim().slice(0, 40)); } return [...new Set(seen)].slice(0, 25); });
    if (dead.length) deadAll.push({ label: `${view} ${label}`, dead });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) wide.push(`${view} ${label}: the page is ${over}px wider than the screen`);
    console.log(`${view} ${label}: ${res.violations.length} rule(s) failing, ${res.violations.reduce((s, v) => s + v.nodes.length, 0)} element(s)`);
  }, { only });
  await ctx.close();
}
await browser.close();
const byRule = new Map();
for (const v of out) { const r = byRule.get(v.id) ?? { ...v, n: 0, where: new Set() }; r.n += v.n; r.where.add(v.label.replace(/^(desktop|phone|narrow) /, '')); byRule.set(v.id, r); }
console.log('\nRULES FAILING');
for (const r of [...byRule.values()].sort((a, b) => b.n - a.n)) console.log(`- ${r.id} [${r.impact}${r.wcag ? ', WCAG' : ', best practice'}] ${r.help} | ${r.n} element(s) | ${[...r.where].slice(0, 8).join('; ')}${r.where.size > 8 ? ` +${r.where.size - 8} more` : ''}\n    e.g. ${r.nodes[0]?.target} :: ${r.nodes[0]?.html}`);
console.log('\nMOUSE ONLY');
const deadSet = new Map(); for (const d of deadAll) for (const x of d.dead) { const k = x.replace(/> .*/, '>'); if (!deadSet.has(k)) deadSet.set(k, `${x}  [${d.label}]`); }
for (const v of deadSet.values()) console.log(`- ${v}`);
console.log('\nSIDEWAYS SCROLL'); for (const w of wide) console.log(`- ${w}`);
process.exitCode = out.length || deadAll.length || wide.length ? 1 : 0;
