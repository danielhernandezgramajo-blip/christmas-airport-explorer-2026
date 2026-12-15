// Christmas Travel Planner 2026: home page. Connects the two planners, the map and the journey cards.
import { $, esc, int, fmt, longDay, link, loadData, airports, insights, planner, byCode } from './common.js';
import { LEVELS, assessConnection, band, clock, duration, fromHash, planDeparture, toHash, validate } from './planner.js';
import { searchAirports, select, setupExplorer } from './explore.js';
import { drawCard } from './card.js';

const ICONS = {
  comfortable: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', reasonable: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', tight: '<path d="M12 6v7M12 17.5v.01"/>',
  high: '<path d="M12 6v7M12 17.5v.01"/>', impossible: '<path d="M7 7l10 10M17 7L7 17"/>', open: '<path d="M9 9.5a3 3 0 115 2.2c-1.2.9-2 1.4-2 2.8M12 18v.01"/>',
  leave: '<path d="M3 17h18M4 12l3 1 11-3.5a1.8 1.8 0 00-1-3.4L12 7.5 6.5 4 5 4.5l3.2 4.2L5.5 9.5 4 8.5z"/>',
  immigration: '<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M9 17h6"/>',
  bags: '<rect x="5" y="8" width="14" height="12" rx="2"/><path d="M9 8V5a1 1 0 011-1h4a1 1 0 011 1v3M9 12v4M15 12v4"/>',
  checkin: '<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M14 6v12M8 10h3M8 14h3"/>',
  security: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  walk: '<circle cx="13" cy="4.5" r="1.5"/><path d="M9 21l3-6-2-3 1-5 4 3 3 1M12 15l3 6M10 8l-3 3"/>',
  gate: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', home: '<path d="M4 11l8-7 8 7M6 10v10h12V10"/>', plane: '<path d="M12 2c1 0 1.5 1.5 1.5 3v4L21 14v2l-7.5-2.5V18l2.5 2v1.5L12 20.5 8 21.5V20l2.5-2v-4.5L3 16v-2l7.5-5V5C10.5 3.5 11 2 12 2z"/>',
};
const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const badge = (kind) => ({
  observed: '<span class="ev seen">Measured last Christmas</span>', advice: '<span class="ev rule">Official advice</span>', rule: '<span class="ev rule">Published rule</span>',
  yours: '<span class="ev own">Your figure</span>', none: '<span class="ev none">No published time</span>',
}[kind]);
const source = (id) => (id ? link(insights.sources[id].url, insights.sources[id].publisher) : '');
const short = (a) => `${a.city} (${a.iata})`;
const label = (a) => `${a.name.includes(a.city) ? a.name : `${a.city}, ${a.name}`} (${a.iata})`;
const shareBase = () => location.href.split('#')[0];
let current = { connection: null, departure: null };

/* ---------- Form helpers ---------- */
const picked = (name) => document.querySelector(`input[name=${name}]:checked`)?.value;
const pick = (name, value) => { const el = document.querySelector(`input[name=${name}][value="${value}"]`); if (el) el.checked = true; };
/** Returns a covered airport's code, any other three-letter code, '' for blank, or null when the text is not recognised. */
function readAirport(id) {
  const text = $(id).value.trim();
  if (!text) return '';
  const code = /\(([A-Z]{3})\)$/.exec(text)?.[1] ?? (/^[a-z]{3}$/i.test(text) ? text.toUpperCase() : null);
  if (code) return code;
  return searchAirports(text)[0]?.iata ?? null;
}
const writeAirport = (id, code) => { $(id).value = !byCode[code] ? code ?? '' : /-(from|to)$/.test(id) ? short(byCode[code]) : label(byCode[code]); };
function showError(view, message) {
  const box = $(`${view}-error`);
  box.textContent = message ?? '';
  box.hidden = !message;
}
const number = (id) => ($(id).value.trim() === '' ? null : Math.max(0, Math.min(999, Math.round(+$(id).value))));

/* ---------- Connection ---------- */
function readConnection() {
  const mode = picked('mode'), h = $('c-hours').value, m = $('c-mins').value;
  return {
    from: readAirport('c-from'), via: readAirport('c-via'), to: readAirport('c-to'), date: $('c-date').value, arr: $('c-arr').value, mode, dep: $('c-dep').value,
    layover: h === '' && m === '' ? null : +h * 60 + +m, type: $('c-type').value, ticket: picked('ticket'), bags: picked('bags'), passport: picked('passport'),
    recheck: $('c-recheck').value, terminals: $('c-terminals').value, precleared: $('c-precleared').checked, gate: number('c-gate'), own: number('c-own'),
  };
}
function writeConnection(input) {
  for (const key of ['from', 'via', 'to']) writeAirport(`c-${key}`, input[key]);
  if (input.date) $('c-date').value = input.date;
  $('c-arr').value = input.arr ?? '';
  $('c-dep').value = input.dep ?? '';
  pick('mode', input.mode ?? 'time');
  $('c-hours').value = input.layover ? Math.floor(input.layover / 60) : '';
  $('c-mins').value = input.layover ? input.layover % 60 : '';
  $('c-type').value = input.type ?? 'DD';
  for (const [name, fallback] of [['ticket', 'single'], ['bags', 'none'], ['passport', 'other']]) pick(name, input[name] ?? fallback);
  $('c-recheck').value = input.recheck ?? 'unknown';
  $('c-terminals').value = input.terminals ?? 'unknown';
  $('c-precleared').checked = !!input.precleared;
  $('c-gate').value = input.gate ?? '';
  $('c-own').value = input.own ?? '';
  syncForm();
}
let typeTouched = false;
function syncForm() {
  const a = byCode[readAirport('c-via')], duration = picked('mode') === 'duration';
  $('dep-field').hidden = duration;
  $('layover-field').hidden = !duration;
  const usArrival = a?.country === 'United States' && $('c-type').value[0] === 'I';
  $('passport-field').hidden = !usArrival;
  $('precleared-field').hidden = !usArrival;
}
// When all the airports are known, their countries say whether each flight is domestic.
function inferType() {
  if (typeTouched) return;
  const [from, via, to] = ['c-from', 'c-via', 'c-to'].map((id) => byCode[readAirport(id)]?.country);
  if (!via || !(from || to)) return;
  const now = $('c-type').value;
  $('c-type').value = (from ? (from === via ? 'D' : 'I') : now[0]) + (to ? (to === via ? 'D' : 'I') : now[1]);
}

function bars(r) {
  const scale = Math.max(r.minutes, 1), width = (n) => `style="width:${(100 * Math.max(0, n)) / scale}%"`;
  const rows = r.scenarios.map((s) => {
    const delay = Math.min(s.delay, r.minutes), queue = Math.min(s.immigration, r.minutes - delay), left = Math.max(0, s.left), gate = r.minutes - delay - queue - left;
    return `<li><div class="s-head"><span>${s.name}${r.queue ? `, ${s.queueName} queue` : ''}</span><strong class="${s.left <= 0 ? 'short' : ''}">${s.left > 0 ? `${duration(s.left)} left` : `${s.left === 0 ? 'No time left' : `Short by ${duration(s.left)}`}`}</strong></div>
      <div class="runway" aria-hidden="true"><i class="b-delay" ${width(delay)}></i><i class="b-queue" ${width(queue)}></i><i class="b-left" ${width(left)}></i><i class="b-gate" ${width(gate)}></i></div></li>`;
  }).join('');
  return `<ul class="scenarios">${rows}</ul><p class="key"><span><i class="k b-delay"></i>Delay</span>${r.queue ? '<span><i class="k b-queue"></i>Immigration</span>' : ''}<span><i class="k b-left"></i>Time left</span><span><i class="k b-gate"></i>Gate closed</span></p>`;
}
function stageList(r) {
  return `<ol class="stages"><li class="end">${icon('plane')}<div><div class="st"><b>Land</b><time>${clock(r.arrive)}</time></div></div></li>${r.stages.map((s) => `<li class="${s.evidence}">${icon(s.id)}<div><div class="st"><b>${s.name}</b>${s.time ? `<time>${s.time}</time>` : ''}</div>${s.detail ? `<p>${esc(s.detail)}</p>` : ''}${s.covered ? '<span class="ev own">In your allowance</span>' : s.evidence === 'none' && s.time ? '' : badge(s.evidence)}${s.source ? ` <span class="src">${source(s.source)}</span>` : ''}</div></li>`).join('')}<li class="end">${icon('plane')}<div><div class="st"><b>Departure</b><time>${clock(r.depart)}${r.overnight ? '<small>next day</small>' : ''}</time></div></div></li></ol>`;
}
function coverage(r, a) {
  const d = r.arrivals, items = [];
  if (d?.kind === 'bands') items.push([true, `Arrival delays at ${a.iata}`, `Most arrivals were ${band(d.p50)}. ${d.over15}% were over 15 min late, ${d.over30}% over 30 and ${d.over60}% over an hour. 1 in 10 were at least ${d.p90[0]} min late. ${int(d.n)} flights, December 2025 and January 2026.`, d.source]);
  else if (d) items.push([true, `Arrival delays at ${a.iata}`, `${d.onTime}% of domestic flights arrived less than 15 minutes late in December 2025. Longer delays are not broken down.`, d.source]);
  else items.push([false, `Arrival delays at ${a.iata}`, 'No open figures were found for this type of flight.']);
  if (r.controlled) items.push(r.queue ? [true, 'Immigration waits', `${int(r.queue.n)} passengers${r.queueHour ? ` arriving between ${r.queueHour}:00 and ${r.queueHour}:59` : ', all hours'}, 15 December 2025 to 5 January 2026.`, 'cbp_awt'] : [false, 'Passport control waits', 'Not published for this airport.']);
  if (!r.separate) items.push(r.minimum ? [true, 'Connection time guidance', r.local.text, r.local.source] : [false, 'Connection time guidance', r.local ? r.local.text : 'No published figure found. Your airline sets the minimum for your ticket.', r.local?.source]);
  if (r.separate) items.push(r.advice ? [true, 'Advice on arriving early', `${duration(r.advice.minutes)} before departure${r.advice.specific ? '' : '. General advice, not specific to this airport'}.`, r.advice.source] : [false, 'Advice on arriving early', 'None found for this airport.']);
  items.push([false, 'Security and walking times', 'No open, reusable figures exist, so none are estimated.']);
  const have = items.filter(([ok]) => ok).length, level = have >= 3 ? 'Good' : have === 2 ? 'Partial' : 'Limited';
  return { level, have, total: items.length, html: `<ul class="cover">${items.map(([ok, name, text, src]) => `<li class="${ok ? 'yes' : 'no'}"><b>${name}</b><span>${ok ? 'Available' : 'Not available'}</span><p>${esc(text)}${src ? ` ${source(src)}` : ''}</p></li>`).join('')}</ul>` };
}
const officialLinks = (a) => [a.website && link(a.website, `${a.iata} official website`), a.security_url && a.security_url !== a.website && link(a.security_url, a.security_kind === 'live' ? `${a.iata} live security waits` : `${a.iata} security page`)].filter(Boolean);
const shareButtons = (view) => `<div class="acts share"><button type="button" class="btn" data-share="${view}">Share</button><button type="button" class="btn alt" data-copy="${view}">Copy link</button><button type="button" class="btn alt" data-image="${view}">Save image</button><span class="said" role="status" id="${view}-said"></span></div>`;

function runConnection({ focus = true } = {}) {
  const input = readConnection();
  const unknown = ['from', 'to'].find((k) => input[k] === null);
  const error = unknown ? `The ${unknown === 'from' ? 'origin' : 'destination'} was not recognised. Use a three-letter airport code or leave it blank.` : validate(input, byCode);
  showError('connection', error);
  if (error) { if (focus) $('connection-error').focus(); return; }
  const a = byCode[input.via], r = assessConnection(input, a, planner), c = coverage(r, a);
  const route = [input.from, input.via, input.to].filter(Boolean);
  current.connection = { url: () => shareBase() + toHash('connection', input), file: `connection-${route.join('-')}`.toLowerCase(),
    card: { kicker: 'My connection', codes: route, date: input.date, level: r.level, verdict: r.level === 'open' ? 'My layover' : LEVELS[r.level], big: duration(r.minutes), bigLabel: `layover at ${a.iata}`, rows: [['Gate closes', clock(r.gateTime)], ['Left if 30 min late', r.scenarios[1].left > 0 ? duration(r.scenarios[1].left) : 'None']], tip: r.tips[0] } };
  $('connection-result').innerHTML = `<div class="verdict ${r.level}">
      <p class="route">${route.map((x) => `<b>${x}</b>`).join('<i aria-label="to">→</i>')}<span>${longDay(input.date)}</span></p>
      <h3 tabindex="-1" id="connection-verdict">${icon(r.level)}${LEVELS[r.level]}</h3>
      <p>${r.reason}</p>
      ${r.separate ? '' : `<div class="own" role="group" aria-label="Your allowance for walking and security"><span>How long do you want for walking${r.collect ? ', bags' : ''} and security?</span>${[20, 30, 45, 60].map((n) => `<button type="button" data-own="${n}" aria-pressed="${r.own === n}">${n} min</button>`).join('')}${r.own !== null ? '<button type="button" data-own="">Clear</button>' : ''}</div>`}
      <dl class="facts"><div><dt>Layover</dt><dd>${duration(r.minutes)}</dd></div><div><dt>Until gate closes</dt><dd>${r.minutes > r.gate ? duration(r.minutes - r.gate) : 'None'}</dd></div><div><dt>Gate closes</dt><dd>${clock(r.gateTime)}</dd></div></dl>
    </div>
    <section><h4>If your first flight is late</h4><p class="sub">Time left for ${r.separate ? 'bags, check-in, security and walking' : `everything without a published time${r.collect ? ', including bags' : ''}`}. These are what-ifs, not predictions.</p>${bars(r)}</section>
    <section><h4>Your steps at ${a.iata}</h4>${stageList(r)}</section>
    <section><h4>What to do</h4><ul class="tips">${r.tips.map((t) => `<li>${t}</li>`).join('')}</ul><p class="links">${officialLinks(a).join('')}</p></section>
    <details class="evidence"><summary>Data coverage: ${c.level} <span>${c.have} of ${c.total} available</span></summary>${c.html}<p class="note">The rating compares your layover with published guidance and recorded waits. It is not a probability of missing your flight. ${link('analytics.html#methodology', 'How it works')}</p></details>
    ${shareButtons('connection')}`;
  finish('connection', input, focus);
}
function finish(view, input, focus) {
  $(`${view}-result`).classList.remove('empty');
  history.replaceState(null, '', toHash(view, input));
  if (!focus) return;
  $(`${view}-verdict`).focus({ preventScroll: true });
  $(innerWidth <= 1000 ? `${view}-result` : view).scrollIntoView({ block: 'start' });
}

/* ---------- Departure ---------- */
const readDeparture = () => ({ at: readAirport('d-at'), date: $('d-date').value, time: $('d-time').value, type: $('d-type').value, bags: picked('dbags'), extra: +$('d-extra').value });
function writeDeparture(input) {
  writeAirport('d-at', input.at);
  syncTypes();
  if (input.date) $('d-date').value = input.date;
  $('d-time').value = input.time ?? '';
  if ([...$('d-type').options].some((o) => o.value === input.type)) $('d-type').value = input.type;
  pick('dbags', input.bags ?? 'none');
  $('d-extra').value = String(input.extra ?? 0);
}
function syncTypes() {
  const a = byCode[readAirport('d-at')], before = $('d-type').value;
  const options = a?.region === 'Europe' ? [['domestic', 'Domestic'], ['short', 'International, within Europe'], ['long', 'International, long-haul']] : [['domestic', 'Domestic'], ['long', 'International']];
  $('d-type').innerHTML = options.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  $('d-type').value = options.some(([v]) => v === before) ? before : 'long';
}
function departureDelays(a, type) {
  const uk = planner.uk[a.iata]?.departures[type === 'domestic' ? 'domestic' : 'international'];
  if (uk && uk.n >= 100) return [`${uk.over15}%`, `of similar flights left over 15 min late. ${uk.over60}% left over an hour late. December 2025 and January 2026.`, 'caa_punctuality'];
  if (a.on_time_departures_dec_2025 !== null) return [`${Math.round(10 * (100 - a.on_time_departures_dec_2025)) / 10}%`, 'of domestic departures left 15 min late or more, or were cancelled, in December 2025.', 'dot_atcr'];
  if (a.eurocontrol?.dec_2025_delay_minutes != null) return [`${a.eurocontrol.dec_2025_delay_minutes} min`, 'average pre-departure delay per flight in December 2025.', 'eurocontrol_delay'];
  return null;
}
function runDeparture({ focus = true } = {}) {
  const input = readDeparture(), a = byCode[input.at], r = planDeparture(input, a, planner);
  showError('departure', r.error);
  if (r.error) { if (focus) $('departure-error').focus(); return; }
  const s = r.advice && insights.sources[r.advice.source], airline = s?.kind.includes('airline');
  const from = !r.advice ? '' : r.advice.specific ? `${airline ? 'Airline advice' : /press|news/i.test(s.kind) ? 'Airport advice, as reported,' : 'Airport advice'} for ${a.iata}` : `No ${a.iata} figure found, so this is general ${a.country === 'United States' ? 'US' : 'airline'} advice`;
  const delays = departureDelays(a, input.type), peaks = a.forecast?.peak_dates ?? [];
  const steps = [
    r.arrive !== null && ['home', 'Arrive at the airport', clock(r.arrive), `${duration(r.advice.minutes)} before departure${r.extra ? `, plus your extra ${r.extra} min` : ''}.`, r.dayBefore],
    input.bags === 'checked' && ['bags', 'Bag drop closes', r.bagBy === null ? 'Check airline' : clock(r.bagBy), r.bagBy === null ? 'No verified deadline found for this airport.' : `${r.rule.airline} example: ${r.rule.bag} min before. Yours may differ. ${source(r.rule.source)}`, r.bagBy < 0],
    ['gate', r.gateBy === null ? 'Gate closes' : 'Be at the gate', r.gateBy === null ? 'Check airline' : clock(r.gateBy), r.gateBy === null ? 'Your boarding pass shows the time.' : `${r.rule.airline} example: ${r.rule.gate} min before. ${source(r.rule.source)}`, r.gateBy < 0],
    ['plane', 'Departure', clock(r.depart), '', false],
  ].filter(Boolean);
  current.departure = { url: () => shareBase() + toHash('departure', input), file: `departure-${a.iata}`.toLowerCase(),
    card: { kicker: 'My departure', codes: [a.iata], date: input.date, level: r.advice ? 'plan' : 'open', verdict: r.advice ? `Be at ${a.iata} by` : 'Ask your airline', big: r.arrive === null ? clock(r.depart) : clock(r.arrive), bigLabel: r.arrive === null ? 'departure' : `for the ${clock(r.depart)} departure${r.dayBefore ? ', the day before' : ''}`, rows: [['Departs', clock(r.depart)], ['Advice', r.advice ? `${duration(r.advice.minutes)} before` : 'Not found']], tip: r.peak ? 'This is a published peak day. Allow for busy roads and car parks.' : 'Check in online and follow the time your airline gives you.' } };
  $('departure-result').innerHTML = `<div class="verdict plan">
      <p class="route"><b>${a.iata}</b><span>${longDay(input.date)}</span></p>
      <h3 tabindex="-1" id="departure-verdict"><small>${r.arrive === null ? 'No verified arrival advice' : 'Be at the airport by'}</small>${r.arrive === null ? 'Ask your airline' : `<strong class="hour">${clock(r.arrive)}</strong>${r.dayBefore ? '<small>the day before</small>' : ''}`}</h3>
      <p>${r.advice ? `${from}: ${source(r.advice.source)}. If your airline gives a different time, follow it.` : `No official advice was found for this type of flight from ${a.iata}.`}</p>
      ${r.peak ? `<p class="peak">Published peak day at ${a.iata}</p>` : ''}
    </div>
    <section><h4>Your timeline</h4><ol class="stages">${steps.map(([id, name, time, text, before]) => `<li class="${id === 'plane' ? 'end' : 'rule'}">${icon(id)}<div><div class="st"><b>${name}</b><time>${time}${before ? '<small>day before</small>' : ''}</time></div>${text ? `<p>${text}</p>` : ''}</div></li>`).join('')}</ol></section>
    <section class="split"><div><h4>Busiest days</h4>${peaks.length ? `<ul class="days">${peaks.map((d) => `<li>${longDay(d)}</li>`).join('')}</ul><p class="source">${source(a.forecast.source)}</p>` : '<p class="na">No published peak days found.</p>'}</div>
    <div><h4>Delays last winter</h4>${delays ? `<p><b class="big">${delays[0]}</b>${delays[1]}</p><p class="source">${source(delays[2])}</p>` : '<p class="na">No open figures found.</p>'}</div></section>
    <section><h4>Before you go</h4><ul class="tips">${a.advice && a.advice.source !== r.advice?.source ? `<li>${esc(a.advice.text)} ${source(a.advice.source)}</li>` : ''}<li>The advised time already includes security. Do not add it twice.</li><li>${a.security_kind === 'live' ? `Check current queues on the ${link(a.security_url, 'official page')} before you leave.` : 'Security waits are not published here. Check with the airport on the day.'}</li></ul><p class="links">${officialLinks(a).join('')}</p></section>
    ${shareButtons('departure')}`;
  finish('departure', input, focus);
}

/* ---------- Sharing ---------- */
const say = (view, text) => { $(`${view}-said`).textContent = text; };
async function imageFile(view) {
  const { card, file } = current[view];
  const blob = await drawCard({ ...card, date: fmt(card.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), address: shareBase().replace(/^https?:\/\//, '').replace(/(index\.html)?$/, '') });
  return new File([blob], `${file}.png`, { type: 'image/png' });
}
async function copyLink(view) {
  const url = current[view].url();
  try { await navigator.clipboard.writeText(url); say(view, 'Link copied'); } catch { say(view, ''); prompt('Copy this link:', url); }
}
async function share(view) {
  if (!navigator.share) return copyLink(view);
  const data = { title: 'Christmas Travel Planner 2026', url: current[view].url() };
  try {
    const files = [await imageFile(view)];
    await navigator.share(navigator.canShare?.({ ...data, files }) ? { ...data, files } : data);
  } catch (error) { if (error.name !== 'AbortError') copyLink(view); }
}
async function saveImage(view) {
  const file = await imageFile(view), a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  say(view, 'Image saved');
}

/* ---------- Start-up ---------- */
const EXAMPLES = {
  connection: { from: 'LHR', via: 'JFK', to: 'MIA', arr: '15:10', dep: '18:00', type: 'ID', ticket: 'single', bags: 'checked', passport: 'other' },
  departure: { at: 'LHR', time: '16:30', type: 'long', bags: 'checked', extra: 0 },
};
const run = { connection: runConnection, departure: runDeparture }, write = { connection: writeConnection, departure: writeDeparture };
function openFromAddress() {
  const airport = /^#airport=([A-Za-z]{3})$/.exec(location.hash), shared = fromHash(location.hash);
  if (airport) select(airport[1].toUpperCase(), { focus: true });
  else if (shared) { typeTouched = true; write[shared.view](shared.input); run[shared.view](); }
}
async function start() {
  const today = new Date(), iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  for (const id of ['c-date', 'd-date']) $(id).value ||= iso > '2026-12-22' ? iso : '2026-12-22';
  await loadData();
  $('airport-list').innerHTML = [...airports].sort((x, y) => x.city.localeCompare(y.city)).map((a) => `<option value="${esc(label(a))}">${esc(a.country)}</option>`).join('');
  setupExplorer();
  syncTypes();
  syncForm();
  for (const view of ['connection', 'departure']) $(`${view}-form`).addEventListener('submit', (e) => { e.preventDefault(); run[view](); });
  $('connection-form').addEventListener('change', (e) => {
    if (e.target.id === 'c-type') typeTouched = true;
    if (['c-from', 'c-via', 'c-to'].includes(e.target.id)) { const code = readAirport(e.target.id); if (byCode[code]) writeAirport(e.target.id, code); inferType(); }
    syncForm();
  });
  $('d-at').addEventListener('change', () => { const code = readAirport('d-at'); if (byCode[code]) writeAirport('d-at', code); syncTypes(); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { plan, code, own, example, share: s, copy, image } = b.dataset;
    if (plan) {
      writeAirport(plan === 'connection' ? 'c-via' : 'd-at', code);
      if (plan === 'connection') { inferType(); syncForm(); } else syncTypes();
      $(plan).scrollIntoView({ block: 'start' });
      $(plan === 'connection' ? 'c-arr' : 'd-time').focus({ preventScroll: true });
    } else if (own !== undefined) { $('c-own').value = own; runConnection({ focus: false }); document.querySelector(`[data-own="${own || 30}"]`)?.focus(); }
    else if (example) { typeTouched = example === 'connection'; write[example](EXAMPLES[example]); run[example](); }
    else if (s) share(s); else if (copy) copyLink(copy); else if (image) saveImage(image);
  });
  addEventListener('hashchange', openFromAddress);
  document.body.dataset.ready = 'yes';
  openFromAddress();
}
start().catch((error) => {
  console.error(error);
  const message = '<p class="error">The airport data could not be loaded. Refresh the page to try again.</p>';
  for (const id of ['panel', 'connection-result', 'departure-result']) $(id).innerHTML = message;
});
