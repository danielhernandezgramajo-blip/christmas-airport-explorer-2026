// Airport map, search and detail panel.
import { $, esc, plain, int, millions, signed, fmt, dayMonth, longDay, monthYear, NA, link, cite, tag, load, airports, insights, planner, byCode } from './common.js';
import { band } from './planner.js';

let map, cluster, selected = null;
const pins = new Map();

function pinIcon(a) {
  const size = Math.max(7, 38 * Math.sqrt(a.passengers_2025 / airports[0].passengers_2025)); // area is proportional to passengers
  const box = Math.max(26, size + 6);
  return L.divIcon({
    className: `pin${a.forecast ? ' fc' : ''}${a.iata === selected ? ' on' : ''}`,
    html: `<i style="width:${size}px;height:${size}px"></i>`, iconSize: [box, box],
  });
}

// Rings that cross the antimeridian would draw streaks across the map, so move their western part past 180°.
function unwrap(ring) {
  const crosses = ring.some((p, i) => i && Math.abs(p[0] - ring[i - 1][0]) > 180);
  return crosses ? ring.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : ring;
}
function unwrapFeature({ geometry: g }) {
  if (g.type === 'Polygon') g.coordinates = g.coordinates.map(unwrap);
  else if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map((polygon) => polygon.map(unwrap));
}

async function buildMap() {
  map = L.map('map', { minZoom: 1, maxZoom: 9, zoomSnap: 0.5, worldCopyJump: false, maxBounds: [[-75, -200], [86, 200]], maxBoundsViscosity: 0.8 });
  map.attributionControl.setPrefix(false).addAttribution('Map: Natural Earth. Coordinates: OurAirports');
  watchZoom();
  fitWorld();
  cluster = L.markerClusterGroup({
    maxClusterRadius: 34, showCoverageOnHover: false, spiderfyOnMaxZoom: true,
    iconCreateFunction: (c) => L.divIcon({ className: 'group', html: `<span>${c.getChildCount()}</span>`, iconSize: [34, 34] }),
  }).addTo(map);
  // Leaflet gives markers a button role but no accessible name.
  map.on('layeradd', ({ layer }) => {
    const name = layer.getChildCount ? `${layer.getChildCount()} airports, zoom in` : layer.options?.alt;
    if (name) layer.getElement?.()?.setAttribute('aria-label', name);
  });
  for (const a of airports) {
    const pin = L.marker([a.lat, a.lon], { icon: pinIcon(a), alt: `${a.name} (${a.iata})`, title: '', keyboard: true });
    pin.bindTooltip(`<b>${a.iata}</b> ${esc(a.name)}<br>${millions(a.passengers_2025)} passengers in 2025`, { direction: 'top', offset: [0, -10] });
    pin.on('click', () => select(a.iata, { focus: innerWidth <= 1000 }));
    pin.on('keypress', (e) => { if (e.originalEvent.key === 'Enter') select(a.iata, { focus: true }); });
    pins.set(a.iata, pin);
  }
  try {
    const world = await load('data/world.json');
    const land = topojson.feature(world, world.objects.countries);
    land.features = land.features.filter((f) => f.id !== '010'); // Antarctica distorts a Mercator view
    land.features.filter((f) => f.geometry).forEach(unwrapFeature);
    L.geoJSON(land, { interactive: false, renderer: L.canvas({ padding: 0.5 }), style: { fillColor: '#1c3052', fillOpacity: 1, color: '#35507c', weight: 0.7 } }).addTo(map);
  } catch { /* markers still work without the outline map */ }
}
const fitWorld = () => moveMap(() => map.fitBounds([[-42, -125], [62, 152]], { animate: false }));

// Leaflet finishes a running zoom animation even if the view is changed meanwhile, so wait for it. The latest move wins.
let zooming = false, nextMove = null;
function moveMap(move) {
  if (zooming) nextMove = move; else move();
}
function watchZoom() {
  map.on('zoomanim', () => { zooming = true; });
  map.on('zoomend', () => {
    zooming = false;
    const move = nextMove;
    nextMove = null;
    if (move) setTimeout(() => moveMap(move));
  });
}

/* ---------- Filters and search ---------- */
function visible() {
  const region = $('f-region').value, data = $('f-data').value;
  const has = {
    '': () => true, peaks: (a) => a.forecast?.peak_dates.length, live: (a) => a.security_kind === 'live', immigration: (a) => planner.immigration[a.iata],
    delay: (a) => a.on_time_departures_dec_2025 !== null || a.eurocontrol?.dec_2025_delay_minutes != null,
  }[data];
  return airports.filter((a) => (!region || a.region === region) && has(a));
}
function applyFilters() {
  const shown = visible();
  cluster.clearLayers();
  cluster.addLayers(shown.map((a) => pins.get(a.iata)));
  $('count').textContent = shown.length ? `${shown.length} of ${airports.length} airports` : 'No airports match. Try fewer filters.';
}
function setupFilters() {
  const regions = [...new Set(airports.map((a) => a.region))].sort();
  $('f-region').insertAdjacentHTML('beforeend', regions.map((r) => `<option>${esc(r)}</option>`).join(''));
  $('filters').addEventListener('submit', (e) => e.preventDefault());
  $('filters').addEventListener('change', () => {
    applyFilters();
    const shown = visible();
    if (shown.length && shown.length < airports.length) moveMap(() => map.fitBounds(L.latLngBounds(shown.map((a) => [a.lat, a.lon])).pad(0.25), { maxZoom: 5 }));
    else fitWorld();
  });
  $('filters').addEventListener('reset', () => setTimeout(() => { applyFilters(); fitWorld(); }));
}
export function searchAirports(text) {
  const q = plain(text.trim());
  if (!q) return [];
  const score = (a) => {
    const code = a.iata.toLowerCase(), city = plain(a.city), name = plain(a.name);
    if (code === q) return 0;
    if (city.startsWith(q)) return 1;
    if (name.split(/[\s–-]+/).some((w) => w.startsWith(q)) || name.startsWith(q)) return 2;
    return name.includes(q) || city.includes(q) || plain(a.country).startsWith(q) ? 3 : 9;
  };
  return airports.map((a) => [score(a), a]).filter(([s]) => s < 9).sort((x, y) => x[0] - y[0]).slice(0, 8).map(([, a]) => a);
}
function setupSearch() {
  const input = $('search'), list = $('search-list');
  let hits = [], active = -1;
  const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const draw = () => {
    list.innerHTML = hits.length
      ? hits.map((a, i) => `<li role="option" id="hit-${i}" data-code="${a.iata}" aria-selected="${i === active}"><b>${a.iata}</b><span>${esc(a.name)}</span><small>${esc(a.city)}, ${esc(a.country)}</small></li>`).join('')
      : '<li class="none" role="option" aria-disabled="true" aria-selected="false">No match among the 60 airports covered. Try a city or a three-letter code.</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', `hit-${active}`); else input.removeAttribute('aria-activedescendant');
  };
  const choose = (code) => { input.value = ''; close(); select(code, { focus: true }); };
  input.addEventListener('input', () => { hits = searchAirports(input.value); active = hits.length ? 0 : -1; input.value.trim() ? draw() : close(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
      draw();
    } else if (e.key === 'Enter' && !list.hidden && hits[active]) { e.preventDefault(); choose(hits[active].iata); }
  });
  list.addEventListener('mousedown', (e) => { const li = e.target.closest('[data-code]'); if (li) { e.preventDefault(); choose(li.dataset.code); } });
  input.addEventListener('blur', close);
}

/* ---------- Airport panel ---------- */
function forecastBlock(a) {
  const f = a.forecast;
  let html = '';
  if (f) {
    const figures = [];
    if (f.total) figures.push(`<div><span class="big">${millions(f.total)}</span><small>passengers forecast${f.period ? `, ${dayMonth(f.period[0])} to ${dayMonth(f.period[1])}` : ' over the festive period'}</small></div>`);
    if (f.peak_value) figures.push(`<div><span class="big">${int(f.peak_value)}</span><small>${f.peak_unit} ${f.peak_dates.length ? 'on the peak day' : 'a day at most'}${f.peak_uplift_pct !== null ? `, ${Math.abs(f.peak_uplift_pct) < 1 ? 'about level with' : `${signed(f.peak_uplift_pct)} against`} a 2025 average day` : ''}</small></div>`);
    html += `<div class="pair">${figures.join('')}</div><p>${esc(f.statement)}</p>${cite(f.source)}`;
  } else html += '<p class="na">Unavailable: no 2026 festive forecast from this airport was found. That does not mean it will be quiet.</p>';
  return html + `<p class="note">December 2026 scheduled seats: not shown, because OAG's terms prohibit republishing them. ${link('https://www.oag.com/busiest-airports-world', 'See the ranking at OAG')}.</p>`;
}
function rankBlock(a) {
  const rank = a.global_rank ? `<span class="big">#${a.global_rank}</span><small>worldwide, and #${a.region_rank} in ${esc(a.region)}</small>` : '<span class="big">Outside top 50</span><small>by 2025 passengers</small>';
  return `<div class="pair"><div>${rank}</div><div><span class="big">${millions(a.passengers_2025)}</span><small>passengers, ${esc(a.passengers_period)}${a.passengers_yoy !== null ? ` (${signed(a.passengers_yoy)} on 2024)` : '. Change on 2024 unavailable'}</small></div></div>${cite(a.passengers_source)}`;
}
function daysBlock(a) {
  let html = '';
  if (a.forecast?.peak_dates.length) html += `<ul class="days" aria-label="Published peak days">${a.forecast.peak_dates.map((d) => `<li>${longDay(d)}</li>`).join('')}</ul>${cite(a.forecast.source)}`;
  else html += '<p class="na">No peak day for 2026 has been found for this airport.</p>';
  const e = a.eurocontrol;
  if (e) {
    const max = e.season_peak_flights;
    html += `<p style="margin-top:12px">Last season, flights peaked on <b>${longDay(e.season_peak_date)} ${e.season_peak_date.slice(0, 4)}</b>, with ${int(max)} arrivals and departures.</p>`
      + `<div class="spark" role="img" aria-label="Daily flights from 15 December 2025 to 5 January 2026, peaking on ${longDay(e.season_peak_date)}">${e.season_daily_flights.map((v, i) => `<i class="${insights.season_days[i] === e.season_peak_date ? 'max' : ''}" style="height:${v ? (v / max) * 100 : 0}%" title="${longDay(insights.season_days[i])}: ${v === null ? 'no flights reported' : `${int(v)} flights`}"></i>`).join('')}</div><div class="axis"><span>15 Dec 2025</span><span>5 Jan 2026</span></div>${cite('eurocontrol_traffic')}`;
  }
  if (a.last_season) html += `<p style="margin-top:12px">${esc(a.last_season.note)}</p>${cite(a.last_season.source)}`;
  return html;
}
function delayBlock(a) {
  const e = a.eurocontrol;
  if (a.on_time_departures_dec_2025 !== null) {
    const diff = Math.round((a.on_time_departures_dec_2025 - insights.us_on_time_average) * 10) / 10;
    const compare = diff === 0 ? 'in line with' : `${Math.abs(diff)} points ${diff > 0 ? 'above' : 'below'}`;
    return `<span class="big">${a.on_time_departures_dec_2025}%</span><p>of departures left on time in December 2025, ${compare} the average for the 30 largest US airports (${insights.us_on_time_average}%).</p>${cite('dot_atcr')}`;
  }
  if (e?.dec_2025_delay_minutes != null) return `<span class="big">${e.dec_2025_delay_minutes} min</span><p>average pre-departure delay per flight in December 2025.</p>${cite('eurocontrol_delay')}`;
  return NA;
}
function seatsBlock(a) {
  const rows = [];
  if (a.bts) rows.push(`<p><b>${int(a.bts.dec_2025_seats)}</b> departing seats in December 2025 ${tag('Operated capacity')} (${signed(a.bts.dec_2025_seats_yoy)} on December 2024). In ${monthYear(a.bts.latest_month)}, seats were ${signed(a.bts.latest_seats_yoy)} on a year earlier.</p>${cite('bts_t100')}`);
  if (a.latest) rows.push(`<p><b>${int(a.latest.value)}</b> ${a.latest.metric.toLowerCase()} in ${a.latest.period} (${signed(a.latest.yoy)} on a year earlier). ${tag('Actual')}</p>${cite(a.latest.source)}`);
  if (a.eurocontrol) rows.push(`<p><b>${int(a.eurocontrol.latest_flights)}</b> flights in ${monthYear(a.eurocontrol.latest_month)} (${signed(a.eurocontrol.latest_flights_yoy)} on a year earlier). ${tag('Actual')}</p>${cite('eurocontrol_traffic')}`);
  return rows.join('') || NA;
}
function waitBlock(a) {
  const text = { live: 'Open live waiting times', info: 'Open official security page' }[a.security_kind];
  const lead = a.security_kind === 'live' ? 'The airport publishes current waiting times on its own website.'
    : 'Average security wait unavailable. No live page was confirmed for this airport.';
  return `<p>${lead}</p>${a.security_url ? `<div class="acts"><a class="btn" href="${esc(a.security_url)}" target="_blank" rel="noopener">${text}</a></div>` : ''}`;
}
function adviceBlock(a) {
  let html = a.advice ? `<p>${esc(a.advice.text)}</p>${cite(a.advice.source)}` : '<p class="na">No airport-specific advice found. The departure planner shows general advice for the region.</p>';
  if (a.website) html += `<div class="acts"><a class="btn alt" href="${esc(a.website)}" target="_blank" rel="noopener">Official website</a></div>${a.website_check === 'unverified' ? '<p class="source">This address could not be reached when the links were checked.</p>' : ''}`;
  else html += '<p class="source">Official website link unavailable: no address could be verified.</p>';
  return html;
}
function immigrationBlock(a) {
  const q = planner.immigration[a.iata]?.all;
  if (!q) return '<p class="na">Unavailable: passport waits are published for US airports only.</p>';
  return `<div class="pair"><div><span class="big">${band(q.p50)}</span><small>typical wait</small></div><div><span class="big">${q.over60}%</span><small>waited over an hour</small></div></div>
    <p>Average: ${q.avg_us} min for US citizens, ${q.avg_non} min for others. 15 December 2025 to 5 January 2026.</p>${cite('cbp_awt')}`;
}
function welcome() {
  const picks = ['JFK', 'MIA', 'ATL', 'DFW', 'LHR', 'LGW', 'MAD', 'PTY'];
  $('panel').innerHTML = `<div class="welcome"><h3>Choose an airport</h3><p>Select a marker or search to see peak days, advice and official links.</p>
    <ul>${picks.map((c) => { const a = byCode[c]; return `<li><button type="button" data-go="${c}"><b>${c}</b><span>${esc(a.city)}</span><span>${a.forecast?.peak_dates.length ? `Peak ${dayMonth(a.forecast.peak_dates[0])}` : ''}</span></button></li>`; }).join('')}</ul></div>`;
}
export function select(code, { focus = false, move = true } = {}) {
  const a = byCode[code];
  if (!a) return;
  const previous = selected;
  selected = code;
  for (const c of [previous, code]) if (c) pins.get(c).setIcon(pinIcon(byCode[c]));
  const open = (title, body) => `<section class="q"><h3>${title}</h3>${body}</section>`;
  const more = (title, kind, body) => `<details class="q"><summary>${title}${kind ? tag(kind) : ''}</summary>${body}</details>`;
  $('panel').innerHTML = `<header class="p-head"><span class="code">${a.iata}</span><div><h3>${esc(a.name)}</h3><p>${esc(a.city)}, ${esc(a.country)}</p></div><button type="button" id="close-panel">Close</button></header>
    <div class="acts plan-from"><button type="button" class="btn" data-plan="connection" data-code="${a.iata}">Connect here</button><button type="button" class="btn alt" data-plan="departure" data-code="${a.iata}">Depart from here</button></div>
    ${open('Busiest days', daysBlock(a))}
    ${open('Arrival advice', adviceBlock(a))}
    ${open('Security waiting times', waitBlock(a))}
    ${more('Festive forecast 2026', 'Forecast', forecastBlock(a))}
    ${a.country === 'United States' ? more('Immigration waits last Christmas', 'Actual', immigrationBlock(a)) : ''}
    ${more('Punctuality last December', 'Actual', delayBlock(a))}
    ${more('Size and world rank', 'Actual', rankBlock(a))}
    ${more('Recent traffic and seats', '', seatsBlock(a))}`;
  $('panel').scrollTop = 0;
  $('close-panel').onclick = () => { selected = null; pins.get(code).setIcon(pinIcon(a)); history.replaceState(null, '', location.pathname + location.search); welcome(); };
  history.replaceState(null, '', `#airport=${code}`);
  if (!visible().includes(a)) { $('filters').reset(); applyFilters(); }
  if (move) moveMap(() => map.setView([a.lat, a.lon], Math.max(map.getZoom(), 5), { animate: !matchMedia('(prefers-reduced-motion: reduce)').matches }));
  if (focus) {
    $('panel').focus({ preventScroll: true });
    (innerWidth <= 1000 ? $('panel') : $('airports')).scrollIntoView({ block: 'start' });
  }
}
export function setupExplorer() {
  buildMap();
  setupFilters();
  applyFilters();
  setupSearch();
  welcome();
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) select(b.dataset.go, { focus: true }); });
}
