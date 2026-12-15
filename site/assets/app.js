// Christmas Airport Traffic Explorer 2026. Plain JavaScript, no build step.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const int = (n) => n.toLocaleString('en-GB');
const millions = (n) => `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}m`;
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;
const asDate = (iso) => new Date(`${iso}T12:00:00Z`);
const fmt = (iso, options) => asDate(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
const dayMonth = (iso) => fmt(iso, { day: 'numeric', month: 'short' });
const longDay = (iso) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' });
const monthYear = (ym) => fmt(`${ym}-01`, { month: 'long', year: 'numeric' });
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const SERIES = ['#338ced', '#e76624', '#00a888'];
const NA = '<p class="na">Unavailable: no reliable, reusable figure was found.</p>';

let airports, insights, byCode, map, cluster, selected = null;
const pins = new Map();

const link = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
function cite(id, extra = '') {
  const s = insights.sources[id];
  return `<p class="source">Source: ${link(s.url, s.publisher)}${extra}. Checked ${fmt(s.accessed, { day: 'numeric', month: 'long', year: 'numeric' })}.</p>`;
}
const tag = (text) => `<span class="tag">${text}</span>`;

/* ---------- Map ---------- */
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
  const region = $('f-region').value, country = $('f-country').value, size = +$('f-size').value, data = $('f-data').value;
  const has = {
    '': () => true, forecast: (a) => a.forecast, live: (a) => a.security_kind === 'live', seats: (a) => a.bts,
    delay: (a) => a.on_time_departures_dec_2025 !== null || a.eurocontrol?.dec_2025_delay_minutes != null,
  }[data];
  return airports.filter((a) => (!region || a.region === region) && (!country || a.country === country) && a.passengers_2025 >= size && has(a));
}
function applyFilters() {
  const shown = visible();
  cluster.clearLayers();
  cluster.addLayers(shown.map((a) => pins.get(a.iata)));
  $('count').textContent = shown.length ? `${shown.length} of ${airports.length} airports` : 'No airports match. Try fewer filters.';
}
function fillCountries() {
  const region = $('f-region').value, before = $('f-country').value;
  const names = [...new Set(airports.filter((a) => !region || a.region === region).map((a) => a.country))].sort();
  $('f-country').innerHTML = '<option value="">All countries</option>' + names.map((n) => `<option>${esc(n)}</option>`).join('');
  $('f-country').value = names.includes(before) ? before : '';
}
function setupFilters() {
  const regions = [...new Set(airports.map((a) => a.region))].sort();
  const options = regions.map((r) => `<option>${esc(r)}</option>`).join('');
  $('f-region').insertAdjacentHTML('beforeend', options);
  $('rank-region').insertAdjacentHTML('beforeend', options);
  fillCountries();
  $('filters').addEventListener('submit', (e) => e.preventDefault());
  $('filters').addEventListener('change', (e) => {
    if (e.target.id === 'f-region') fillCountries();
    applyFilters();
    const shown = visible();
    if (shown.length && shown.length < airports.length) moveMap(() => map.fitBounds(L.latLngBounds(shown.map((a) => [a.lat, a.lon])).pad(0.25), { maxZoom: 5 }));
    else fitWorld();
  });
  $('filters').addEventListener('reset', () => setTimeout(() => { fillCountries(); applyFilters(); fitWorld(); }));
}
function searchAirports(text) {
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
    : 'Average waiting time unavailable. No live waiting-time page was confirmed for this airport.';
  return `<p>${lead}</p>${a.security_url ? `<div class="acts"><a class="btn" href="${esc(a.security_url)}" target="_blank" rel="noopener">${text}</a></div>` : ''}`;
}
function adviceBlock(a) {
  let html = a.advice ? `<p>${esc(a.advice.text)}</p>${cite(a.advice.source)}`
    : a.country === 'United States' ? `<p>No airport-specific advice was captured. TSA says times vary by airport and date, so ask your airline, and allow time for parking, check-in and screening.</p>${cite('tsa_faq')}`
      : '<p class="na">No published arrival advice was captured for this airport. Check with the airport and your airline.</p>';
  if (a.website) html += `<div class="acts"><a class="btn alt" href="${esc(a.website)}" target="_blank" rel="noopener">Official airport website</a></div>${a.website_check === 'unverified' ? '<p class="source">This address could not be reached when the links were checked.</p>' : ''}`;
  else html += '<p class="source">Official website link unavailable: no address could be verified.</p>';
  return html;
}
function welcome() {
  const picks = ['LHR', 'DXB', 'SEA', 'SYD', 'GVA', 'GUA'];
  $('panel').innerHTML = `<div class="welcome"><h2>Choose an airport</h2><p>Search above or select a marker to see festive forecasts, last year's pattern and official links.</p>
    <ul>${picks.map((c) => { const a = byCode[c]; return `<li><button type="button" data-go="${c}"><b>${c}</b><span>${esc(a.city)}</span><span>${a.forecast?.peak_dates.length ? `Peak ${dayMonth(a.forecast.peak_dates[0])}` : `${millions(a.passengers_2025)} in 2025`}</span></button></li>`; }).join('')}</ul></div>`;
}
function select(code, { focus = false, move = true } = {}) {
  const a = byCode[code];
  if (!a) return;
  const previous = selected;
  selected = code;
  for (const c of [previous, code]) if (c) pins.get(c).setIcon(pinIcon(byCode[c]));
  const section = (title, kind, body) => `<section class="q"><h3>${title}${kind ? tag(kind) : ''}</h3>${body}</section>`;
  $('panel').innerHTML = `<header class="p-head"><span class="code">${a.iata}</span><div><h2>${esc(a.name)}</h2><p>${esc(a.city)}, ${esc(a.country)}</p></div><button type="button" id="close-panel">Close</button></header>
    ${section('How busy is it expected to be?', 'Forecast', forecastBlock(a))}
    ${section('Which days are busiest?', '', daysBlock(a))}
    ${section('Is it among the world’s busiest?', 'Actual', rankBlock(a))}
    ${section('Where can I check waiting times?', '', waitBlock(a))}
    ${section('What does the airport recommend?', '', adviceBlock(a))}
    ${section('How punctual was it last December?', 'Actual', delayBlock(a))}
    ${section('Recent traffic and capacity', '', seatsBlock(a))}`;
  $('panel').scrollTop = 0;
  $('close-panel').onclick = () => { selected = null; pins.get(code).setIcon(pinIcon(a)); history.replaceState(null, '', location.pathname + location.search); welcome(); };
  history.replaceState(null, '', `#airport=${code}`);
  if (!visible().includes(a)) { $('filters').reset(); fillCountries(); applyFilters(); }
  if (move) moveMap(() => map.setView([a.lat, a.lon], Math.max(map.getZoom(), 5), { animate: !matchMedia('(prefers-reduced-motion: reduce)').matches }));
  if (focus) {
    $('panel').focus({ preventScroll: true });
    (innerWidth <= 1000 ? $('panel') : $('map-section')).scrollIntoView({ block: 'start' });
  }
}

/* ---------- Findings ---------- */
function drawFindings() {
  const t = insights.tsa, dxb = byCode.DXB, euro = airports.filter((a) => a.eurocontrol);
  const friday = euro.filter((a) => a.eurocontrol.season_peak_date === '2025-12-19');
  const hours = insights.punctuality_by_hour, h = (k) => hours.values[hours.labels.indexOf(k)];
  const items = [
    [signed(dxb.forecast.change_pct), `Dubai, the world's second-busiest airport in 2025, expects ${dxb.forecast.total / 1e6} million passengers this December, against a record 8.7 million last year.`, 'dxb_nonrev'],
    [signed(t.month_to_date_change_pct), `US airport screening from 1 to ${dayMonth(t.latest_date)} is down on the same weekdays last year: ${millions(t.month_to_date_2026)} passengers against ${millions(t.matched_days_2025)}.`, 'tsa_volumes'],
    [signed(byCode.GVA.forecast.peak_uplift_pct), 'Geneva says its peak Saturdays could exceed 80,000 passengers. That is at least this far above its average 2025 day, the widest gap among the airports compared here.', 'zrh_bluewin'],
    [`${friday.length} of ${euro.length}`, 'European airports analysed had their busiest day of last season on Friday 19 December 2025. The matching Friday this year is 18 December.', 'eurocontrol_traffic'],
    [`${h('06:00')}%`, `of flights scheduled between 06:00 and 06:59 left large US airports on time last December. Between 20:00 and 20:59 it was ${h('20:00')}%.`, 'dot_atcr'],
    ['4.2m seats', 'are scheduled to leave US airports on each of the four days before Christmas Eve, according to Hopper. It expects 24, 25 and 31 December and 1 January to be the quietest days.', 'hopper'],
  ];
  $('findings-list').innerHTML = items.map(([n, text, src]) => `<article><strong>${n}</strong><p>${text}</p>${cite(src)}</article>`).join('');
}

/* ---------- Calendar ---------- */
function drawCalendar() {
  const days = [];
  for (let d = asDate('2026-12-13'); d <= asDate('2027-01-04'); d = new Date(+d + 864e5)) days.push(d.toISOString().slice(0, 10));
  const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const cell = (d, kind) => `<td>${kind ? `<span class="cell ${kind}" title="${longDay(d)}"></span><span class="sr">${{ peak: 'Peak', span: 'Forecast period', quiet: 'Quiet' }[kind]}</span>` : ''}</td>`;
  const rows = airports.filter((a) => a.forecast?.peak_dates.length).sort((a, b) => a.forecast.peak_dates[0].localeCompare(b.forecast.peak_dates[0]) || a.iata.localeCompare(b.iata));
  const hopper = { peak: ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'], quiet: ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01'] };
  $('cal').innerHTML = `<caption class="sr">Published peak days by airport, 13 December 2026 to 4 January 2027</caption>
    <thead><tr><th scope="col"><span class="sr">Airport</span></th>${days.map((d) => `<th scope="col" class="${d === today ? 'today' : d.endsWith('12-25') ? 'xmas' : ''}">${fmt(d, { weekday: 'short' }).slice(0, 2)}<br>${+d.slice(8)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((a) => { const f = a.forecast; return `<tr><th scope="row"><button type="button" data-go="${a.iata}"><b>${a.iata}</b>${esc(a.city)}</button></th>${days.map((d) => cell(d, f.peak_dates.includes(d) ? 'peak' : f.period && d >= f.period[0] && d <= f.period[1] ? 'span' : '')).join('')}</tr>`; }).join('')}
    <tr class="ctx"><th scope="row"><b>US</b>All airports</th>${days.map((d) => cell(d, hopper.peak.includes(d) ? 'peak' : hopper.quiet.includes(d) ? 'quiet' : '')).join('')}</tr></tbody>`;
  $('cal-source').innerHTML = `Select an airport for its source and full forecast. US outlook: ${link(insights.sources.hopper.url, 'Hopper, December 2026')}.`;
}

/* ---------- Bars ---------- */
const bar = (a, width, label, rank = '') => `<li><button type="button" data-go="${a.iata}">${rank}<b>${a.iata}</b><span class="name">${esc(rank ? a.name : a.city)}</span><span class="track"><i style="width:calc((100% - 90px) * ${width.toFixed(4)})"></i><em>${label}</em></span></button></li>`;
function drawUplift() {
  const rows = airports.filter((a) => a.forecast?.peak_uplift_pct != null).sort((a, b) => b.forecast.peak_uplift_pct - a.forecast.peak_uplift_pct);
  const max = rows[0].forecast.peak_uplift_pct;
  $('uplift-bars').innerHTML = rows.map((a) => bar(a, a.forecast.peak_uplift_pct / max, signed(a.forecast.peak_uplift_pct))).join('');
}
function drawRanking() {
  const region = $('rank-region').value;
  const ranked = airports.filter((a) => a.global_rank && (!region || a.region === region));
  const rows = ranked.slice(0, 10);
  $('rank-bars').innerHTML = rows.map((a, i) => bar(a, a.passengers_2025 / airports[0].passengers_2025, millions(a.passengers_2025), `<span class="n">${i + 1}</span>`)).join('');
  const short = region && ranked.length < 10 ? ` Only ${ranked.length} ${esc(region)} airport${ranked.length > 1 ? 's are' : ' is'} in the global top 50, so the list stops there.` : '';
  $('rank-note').innerHTML = `Source: ${link(insights.sources.wikipedia_2025.url, 'Wikipedia, citing ACI and airport operators')} (CC BY-SA 4.0).${short}`;
}

/* ---------- Charts ---------- */
function chartDefaults() {
  Chart.defaults.font.family = 'B612, system-ui, sans-serif';
  Chart.defaults.font.size = 12;
  Chart.defaults.color = token('--muted');
  Chart.defaults.maintainAspectRatio = false;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;
  Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: token('--raised'), borderColor: token('--control'), borderWidth: 1, titleColor: token('--text'), bodyColor: token('--text'), padding: 10, boxPadding: 5 });
  Object.assign(Chart.defaults.plugins.legend, { align: 'start' });
  Object.assign(Chart.defaults.plugins.legend.labels, { usePointStyle: true, pointStyle: 'line', color: token('--text') });
}
const grid = { color: '#263b5c', drawTicks: false }, noGrid = { display: false };
const line = (label, data, color) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBorderColor: token('--surface'), tension: 0, spanGaps: false });

function drawUS() {
  const t = insights.tsa, p = insights.punctuality_by_hour;
  $('tsa-sub').textContent = `Matched by weekday. 2026 data runs to ${dayMonth(t.latest_date)}`;
  new Chart($('tsa-chart'), {
    type: 'line',
    data: { labels: t.dates_2026.map(dayMonth), datasets: [line('December 2026', t.values_2026, SERIES[0]), line('December 2025 (same weekday)', t.values_2025, SERIES[1])] },
    options: {
      interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: noGrid, ticks: { maxTicksLimit: 7, maxRotation: 0 } }, y: { grid, border: { display: false }, ticks: { callback: (v) => `${(v / 1e6).toFixed(1)}m`, maxTicksLimit: 6 } } },
      plugins: { tooltip: { callbacks: { title: (i) => fmt(t.dates_2026[i[0].dataIndex], { weekday: 'long' }), label: (i) => `${dayMonth(i.datasetIndex ? t.dates_2025[i.dataIndex] : t.dates_2026[i.dataIndex])} ${(i.datasetIndex ? t.dates_2025 : t.dates_2026)[i.dataIndex].slice(0, 4)}: ${int(i.raw)}` } } },
    },
  });
  $('tsa-table').innerHTML = `<thead><tr><th scope="col">2026 date</th><th scope="col">Passengers</th><th scope="col">2025 date</th><th scope="col">Passengers</th></tr></thead><tbody>${t.dates_2026.map((d, i) => `<tr><th scope="row">${longDay(d)}</th><td>${t.values_2026[i] === null ? 'Not yet published' : int(t.values_2026[i])}</td><td>${longDay(t.dates_2025[i])}</td><td>${int(t.values_2025[i])}</td></tr>`).join('')}</tbody>`;
  new Chart($('hour-chart'), {
    type: 'bar',
    data: { labels: p.labels.map((l) => (l.length > 5 ? 'Night' : l)), datasets: [{ data: p.values, backgroundColor: SERIES[0], borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 24, categoryPercentage: 0.9, barPercentage: 0.85 }] },
    options: {
      interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: noGrid, ticks: { maxRotation: 0, autoSkipPadding: 12 } }, y: { min: 0, max: 100, grid, border: { display: false }, ticks: { callback: (v) => `${v}%`, stepSize: 25 } } },
      plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { title: (i) => `Scheduled ${p.labels[i[0].dataIndex].length > 5 ? p.labels[i[0].dataIndex] : `${p.labels[i[0].dataIndex]} to ${p.labels[i[0].dataIndex].slice(0, 2)}:59`}`, label: (i) => `${i.raw}% left on time` } } },
    },
  });
  $('hour-table').innerHTML = `<thead><tr><th scope="col">Scheduled departure hour</th><th scope="col">Left on time</th></tr></thead><tbody>${p.labels.map((l, i) => `<tr><th scope="row">${l}</th><td>${p.values[i]}%</td></tr>`).join('')}</tbody>`;
}

/* ---------- Comparison ---------- */
let compareChart;
function setupCompare() {
  const options = [...airports].sort((a, b) => a.city.localeCompare(b.city)).map((a) => `<option value="${a.iata}">${esc(a.name.includes(a.city) ? a.name : `${a.city}, ${a.name}`)} (${a.iata})</option>`).join('');
  $('pickers').innerHTML = ['LHR', 'LGW', 'LTN'].map((c, i) => `<label>Airport ${i + 1}<select data-pick>${i === 2 ? '<option value="">None</option>' : ''}${options}</select></label>`).join('');
  const picks = [...document.querySelectorAll('[data-pick]')];
  ['LHR', 'LGW', 'LTN'].forEach((c, i) => { picks[i].value = c; picks[i].onchange = drawCompare; });
  drawCompare();
}
function drawCompare() {
  const picks = [...document.querySelectorAll('[data-pick]')].map((s) => s.value);
  const chosen = picks.map((c, slot) => ({ a: byCode[c], slot })).filter(({ a }, i) => a && picks.indexOf(a.iata) === i);
  const na = '<span class="na">Unavailable</span>';
  const rows = [
    ['Passengers, 2025', (a) => int(a.passengers_2025)],
    ['Change on 2024', (a) => (a.passengers_yoy === null ? na : signed(a.passengers_yoy))],
    ['World rank, 2025', (a) => (a.global_rank ? `#${a.global_rank}` : 'Outside top 50')],
    ['Published 2026 peak days', (a) => (a.forecast?.peak_dates.length ? a.forecast.peak_dates.map(dayMonth).join(', ') : na)],
    ['Forecast on the peak day', (a) => (a.forecast?.peak_value ? `${int(a.forecast.peak_value)} ${a.forecast.peak_unit}` : na)],
    ['Busiest day last season, by flights', (a) => (a.eurocontrol ? `${longDay(a.eurocontrol.season_peak_date)} (${int(a.eurocontrol.season_peak_flights)})` : na)],
    ['Average pre-departure delay, December 2025', (a) => (a.eurocontrol?.dec_2025_delay_minutes != null ? `${a.eurocontrol.dec_2025_delay_minutes} minutes` : na)],
    ['On-time departures, December 2025', (a) => (a.on_time_departures_dec_2025 !== null ? `${a.on_time_departures_dec_2025}%` : na)],
    ['Departing seats, December 2025', (a) => (a.bts ? int(a.bts.dec_2025_seats) : na)],
    ['Waiting times', (a) => (a.security_kind === 'live' ? link(a.security_url, 'Official live page') : na)],
  ];
  $('cmp').innerHTML = `<caption class="sr">Comparison of selected airports</caption><thead><tr><td></td>${chosen.map(({ a }) => `<th scope="col">${esc(a.name)}</th>`).join('')}</tr></thead><tbody>${rows.map(([name, get]) => `<tr><th scope="row">${name}</th>${chosen.map(({ a }) => `<td>${get(a)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  const plotted = chosen.filter(({ a }) => a.eurocontrol), missing = chosen.filter(({ a }) => !a.eurocontrol);
  compareChart?.destroy();
  compareChart = null;
  document.querySelector('#cmp-figure .canvas').hidden = !plotted.length;
  $('cmp-note').textContent = missing.length ? `Daily flights are unavailable for ${missing.map(({ a }) => a.city).join(' and ')}. This dataset covers selected European airports only.` : '';
  if (!plotted.length) return;
  compareChart = new Chart($('cmp-chart'), {
    type: 'line',
    data: { labels: insights.season_days.map(dayMonth), datasets: plotted.map(({ a, slot }) => line(a.name, a.eurocontrol.season_daily_flights, SERIES[slot])) },
    options: {
      interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: noGrid, ticks: { maxTicksLimit: 8, maxRotation: 0 } }, y: { beginAtZero: true, grid, border: { display: false }, ticks: { maxTicksLimit: 6 } } },
      plugins: { tooltip: { callbacks: { title: (i) => longDay(insights.season_days[i[0].dataIndex]), label: (i) => `${i.dataset.label}: ${int(i.raw)} flights` } } },
    },
  });
}

/* ---------- Sources and start-up ---------- */
function drawSources() {
  $('snapshot').textContent = fmt(insights.snapshot_date, { day: 'numeric', month: 'long', year: 'numeric' });
  $('src').innerHTML = `<thead><tr><th scope="col">Source</th><th scope="col">Used for</th><th scope="col">Type</th><th scope="col">Terms</th></tr></thead><tbody>${Object.values(insights.sources).map((s) => `<tr><td>${link(s.url, s.publisher)}<br><span class="na">${esc(s.title)}</span></td><td>${esc(s.used_for)}</td><td>${esc(s.kind)}</td><td>${esc(s.licence)}</td></tr>`).join('')}</tbody>`;
  document.querySelectorAll('[data-src]').forEach((el) => { el.outerHTML = cite(el.dataset.src); });
}
async function load(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}
async function start() {
  [airports, insights] = await Promise.all([load('data/airports.json'), load('data/insights.json')]);
  byCode = Object.fromEntries(airports.map((a) => [a.iata, a]));
  buildMap();
  setupFilters();
  applyFilters();
  setupSearch();
  welcome();
  drawFindings();
  drawCalendar();
  drawUplift();
  drawRanking();
  $('rank-region').onchange = drawRanking;
  chartDefaults();
  await document.fonts.ready;
  drawUS();
  setupCompare();
  drawSources();
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) select(b.dataset.go, { focus: true }); });
  const fromHash = () => { const m = /^#airport=([A-Za-z]{3})$/.exec(location.hash); if (m) select(m[1].toUpperCase(), { focus: true }); };
  addEventListener('hashchange', fromHash);
  fromHash();
}
start().catch((error) => {
  console.error(error);
  $('panel').innerHTML = '<p class="error">The airport data could not be loaded. Refresh the page to try again.</p>';
});
