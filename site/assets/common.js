// Christmas Travel Planner 2026. Helpers shared by both pages. Plain JavaScript, no build step.
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const int = (n) => n.toLocaleString('en-GB');
export const millions = (n) => `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}m`;
export const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;
export const asDate = (iso) => new Date(`${iso}T12:00:00Z`);
export const fmt = (iso, options) => asDate(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
export const dayMonth = (iso) => fmt(iso, { day: 'numeric', month: 'short' });
export const longDay = (iso) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' });
export const monthYear = (ym) => fmt(`${ym}-01`, { month: 'long', year: 'numeric' });
export const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const SERIES = ['#338ced', '#e76624', '#00a888'];
export const NA = '<p class="na">Unavailable: no reliable, reusable figure was found.</p>';

export let airports, insights, planner, byCode;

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
export async function loadData() {
  [airports, insights, planner] = await Promise.all(['airports', 'insights', 'planner'].map((name) => load(`data/${name}.json`)));
  byCode = Object.fromEntries(airports.map((a) => [a.iata, a]));
}
