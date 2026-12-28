// Keyboard checks on the app: the skip link, a visible focus ring on every stop, cards and tickets opened by keyboard, dialogs
// that take, hold and give back focus, Escape, the tab bar's arrows, focus kept across a redraw, and no keyboard trap.
import { launch, context } from './harness.mjs';
const browser = await launch(); const ctx = await context(browser, process.argv[2] ?? 'desktop');
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => { localStorage.setItem('pp_auth_token', 'x'); localStorage.setItem('pixelpick.myBooks.v1', JSON.stringify(['fanduel', 'draftkings'])); });
await page.goto('https://perpetualpicks.com/app.html', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1800);
const results = [];
const ok = (name, pass, note = '') => { results.push([pass, name, note]); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`); };
const active = () => page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null; const cs = getComputedStyle(a); const r = a.getBoundingClientRect(); return { tag: a.tagName.toLowerCase(), id: a.id, cls: String(a.className.baseVal ?? a.className).split(' ').slice(0, 3).join('.'), text: (a.getAttribute('aria-label') ?? a.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40), ring: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2, ringColour: cs.outlineColor, inView: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth, size: [Math.round(r.width), Math.round(r.height)], inDialog: Boolean(a.closest('[role="dialog"]')) }; });
const tab = async (n = 1, shift = false) => { for (let i = 0; i < n; i += 1) { await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab'); } await page.waitForTimeout(60); };
const go = async (id) => { await page.evaluate((i) => document.getElementById(i)?.click(), id); await page.waitForTimeout(1100); };
const focusSel = async (sel) => page.evaluate((s) => { const n = document.querySelector(s); if (!n) return false; n.focus(); return document.activeElement === n; }, sel);

// 1. the skip link
await tab(); let a = await active();
ok('first Tab stop is the skip link, drawn on the page', a?.cls.includes('skip-link') && a.inView, JSON.stringify(a));
await page.keyboard.press('Enter'); await page.waitForTimeout(150); a = await active();
ok('the skip link moves focus to the content', a?.id === 'main', JSON.stringify(a));

// 2. every stop on each tab has a ring and is in view
for (const [name, id] of [["Pixel's Picks", 'tabTrendPicks'], ['Live', 'tabLive'], ['Results', 'tabResults'], ['Parlay', 'tabParlay'], ['Tennis', 'tabTennis'], ['UFC', 'tabUfc'], ['Slip check', 'tabSlipCheck'], ['Players', 'tabPlayers'], ['Trends', 'tabTrends']]) {
  await go(id);
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const seen = []; const bad = []; let wrapped = false; const first = [];
  for (let i = 0; i < 90; i += 1) { await page.keyboard.press('Tab'); const s = await active(); if (!s) { wrapped = true; break; } const key = `${s.tag}#${s.id}.${s.cls}:${s.text}`; seen.push(key); if (!s.ring || !s.inView) bad.push(`${key} ring=${s.ring} inView=${s.inView}`); }
  ok(`${name}: every keyboard stop shows a focus ring and is scrolled into view (${seen.length} stops checked)`, bad.length === 0, bad.slice(0, 4).join(' ; '));
}

// 3. a Trends card opens by keyboard, its sheet holds focus, Escape closes and focus returns
await go('tabTrends');
ok('a Trends card has its own button', await focusSel('#trendsBody .trend-card .card-open'));
await page.keyboard.press('Enter'); await page.waitForTimeout(500);
let st = await page.evaluate(() => ({ open: !document.getElementById('trendsSheet').hidden, inside: document.getElementById('trendsSheet').contains(document.activeElement) }));
ok('Enter on a Trends card opens its sheet and focus moves into it', st.open && st.inside, JSON.stringify(st));
let escaped = false; for (let i = 0; i < 40; i += 1) { await page.keyboard.press('Tab'); if (!(await page.evaluate(() => document.getElementById('trendsSheet').contains(document.activeElement)))) { escaped = true; break; } }
ok('Tab stays inside the open sheet', !escaped);
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
st = await page.evaluate(() => ({ closed: document.getElementById('trendsSheet').hidden, back: document.activeElement?.classList.contains('card-open') && Boolean(document.activeElement.closest('.trend-card')) }));
ok('Escape closes the sheet and focus goes back to the card', st.closed && st.back, JSON.stringify(st));

// 4. a side panel (Guide)
await focusSel('#guideToggle'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
st = await page.evaluate(() => ({ open: !document.getElementById('guidePanel').hidden, inside: document.getElementById('guidePanel').contains(document.activeElement) }));
ok('the Guide opens by keyboard and takes focus', st.open && st.inside, JSON.stringify(st));
escaped = false; for (let i = 0; i < 60; i += 1) { await page.keyboard.press('Tab'); if (!(await page.evaluate(() => document.getElementById('guidePanel').contains(document.activeElement)))) { escaped = true; break; } }
ok('Tab stays inside the Guide', !escaped);
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
st = await page.evaluate(() => ({ closed: document.getElementById('guidePanel').hidden, back: document.activeElement?.id }));
ok('Escape closes the Guide and focus returns to its button', st.closed && st.back === 'guideToggle', JSON.stringify(st));

// 5. the tab bar's arrows
await focusSel('#tabTrendPicks'); await page.keyboard.press('ArrowRight'); a = await active();
ok('Right arrow moves along the tab bar', a?.id === 'tabResults', JSON.stringify(a));
await page.keyboard.press('Enter'); await page.waitForTimeout(600);
ok('Enter on a tab opens it', await page.evaluate(() => !document.getElementById('resultsView').hidden));

// 6. focus survives a redraw (Results: the grouping buttons redraw the tab)
const had = await focusSel('[data-res-bucket]:not(.is-active)');
if (had) { const want = await page.evaluate(() => document.activeElement.dataset.resBucket); await page.keyboard.press('Enter'); await page.waitForTimeout(400); const got = await page.evaluate(() => document.activeElement?.dataset?.resBucket ?? null); ok('focus stays on the same control after the tab redraws', got === want, `${want} -> ${got}`); } else ok('focus stays on the same control after the tab redraws', false, 'no grouping button found');

// 7. a ticket expands by keyboard, and a leg opens
await go('tabTrendPicks');
if (await focusSel('[data-pick-toggle]')) { const before = await page.evaluate(() => document.activeElement.getAttribute('aria-expanded')); await page.keyboard.press('Enter'); await page.waitForTimeout(400); const after = await page.evaluate(() => document.querySelector('[data-pick-toggle]')?.getAttribute('aria-expanded')); ok('a ticket card opens by keyboard and says so (aria-expanded)', before !== after && after === 'true', `${before} -> ${after}`); const leg = await focusSel('.pick-leg .card-open'); if (leg) { await page.keyboard.press('Enter'); await page.waitForTimeout(500); ok('a leg opens its numbers by keyboard', await page.evaluate(() => !document.getElementById('trendsSheet').hidden)); await page.keyboard.press('Escape'); await page.waitForTimeout(200); } else ok('a leg opens its numbers by keyboard', false, 'no leg button'); } else ok('a ticket card opens by keyboard', false, 'no ticket on the page');
if (await focusSel('.pick-board-row .card-open')) { await page.keyboard.press('Enter'); await page.waitForTimeout(500); ok('a "Best on the board" row opens by keyboard', await page.evaluate(() => !document.getElementById('trendsSheet').hidden || !document.getElementById('ufcView').hidden || document.querySelector('[data-pick-filter].is-active')?.dataset.pickFilter === 'tennis')); await page.keyboard.press('Escape'); await page.waitForTimeout(200); }

// 8. UFC: a bout and the underdog
await go('tabUfc');
if (await focusSel('.ufc-bout .card-open')) { await page.keyboard.press('Enter'); await page.waitForTimeout(500); ok('a UFC bout opens by keyboard', await page.evaluate(() => !document.getElementById('trendsSheet').hidden)); await page.keyboard.press('Escape'); await page.waitForTimeout(200); } else ok('a UFC bout opens by keyboard', false, 'no bout button');
if (await focusSel('button.ufc-dog')) { await page.keyboard.press('Enter'); await page.waitForTimeout(500); ok('the underdog of the week opens by keyboard', await page.evaluate(() => !document.getElementById('trendsSheet').hidden)); await page.keyboard.press('Escape'); await page.waitForTimeout(200); }

// 9. the notice: opened and dismissed by keyboard
await go('tabTrendPicks');
if (await focusSel('#whatsNewHint summary')) { await page.keyboard.press('Enter'); await page.waitForTimeout(200); ok("the What's new notice opens by keyboard", await page.evaluate(() => document.querySelector('#whatsNewHint details').open)); await focusSel('#whatsNewHintClose'); await page.keyboard.press('Enter'); await page.waitForTimeout(200); ok('and is dismissed by keyboard', await page.evaluate(() => document.getElementById('whatsNewHint').hidden)); }

// 10. no trap: Tab from the top of a tab reaches the end of the page
await go('tabResults'); await page.evaluate(() => document.activeElement?.blur());
let out = false; let last = null; let stuck = 0; for (let i = 0; i < 400; i += 1) { await page.keyboard.press('Tab'); const s = await page.evaluate(() => { const x = document.activeElement; if (!x || x === document.body) return null; window.__n = (window.__n ?? 0) + 1; if (!x.dataset.seenAt) x.dataset.seenAt = String(window.__n); return x.dataset.seenAt; }); if (!s) { out = true; break; } stuck = s === last ? stuck + 1 : 0; last = s; if (stuck > 3) break; }
ok('no keyboard trap: Tab runs through the page and out the end', out, `last stop ${last}`);
if (errors.length) console.log('PAGE ERRORS:', [...new Set(errors)].join(' | ').slice(0, 400));
console.log(`\n${results.filter((r) => r[0]).length} of ${results.length} keyboard checks pass`);
await browser.close();
process.exitCode = results.every((r) => r[0]) ? 0 : 1;
