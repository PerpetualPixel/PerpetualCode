// WCAG 1.4.12 text spacing: line height 1.5, paragraph spacing 2em, letter spacing 0.12em, word spacing 0.16em. Nothing may be
// cut off: here, the page must not scroll sideways and no text box may be clipped by a fixed-height parent.
import { launch, context, walk } from './harness.mjs';
const browser = await launch(); const ctx = await context(browser, process.argv[2] ?? 'phone');
let bad = 0;
await walk(ctx, async (page, label) => {
  await page.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }' });
  await page.waitForTimeout(200);
  const r = await page.evaluate(() => {
    const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const clipped = [];
    for (const e of document.querySelectorAll('body *')) {
      if (!e.checkVisibility() || !e.childNodes.length) continue;
      const cs = getComputedStyle(e);
      if (cs.overflowY !== 'hidden' && cs.overflowX !== 'hidden') continue;
      if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') continue; // shortened on purpose, with the whole text elsewhere
      const hasText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!hasText || e.classList.contains('sr-only')) continue; // read out, not drawn, on purpose
      if (e.scrollHeight > e.clientHeight + 2 && e.clientHeight > 0) clipped.push(`${e.tagName.toLowerCase()}.${String(e.className.baseVal ?? e.className).split(' ').slice(0, 2).join('.')} "${e.textContent.trim().slice(0, 30)}" ${e.scrollHeight}>${e.clientHeight}`);
    }
    return { over, clipped: [...new Set(clipped)].slice(0, 6) };
  });
  if (r.over > 1 || r.clipped.length) { bad += 1; console.log(`${label}: sideways ${r.over}px; clipped: ${r.clipped.join(' | ')}`); }
});
console.log(bad ? `${bad} state(s) with a problem` : 'text spacing: nothing cut off, no sideways scroll, in any state');
await browser.close();
process.exitCode = bad ? 1 : 0;
