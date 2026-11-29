/*
 * The states a user can say they bet in (2026-11-29, the owner: "have the users set their state on sign up and
 * keep it for their user preference and when they go to the sportsbook, it just goes to their state's book").
 * A plain script, for the sign-up and account pages (the app has the same codes in docs/book-links.js's US_STATES).
 */
window.PP_STATES = [['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming']];
window.PP_STATE_KEY = 'pixelpick.bookState.v1';
/** The state this device has on file ("VA"), or ''. */
window.ppStoredState = function () {
  try { const v = JSON.parse(localStorage.getItem(window.PP_STATE_KEY) ?? 'null'); return window.PP_STATES.some((s) => s[0] === v) ? v : ''; } catch { return ''; }
};
/** Keeps the state on this device, where the app reads it; '' or 'none' forgets it. */
window.ppKeepState = function (code) {
  const ok = window.PP_STATES.some((s) => s[0] === code);
  try { if (ok) localStorage.setItem(window.PP_STATE_KEY, JSON.stringify(code)); else localStorage.removeItem(window.PP_STATE_KEY); } catch { /* not kept on this device */ }
  return ok ? code : null;
};
/** Fills a <select> with the states: a prompt first, "Outside the U.S." last, built as DOM. */
window.ppFillStates = function (select, current) {
  if (!select) return;
  select.textContent = '';
  const add = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; if (value && value === current) o.selected = true; select.appendChild(o); };
  add('', 'Choose your state');
  for (const s of window.PP_STATES) add(s[0], s[1]);
  add('none', 'Outside the U.S.');
};
