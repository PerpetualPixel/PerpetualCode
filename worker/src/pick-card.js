/**
 * The Pixel's Pick card: one of the site's own picks (worker/src/trend-picks.js's tickets, and the tracked MVP
 * picks) as a picture for the picks channel (worker/src/discord-picks.js). Gold, where the live cards are the
 * site's violet and laser: the owner, 2026-11-28, "post the actual pixel's picks from the website in this channel
 * with its own special card (gold). have the price (odds) at its best and which sportbook".
 *
 *   head    the logo, PIXEL'S PICK and the tier (PERFECT 20/20, or STRONG); at the right the price, the book under it
 *   panel   STRAIGHT or N-LEG PARLAY with the league and the game; a line a leg: the player, the number, where he
 *           stands over the last 20, and the leg's own price
 *   foot    the stake, when it tips, the site
 *
 * The card is drawn once, when the pick is posted, and never redrawn: the outcome goes under it as a reply.
 */
import { CARD_W, textWidth, fitLine } from './card-svg.js';

export const PICK_LEG_H = 64;
export const pickCardHeight = (legs) => 122 + 130 + PICK_LEG_H * Math.max(1, legs) + 64;
const SITE = { bg: '#05050A', text: '#F3F1FA', muted: '#9C98B8', violet: '#7C3AED' };
export const GOLD = { a: '#F5C542', b: '#B8860B', ink: '#FFD76A', deep: '#7A5A00' };
const ROOM = 1.03;
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[−–—]/g, '-').replace(/[^\x20-\x7e•]/g, '').trim();
const esc = (s) => plain(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (american) => (american > 0 ? `+${american}` : String(american));
const inEt = (ms, opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...opts }).format(ms);

/** The words for a leg's number: "Over 9.5 Pts". */
export const legWords = (l) => `${l.side === 'under' ? 'Under' : 'Over'} ${l.point} ${plain(l.statLabel ?? l.marketLabel ?? '')}`.trim();
/** Where the player stands: "20/20 last 20", from the leg's periods. */
export const formWords = (l) => { const p = l.periods?.l20; return p?.games ? `${p.hits ?? Math.round((p.rate ?? 0) * p.games)}/${p.games} last ${p.games}` : ''; };
/** The tier's words. */
export const tierWords = (bet) => (bet.tier === 'perfect' ? 'PERFECT 20/20' : bet.mvp ? 'MVP PICK' : bet.tier === 'floor' ? 'HIGH FLOOR' : bet.tier === 'edge' ? 'MATCHUP EDGE' : bet.tier === 'form' ? 'FORM' : 'STRONG');

export function pickCardSvg(bet, { logo = null } = {}) {
  const legs = (bet.legs ?? []).slice(0, 8);
  const W = CARD_W; const H = pickCardHeight(legs.length); const M = 36;
  const panelX = 24; const panelY = 122; const panelW = W - 48; const panelH = 130 + PICK_LEG_H * Math.max(1, legs.length); const pad = 26;
  const left = panelX + pad; const right = panelX + panelW - pad;
  const text = (x, y, size, weight, fill, body, extra = '') => `<text x="${x}" y="${y}" font-family="Roboto Condensed" font-size="${size}" font-weight="${weight}" fill="${fill}" ${extra}>${body}</text>`;
  const end = 'text-anchor="end"';
  const fromRight = (x, y, size, weight, fill, body, spacing = 0) => ({ svg: text(x, y, size, weight, fill, esc(body), `${end}${spacing ? ` letter-spacing="${spacing}"` : ''}`), width: Math.ceil(textWidth(body, size, { weight, spacing }) * ROOM) });

  // The top: the price in gold with the book under it; PIXEL'S PICK and the tier at the left.
  const priceText = Number.isFinite(bet.american) ? fmt(bet.american) : '';
  const priceLine = fromRight(W - M, 76, 46, 700, GOLD.ink, priceText);
  const under = fitLine(plain(bet.book ?? '').toUpperCase(), 230, 18, { min: 14, weight: 500, spacing: 1.4 });
  const tagX = logo ? M + 74 : M;
  const tag = fitLine("PIXEL'S PICK", 220, 24, { min: 16, spacing: 2 });
  const tagW = Math.ceil(textWidth(tag.text, tag.size, { spacing: 2 }) * ROOM) + 34;
  const tier = fitLine(tierWords(bet), W - M - Math.max(priceLine.width, 120) - 28 - tagX - tagW - 14 - 24, 15, { min: 12, spacing: 1.5 });
  const tierW = tier.text ? Math.ceil(textWidth(tier.text, tier.size, { spacing: 1.5 }) * ROOM) + 24 : 0;

  // The panel's head: straight or parlay, and the game.
  const head = legs.length > 1 ? `${legs.length}-LEG PARLAY` : 'STRAIGHT';
  const headW = Math.ceil(textWidth(head, 23, { spacing: 2 }) * ROOM);
  const gameOf = (l) => [l.away, l.home].filter(Boolean).join(' at ') || l.game || '';
  const games = [...new Set(legs.map(gameOf).filter(Boolean))];
  const game = fitLine(plain(games.length === 1 ? games[0] : `${games.length} games`), right - left - headW - 22, 21, { min: 15, weight: 500 });

  const top = panelY + 62;
  const rows = legs.map((l, i) => {
    const y = top + i * PICK_LEG_H;
    const want = fromRight(right, y + 32, 26, 700, GOLD.ink, legWords(l));
    const name = fitLine(plain(l.playerName ?? l.selection ?? 'Player'), right - left - want.width - 18, 26, { min: 18 });
    const price = Number.isFinite(l.american) ? fmt(l.american) : '';
    const note = fromRight(right, y + 55, 17, 500, SITE.muted, price);
    const stands = [plain(l.team), plain(l.opponent) ? `vs ${plain(l.opponent)}` : '', formWords(l)].filter(Boolean).join('  •  ');
    const sub = fitLine(stands, right - left - note.width - 18, 17, { min: 13, weight: 400 });
    return `${text(left, y + 32, name.size, 700, SITE.text, esc(name.text))}
  ${want.svg}
  ${sub.text ? text(left, y + 55, sub.size, 400, SITE.muted, esc(sub.text)) : ''}
  ${price ? note.svg : ''}
  ${i < legs.length - 1 ? `<line x1="${left}" y1="${y + PICK_LEG_H + 2}" x2="${right}" y2="${y + PICK_LEG_H + 2}" stroke="${GOLD.a}" stroke-opacity="0.18" stroke-width="1"/>` : ''}`;
  });

  // The foot of the panel: the stake, and when it tips.
  const rowY = top + Math.max(1, legs.length) * PICK_LEG_H + 46;
  const stake = `${Math.round((bet.units ?? 1) * 100) / 100}u`;
  const value = fromRight(right, rowY, 30, 700, SITE.text, stake);
  const labelLine = fromRight(right - value.width - 10, rowY - 2, 18, 500, SITE.muted, 'RECOMMENDED', 1.4);
  const tip = Number.isFinite(bet.commenceMs) ? `Tips ${inEt(bet.commenceMs, { weekday: 'short' })} ${inEt(bet.commenceMs, { hour: 'numeric', minute: '2-digit' })} ET` : '';
  const when = fitLine([tip, bet.play ?? ''].filter(Boolean).join('  •  '), right - left - value.width - labelLine.width - 10 - 22, 21, { min: 15, weight: 400 });

  const site = 'perpetualpicks.com';
  const siteW = Math.ceil(textWidth(site, 19, { weight: 500 }) * ROOM);
  const league = plain(bet.leagues?.join(' + ') ?? bet.sportTitle ?? '').toUpperCase();
  const posted = Number.isFinite(bet.postedAt) ? `${inEt(bet.postedAt, { month: 'short', day: 'numeric' })}  •  ${inEt(bet.postedAt, { hour: 'numeric', minute: '2-digit' })} ET` : '';
  const event = fitLine([league, posted].filter(Boolean).join('  •  '), W - 2 * M - siteW - 24, 19, { min: 14, weight: 400 });

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${GOLD.a}"/><stop offset="1" stop-color="${GOLD.b}"/></linearGradient>
    <radialGradient id="glow" cx="0.06" cy="-0.1" r="0.9"><stop offset="0" stop-color="${GOLD.a}" stop-opacity="0.22"/><stop offset="0.6" stop-color="${GOLD.a}" stop-opacity="0"/></radialGradient>
    <radialGradient id="far" cx="1" cy="1.1" r="0.8"><stop offset="0" stop-color="${GOLD.b}" stop-opacity="0.18"/><stop offset="0.6" stop-color="${GOLD.b}" stop-opacity="0"/></radialGradient>
    <pattern id="grid" width="42" height="42" patternUnits="userSpaceOnUse"><path d="M 42 0 L 0 0 0 42" fill="none" stroke="${GOLD.a}" stroke-opacity="0.07" stroke-width="1"/></pattern>
    <clipPath id="card"><rect x="5" y="5" width="${W - 10}" height="${H - 10}" rx="28"/></clipPath>
  </defs>
  <g clip-path="url(#card)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="${SITE.bg}"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#grid)"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#glow)"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#far)"/>
  </g>
  <rect x="5" y="5" width="${W - 10}" height="${H - 10}" rx="28" fill="none" stroke="url(#edge)" stroke-width="3"/>
  ${logo ? `<image href="${logo}" x="${M}" y="40" width="56" height="56"/>` : ''}
  <rect x="${tagX}" y="44" width="${tagW}" height="40" rx="20" fill="${GOLD.a}" fill-opacity="0.14" stroke="${GOLD.a}" stroke-opacity="0.7" stroke-width="1.5"/>
  ${text(tagX + tagW / 2, 72, tag.size, 700, GOLD.ink, esc(tag.text), 'text-anchor="middle" letter-spacing="2"')}
  ${tier.text ? `<rect x="${tagX + tagW + 14}" y="50" width="${tierW}" height="28" rx="14" fill="${SITE.violet}" fill-opacity="0.18" stroke="${SITE.violet}" stroke-opacity="0.6"/>${text(tagX + tagW + 14 + tierW / 2, 69, tier.size, 700, SITE.text, esc(tier.text), 'text-anchor="middle" letter-spacing="1.5"')}` : ''}
  ${priceLine.svg}
  ${text(W - M, 100, under.size, 500, SITE.muted, esc(under.text), `${end} letter-spacing="1.4"`)}
  <rect x="${panelX}" y="${panelY}" width="${panelW}" height="${panelH}" rx="18" fill="#FFFFFF" fill-opacity="0.04" stroke="${GOLD.a}" stroke-opacity="0.22"/>
  ${text(left, panelY + 36, 23, 700, GOLD.ink, head, 'letter-spacing="2"')}
  ${game.text ? text(right, panelY + 36, game.size, 500, SITE.muted, esc(game.text), end) : ''}
  <line x1="${left}" y1="${panelY + 50}" x2="${right}" y2="${panelY + 50}" stroke="${GOLD.a}" stroke-opacity="0.22" stroke-width="1"/>
  ${rows.join('\n  ')}
  <line x1="${left}" y1="${rowY - 30}" x2="${right}" y2="${rowY - 30}" stroke="${GOLD.a}" stroke-opacity="0.22" stroke-width="1"/>
  ${when.text ? text(left, rowY, when.size, 400, SITE.muted, esc(when.text)) : ''}
  ${labelLine.svg}
  ${value.svg}
  ${text(M, H - 26, 19, 500, SITE.muted, site)}
  ${event.text ? text(W - M, H - 26, event.size, 400, SITE.muted, esc(event.text), end) : ''}
</svg>`;
}
