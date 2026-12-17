// Analytics page: rankings, comparisons, charts and sources.
import { $, esc, int, millions, signed, asDate, fmt, dayMonth, longDay, token, SERIES, link, cite, loadData, airports, insights, byCode } from './common.js';
import { countPage } from './count.js';

// Readers who came from the Spanish planner go back to it. This page itself is in English only.
const home = new URLSearchParams(location.search).get('lang') === 'es' ? './?lang=es' : './';
for (const link of document.querySelectorAll('.bar a[href^="./"]')) link.setAttribute('href', link.getAttribute('href').replace('./', home));
countPage('/data');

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
  Chart.defaults.font.family = 'Onest, system-ui, sans-serif';
  Chart.defaults.font.size = 12;
  Chart.defaults.color = token('--muted');
  Chart.defaults.maintainAspectRatio = false;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;
  Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: '#fff', borderColor: token('--control'), borderWidth: 1, titleColor: token('--text'), bodyColor: token('--text'), padding: 10, boxPadding: 5 });
  Object.assign(Chart.defaults.plugins.legend, { align: 'start' });
  Object.assign(Chart.defaults.plugins.legend.labels, { usePointStyle: true, pointStyle: 'line', color: token('--text') });
}
const grid = { color: token('--line'), drawTicks: false }, noGrid = { display: false };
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

async function start() {
  await loadData();
  const regions = [...new Set(airports.map((a) => a.region))].sort();
  $('rank-region').insertAdjacentHTML('beforeend', regions.map((r) => `<option>${esc(r)}</option>`).join(''));
  drawFindings();
  drawCalendar();
  drawUplift();
  drawRanking();
  $('rank-region').onchange = drawRanking;
  drawSources();
  chartDefaults();
  await document.fonts.ready;
  drawUS();
  setupCompare();
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) location.href = `${home}#airport=${b.dataset.go}`; });
}
start().catch((error) => {
  console.error(error);
  $('findings-list').innerHTML = '<p class="error">The airport data could not be loaded. Refresh the page to try again.</p>';
});
