// HolidayFlight. Helpers shared by both pages. Plain JavaScript, no build step.
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** The planner page has a Spanish version at ?lang=es. English is the default, and the data page is in English only. */
export const SPANISH = document.body.classList.contains('home') && new URLSearchParams(location.search).get('lang') === 'es';
const LOCALE = SPANISH ? 'es-419' : 'en-GB';
export const int = (n) => n.toLocaleString(LOCALE);
export const millions = (n) => `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}m`;
export const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;
export const asDate = (iso) => new Date(`${iso}T12:00:00Z`);
export const fmt = (iso, options) => asDate(iso).toLocaleDateString(LOCALE, { timeZone: 'UTC', ...options });
export const dayMonth = (iso) => fmt(iso, { day: 'numeric', month: 'short' });
export const longDay = (iso) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' });
export const monthYear = (ym) => fmt(`${ym}-01`, { month: 'long', year: 'numeric' });
export const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const SERIES = ['#1d6bf3', '#d9541e', '#0a8f7c'];
export const NA = '<p class="na">Unavailable: no reliable, reusable figure was found.</p>';

export let airports, insights, planner, byCode, places, terminals;

export const link = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
export function cite(id, extra = '') {
  const s = insights.sources[id];
  return `<p class="source">Source: ${link(s.url, s.publisher)}${extra}. Checked ${fmt(s.accessed, { day: 'numeric', month: 'long', year: 'numeric' })}.</p>`;
}
export const tag = (text) => `<span class="tag">${text}</span>`;

export async function load(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}
const loadAll = (names) => Promise.all(names.map((name) => load(`data/${name}.json`)));
export async function loadData() {
  [airports, insights, planner] = await loadAll(['airports', 'insights', 'planner']);
  byCode = Object.fromEntries(airports.map((a) => [a.iata, a]));
}
/** The same, with the wider airport list and airlines with their terminals. Used only by the planners. */
export async function loadPlaces(build) {
  const [, [list, halls]] = await Promise.all([loadData(), loadAll(['places', 'terminals'])]);
  places = build(list, airports); terminals = halls;
}

/** Accessible autocomplete. find(text) returns hits with an iata code; choose(hit) runs when one is picked. suggest() fills the list before anything is typed. */
const airportHit = (a) => `<b>${a.iata}</b><span>${esc(a.city)}</span><small>${esc(a.name)}, ${esc(a.country)}</small>`;
export function combobox(input, { find, choose, none, render = airportHit, label = 'Matching airports', suggest = null }) {
  const list = document.createElement('ul');
  list.id = `${input.id}-list`; list.className = 'hits'; list.hidden = true;
  list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', label);
  input.after(list);
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-expanded': 'false', 'aria-controls': list.id, 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' })) input.setAttribute(k, v);
  let hits = [], active = -1;
  const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const draw = () => {
    list.innerHTML = hits.length
      ? hits.map((a, i) => `<li role="option" id="${list.id}-${i}" data-code="${a.iata}" aria-selected="${i === active}">${render(a)}</li>`).join('')
      : `<li class="none" role="option" aria-disabled="true" aria-selected="false">${none}</li>`;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', `${list.id}-${active}`); else input.removeAttribute('aria-activedescendant');
  };
  const open = () => { if (!suggest) { close(); return; } hits = suggest(); active = -1; draw(); };
  if (suggest) for (const event of ['focus', 'click']) input.addEventListener(event, () => { if (!input.value.trim() && list.hidden) open(); });
  const pick = (code) => { const a = hits.find((h) => h.iata === code); close(); choose(a); };
  input.addEventListener('input', () => { hits = find(input.value); active = hits.length ? 0 : -1; if (input.value.trim()) draw(); else open(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length && !list.hidden) {
      e.preventDefault();
      active = e.key === 'ArrowDown' ? (active + 1) % hits.length : (active <= 0 ? hits.length : active) - 1;
      draw();
    } else if (e.key === 'Enter' && !list.hidden && hits[active]) { e.preventDefault(); pick(hits[active].iata); }
  });
  list.addEventListener('mousedown', (e) => { e.preventDefault(); const li = e.target.closest('[data-code]'); if (li) pick(li.dataset.code); });
  input.addEventListener('blur', close);
}
/** Ranked search by code, city, airport name or country. Earlier airports in the pool win ties. */
export function searchIn(pool, text) {
  const q = plain(text.trim());
  if (!q) return [];
  const score = (a) => {
    const code = a.iata.toLowerCase(), city = plain(a.city), name = plain(a.name), other = plain(a.other ?? '');
    if (code === q) return 0;
    if (city === q || other === q) return 1;
    if (city.startsWith(q) || other.startsWith(q)) return 2;
    if (name.startsWith(q) || name.split(/[\s–-]+/).some((w) => w.startsWith(q))) return 3;
    return name.includes(q) || city.includes(q) || plain(a.country).startsWith(q) ? 4 : 9;
  };
  return pool.map((a) => [score(a), a]).filter(([s]) => s < 9).sort((x, y) => x[0] - y[0]).slice(0, 7).map(([, a]) => a);
}
