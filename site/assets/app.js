// HolidayFlight home page. Connects the two planners, the map and the journey cards.
import { $, SPANISH, esc, int, fmt, longDay, link, loadPlaces, combobox, searchIn, airports, insights, planner, places, terminals } from './common.js';
import { LEVELS, MAX_DELAY, arrivalRecord, assessConnection, band, buildPlaces, clock, delayAdvice, duration, fromHash, gateLabel, gateText, planDeparture, simulate, toHash, validate } from './planner.js';
import { STATUS, terminalName } from './transit.js';
import { select, setupExplorer } from './explore.js';
import { drawCard } from './card.js';
import { CITIES, startSpanish, tr } from './es.js';
import { countEvent, countPage } from './count.js';

const ICONS = {
  leave: '<path d="M4 20h16M6 20V5h8v15M14 8l5 3v9M10 12h.01"/>',
  immigration: '<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M9 17h6"/>',
  bags: '<rect x="5" y="8" width="14" height="12" rx="2"/><path d="M9 8V5a1 1 0 011-1h4a1 1 0 011 1v3M9 12v4M15 12v4"/>',
  checkin: '<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M14 6v12M8 10h3M8 14h3"/>',
  security: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  customs: '<path d="M5 8h14v12H5zM9 8V5a1 1 0 011-1h4a1 1 0 011 1v3"/><path d="M9 14l2 2 4-4"/>', recheck: '<path d="M6 11h12v9H6zM12 3v6M9.500 6.500L12 9l2.500-2.500"/>', exit: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 12h6M12.500 9l3 3-3 3"/>',
  transfer: '<rect x="6" y="4" width="12" height="13" rx="3"/><path d="M6 11h12M9 20l1.500-3M15 20l-1.500-3M9.500 14h.01M14.500 14h.01"/>',
  walk: '<path d="M4 17h10M4 12h16M15 7l5 5-5 5"/>', gate: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', home: '<path d="M4 11l8-7 8 7M6 10v10h12V10"/>',
};
const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const PLANE = '<svg class="plane" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 12c0-1-1.400-1.600-3-1.600h-4.600L9.200 3H7.300l2.400 7.400H5.400L3.600 8H2.200l1 4-1 4h1.400l1.800-2.400h4.300L7.300 21h1.900l5.200-7.400H19c1.600 0 3-.600 3-1.600z"/></svg>';
const source = (id) => (id ? link(insights.sources[id].url, insights.sources[id].publisher) : '');
const placeLabel = (a) => `${a.city} (${a.iata})`;
/** The card has room for two lines, so a tip is cut at a full stop, not mid-sentence. */
const firstSentence = (text) => /^.*?[.?!](?= [A-Z]|$)/.exec(text)?.[0] ?? text;
// Only the language travels with a link. Anything else in the address, such as a social network's tracking code, is dropped.
const shareBase = () => `${location.origin}${location.pathname.replace(/index\.html$/, '')}${SPANISH ? '?lang=es' : ''}`;
const dataPage = (part = '') => `analytics.html${SPANISH ? '?lang=es' : ''}${part}`;
const current = { connection: null, departure: null };
// Follow-up answers. They start unknown, refine the result, and the passport one is never put in a link.
const UNKNOWN = { ticket: 'unknown', bags: 'unknown', passport: 'unknown', terminals: 'unknown', recheck: 'unknown', precleared: 'unknown', gate: null, type: null, interm: null, outterm: null };
let answers = { ...UNKNOWN }, extras = { bags: 'unknown', extra: 0, type: null }, sim = { delay: 0, pace: 'typical' };

/* ---------- Form helpers ---------- */
let pool = [];
const find = (text) => searchIn(pool, text);
function readPlace(id) {
  const text = $(id).value.trim();
  if (!text) return '';
  const code = /\(([A-Z]{3})\)$/.exec(text)?.[1] ?? (/^[a-z]{3}$/i.test(text) && places[text.toUpperCase()] ? text.toUpperCase() : null);
  return code ?? find(text)[0]?.iata ?? '?';
}
/* Airlines. Those the connecting airport lists come first. */
const airlineLabel = (code) => `${terminals.airlines[code]} (${code})`;
function airlineHits() {
  const here = terminals.airports[readPlace('c-via')]?.airlines ?? {}, reach = (code) => Object.values(terminals.airports).filter((a) => a.airlines?.[code]).length;
  return Object.entries(terminals.airlines).map(([iata, city]) => ({ iata, city, name: city, country: '', here: !!here[iata], reach: reach(iata) })).sort((a, b) => b.here - a.here || b.reach - a.reach || a.city.localeCompare(b.city));
}
const UNSURE = { iata: '?', city: "I don't know" };
const airlineHit = (a) => (a === UNSURE ? `<b>?</b><span>I don't know</span><small>You can still check your connection</small>` : `<b>${a.iata}</b><span>${esc(a.city)}</span><small>${a.here ? `Listed at ${readPlace('c-via')}` : 'Not in our list for this airport'}</small>`);
function readAirline(id) {
  const text = $(id).value.trim();
  if (!text) return undefined;
  const code = /\(([A-Z0-9]{2})\)$/.exec(text)?.[1] ?? text.toUpperCase();
  return terminals.airlines[code] ? code : searchIn(airlineHits(), text)[0]?.iata ?? '?';
}
const writeAirline = (id, code) => { $(id).value = terminals.airlines[code] ? airlineLabel(code) : ''; };
const writePlace = (id, code) => { $(id).value = places[code] ? placeLabel(places[code]) : ''; };
function showError(view, message) {
  $(`${view}-error`).textContent = message ?? '';
  $(`${view}-error`).hidden = !message;
}
const mode = () => document.querySelector('input[name=mode]:checked').value;
function syncMode() { $('times').hidden = mode() === 'duration'; $('length').hidden = mode() !== 'duration'; }
function showTab(view, focus = false) {
  for (const name of ['connection', 'departure']) {
    const on = name === view, tab = $(`tab-${name}`);
    tab.setAttribute('aria-selected', on); tab.tabIndex = on ? 0 : -1;
    $(name).hidden = !on;
    $(`${name}-result`).hidden = !on || !current[name];
    if (on && focus) tab.focus();
  }
}
/** Pressed-button choices. Each carries the answer it sets. */
const chips = (group, name, value, options) => `<div class="chips" role="group" aria-label="${esc(group)}">${options.map(([v, text]) => `<button type="button" data-set="${name}" data-value="${v}" aria-pressed="${String(value) === String(v)}">${text}</button>`).join('')}</div>`;
const question = (text, name, value, options, note = '') => `<div class="q-row"><p>${esc(text)}</p>${chips(text, name, value, options)}${note ? `<p class="fine">${esc(note)}</p>` : ''}</div>`;
const shareBlock = (view, title) => `<section class="send"><div><h3>${title}</h3><p>The link holds airports, dates, times and trip choices. It never includes passport answers.</p></div>
  <div class="acts"><button type="button" class="btn" data-share="${view}">Share</button><button type="button" class="btn alt" data-copy="${view}">Copy link</button><button type="button" class="btn alt" data-image="${view}">Save image</button><span class="said" role="status" id="${view}-said"></span></div></section>`;
const tipList = (tips) => `<ol class="tips">${tips.map((t) => `<li><b>${esc(t.title)}</b><span>${t.html ?? esc(t.text)}</span></li>`).join('')}</ol>`;

/* ---------- Connection ---------- */
function readConnection() {
  const h = $('c-hours').value, m = $('c-mins').value, byLength = mode() === 'duration';
  return { ...answers, from: readPlace('c-from'), via: readPlace('c-via'), to: readPlace('c-to'), date: $('c-date').value, inair: readAirline('c-inair'), outair: readAirline('c-outair'), mode: mode(), arr: $('c-arr').value, dep: $('c-dep').value,
    layover: byLength && (h !== '' || m !== '') ? +h * 60 + +m : null };
}
function writeConnection(input) {
  for (const key of ['from', 'via', 'to']) writePlace(`c-${key}`, input[key]);
  for (const key of ['inair', 'outair']) writeAirline(`c-${key}`, input[key]);
  $('airlines').open = !!(input.inair || input.outair);
  if (input.date) $('c-date').value = input.date;
  $('c-arr').value = input.arr ?? '';
  $('c-dep').value = input.dep ?? '';
  document.querySelector(`input[name=mode][value=${input.mode ?? 'time'}]`).checked = true;
  $('c-hours').value = input.layover ? Math.floor(input.layover / 60) : '';
  $('c-mins').value = input.layover ? input.layover % 60 : '';
  answers = { ...UNKNOWN, ...Object.fromEntries(Object.keys(UNKNOWN).filter((k) => input[k] != null).map((k) => [k, input[k]])) };
  syncMode();
}
function questions(r) {
  const rows = [], know = ['unknown', "Don't know"], end = r.to?.iata ?? 'your final airport';
  rows.push(question('Are both flights on one booking?', 'ticket', answers.ticket, [['single', 'Yes'], ['separate', 'No, separate'], know], r.sameAirline ? 'The same airline on both flights does not always mean one booking.' : ''));
  rows.push(question('Are you checking a bag?', 'bags', answers.bags, [['checked', 'Yes'], ['none', 'No'], know]));
  if (r.preclear) rows.push(question(`Will you clear US immigration in ${r.from.city}?`, 'precleared', answers.precleared, [['yes', 'Yes'], ['no', 'No'], know]));
  if (r.wait) rows.push(question('Do you have a US passport?', 'passport', answers.passport, [['us', 'Yes'], ['other', 'No'], ['unknown', 'Skip']]));
  if (r.checked && !r.usArrival) rows.push(question(`Are your bags tagged to ${end}?`, 'recheck', answers.recheck, [['no', 'Yes'], ['yes', 'No'], know]));
  if (r.move.codes.length !== 1 && (answers.terminals !== 'unknown' || !['same', 'different'].includes(r.move.relation))) rows.push(question('Do you change terminal?', 'terminals', answers.terminals, [['different', 'Yes'], ['same', 'No'], know]));
  return rows.join('');
}
function legs(list, big) {
  return `<div class="legs${list.length === 1 ? ' one' : ''}">${list.map((a, i) => `${i ? `<span class="leg" aria-hidden="true">${PLANE}</span><span class="sr">to</span>` : ''}<div class="${big === a ? 'via' : ''}"><b>${a.iata}</b><small>${esc(a.city)}</small></div>`).join('')}</div>`;
}
const NEED = { maybe: 'May apply', done: 'Done' };
/* Terminals. Expected ones come from the airport's own list; the traveller can always replace them. */
const names = (r, list) => list.map((c) => terminalName(terminals, r.via.iata, c));
const either = (list) => (list.length < 2 ? list.join('') : list.length === 2 ? list.join(' or ') : 'Several possible');
function terminalBox(r, key, side, title, airline) {
  const { codes } = r.move, found = names(r, side.options), several = side.options.length > 1;
  const tag = side.own ? ['own', 'You entered this'] : !side.options.length ? ['none', 'Not known'] : several ? ['maybe', 'Check your booking'] : ['rec', 'Expected, not confirmed'];
  const why = side.own ? (side.expected.length && !side.expected.includes(side.options[0]) ? `The airport lists ${either(names(r, side.expected))} for this airline.` : '') : side.options.length ? (key === 'outterm' && side.note === r.move.arr.note ? '' : side.note ?? '') : side.why === 'unlisted' ? `We found no terminal for ${terminals.airlines[airline]} at ${r.via.iata}.` : 'Add the airline, or choose the terminal.';
  return `<div class="term"><p class="t-top">${title}${tag[0] === 'none' ? '' : `<span class="tag ${tag[0]}">${tag[1]}</span>`}</p><p class="t-name">${found.length ? esc(several ? found.map((n) => n.replace(/^Terminal /, '')).join(' or ').replace(/^/, /^Terminal/.test(found[0]) ? 'Terminal ' : '') : found[0]) : 'Not known'}</p>
    ${airline ? `<p class="t-air">${esc(terminals.airlines[airline])}</p>` : ''}${why ? `<p class="fine">${esc(why)}</p>` : ''}
    <label class="sr" for="t-${key}">${title}: choose the terminal</label><select id="t-${key}" data-term="${key}"><option value="">${side.own ? 'Use the airport\'s list' : side.options.length === 1 ? 'Not right? Choose another' : 'Choose your terminal'}</option>${codes.map((c) => `<option value="${c}"${side.own && side.options[0] === c ? ' selected' : ''}>${esc(terminalName(terminals, r.via.iata, c))}</option>`).join('')}</select></div>`;
}
const MODES = { train: 'By train', bus: 'By bus', walk: 'On foot', signs: 'Follow the signs' };
function terminalBlock(r) {
  const m = r.move, code = r.via.iata, data = terminals.airports[code], links = officialLinks(r.via);
  const addAirlines = !r.inair || !r.outair ? `<button type="button" class="btn alt" data-airlines>${r.inair || r.outair ? 'Add the other airline' : 'Add your airlines'}</button>` : '';
  if (!data) return `<section class="terms" aria-labelledby="terms-title"><h3 id="terms-title">Your terminals at ${code}</h3><p>We found no official list of airlines by terminal for ${esc(r.via.city)}, so we cannot say whether you change terminal. Your booking or your airline's app will show it.</p>${links.length ? `<p class="links">${links.join('')}</p>` : ''}</section>`;
  // Official pages about this airport that the answers above really used, then its airline list.
  const pages = new Set([data.source, ...[...data.rules ?? [], ...data.transfers ?? []].map((x) => x.source)]), used = ['entry', 'security', 'bags', 'transfer'].map((id) => r.checks[id].source);
  const guide = [...new Set([m.row?.source, ...used, data.source].filter((id) => pages.has(id)))].slice(0, 3).map((id) => link(insights.sources[id].url, `${insights.sources[id].publisher}: ${insights.sources[id].title}`));
  if (m.single) return `<section class="terms" aria-labelledby="terms-title"><h3 id="terms-title">Your terminals at ${code}</h3><p>${data.note ? `You do not change terminal between flights. ${esc(data.note)}` : `${esc(r.via.city)} has one terminal building, so you do not change terminal. Gates can still be far apart.`} ${source(data.source)}</p><p class="links">${[...guide, ...links].join('')}</p></section>`;
  const row = m.relation === 'different' ? m.row : null, sec = r.checks.security;
  const hop = { same: 'Same terminal', different: 'Change terminal', either: 'You may change terminal', unknown: 'Check if you change' }[m.relation];
  const facts = m.relation === 'same' || m.relation === 'unknown' ? [] : [
    ['Getting there', row ? `${MODES[row.mode]}. ${esc(row.text)} ${source(row.source)}` : m.relation === 'either' ? 'Check both terminals on your booking first.' : 'Choose your terminals above to see the route.'],
    row?.service && ['Service', esc(row.service)],
    row && ['Ride time', row.ride ? `${esc(row.ride)}. That is the ride only, not walking, waiting or checks.` : 'Not published. We do not estimate it.'],
    row && ['Secure area', r.selfBags ? 'You leave it to collect your bags and check in again.' : { yes: 'You leave it.', no: 'You stay inside it.', maybe: 'It depends on your route. Follow the signs.' }[row.leaves]],
    ['Security again', { required: 'Yes.', not: 'Normally not.', conditional: 'It depends on your route.', unverified: 'We could not verify it.' }[sec.status]],
  ].filter(Boolean);
  const checked = m.arr.checked ?? m.dep.checked, from = m.arr.source && !m.arr.own ? m.arr.source : m.dep.source;
  return `<section class="terms" aria-labelledby="terms-title"><h3 id="terms-title">Your terminals at ${code}</h3>
    <div class="term-flow">${terminalBox(r, 'interm', m.arr, 'You land', r.inair)}<p class="hop ${m.relation}">${icon(m.relation === 'same' ? 'walk' : 'transfer')}<span>${hop}</span></p>${terminalBox(r, 'outterm', m.dep, 'You leave', r.outair)}</div>
    ${addAirlines ? `<p class="t-add">${addAirlines}</p>` : ''}
    ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
    <p class="fine">${checked ? `Expected terminals come from official pages, checked ${fmt(checked, { day: 'numeric', month: 'long', year: 'numeric' })}. They are not confirmed flight information. Source: ${source(from)}. ` : ''}Your boarding pass decides.</p>
    <p class="links">${[...guide, ...links].join('')}</p></section>`;
}
function documentAlert(r) {
  const d = r.documents;
  return d ? `<aside class="alert ${d.tone}" aria-label="Travel documents">${icon('immigration')}<div><p><b>${esc(d.title)}</b></p><p>${esc(d.text)} We cannot tell you what your passport needs.</p>${d.sources.length ? `<p class="links">${d.sources.map((id) => link(insights.sources[id].url, `${insights.sources[id].publisher}: ${insights.sources[id].title}`)).join('')}</p>` : ''}</div></aside>` : '';
}
const CHECKS = [['entry', 'Entry immigration'], ['exit', 'Exit passport control'], ['customs', 'Customs'], ['bags', 'Baggage collection'], ['recheck', 'Baggage recheck'], ['checkin', 'Check-in'], ['security', 'Security screening'], ['transfer', 'Terminal transfer']];
const GLOSSARY = '<p class="fine"><b>Immigration</b> checks your passport. <b>Customs</b> checks what you bring into the country. <b>Security</b> screens you and your hand luggage.</p>';
const checkTable = (r) => `<details class="checks"><summary>See all eight checks</summary><ul>${CHECKS.map(([id, name]) => { const c = r.checks[id]; return `<li><p class="st"><b>${name}</b><span class="tag s-${c.status}">${STATUS[c.status]}</span></p><p>${esc(c.text)} ${source(c.source)}</p></li>`; }).join('')}</ul></details>`;
function stepList(r) {
  const row = (s) => {
    const tag = s.wait ? '<span class="tag rec">Recorded last season</span>' : s.need === 'yes' ? '<span class="tag">Time not published</span>' : s.unverified ? '<span class="tag maybe">Not verified</span>' : `<span class="tag ${s.need}">${NEED[s.need]}</span>`;
    const ride = s.row?.ride && r.different ? ` The ride itself takes ${s.row.ride}.` : '';
    const text = s.wait ? `Average ${r.wait.typical} min for ${r.wait.citizen ? 'US citizens' : 'visitors'}. ${r.wait.open ? 'At least 1 in 10 passengers waited over 2 hours' : `9 in 10 passengers waited ${r.wait.slow} min or less`}${r.wait.hall ? ` at ${r.wait.hall}` : `, across all of ${r.via.iata}`}.${s.detail ? ` ${s.detail}` : ''}` : s.detail && s.detail + ride;
    return `<li class="${s.need}">${icon(s.id)}<div><p class="st"><b>${s.name}</b>${tag}</p>${text ? `<p>${esc(text)}${s.source ? ` ${source(s.source)}` : ''}</p>` : ''}</div></li>`;
  };
  return `<ol class="steps"><li class="end"><i></i><div><p class="st"><b>${r.move.arr.options.length === 1 && !r.move.single ? `Land at ${esc(names(r, r.move.arr.options)[0])}` : `Land in ${esc(r.via.city)}`}</b>${r.arrive === null ? '' : `<time>${clock(r.arrive)}</time>`}</p></div></li>${r.steps.map(row).join('')}
    <li class="gate">${icon('gate')}<div><p class="st"><b>${gateLabel(r)}</b>${r.gateTime === null ? `<time>${r.gate} min before</time>` : `<time>${clock(r.gateTime)}</time>`}</p><p>${esc(gateText(r))} ${source(r.gateRule?.source)}</p></div></li>
    <li class="end"><i></i><div><p class="st"><b>Next flight leaves${r.move.dep.options.length === 1 && !r.move.single ? ` from ${esc(names(r, r.move.dep.options)[0])}` : ''}</b>${r.depart === null ? '' : `<time>${clock(r.depart)}${r.overnight ? ' next day' : ''}</time>`}</p></div></li></ol>`;
}
function simulator(r) {
  const waitNote = r.wait ? `<fieldset class="seg pace"><legend>Immigration wait last season</legend><label><input type="radio" name="pace" value="typical" checked><span>Average<small>${r.wait.typical} min</small></span></label><label><input type="radio" name="pace" value="slow"><span>Slower<small>${r.wait.open ? `over ${r.wait.slow - 1}` : r.wait.slow} min</small></span></label></fieldset>` : '';
  return `<section class="sim" aria-labelledby="sim-title"><h3 id="sim-title">What if my first flight is delayed?</h3>
    <div class="slide"><label for="delay" class="sr">Delay in minutes</label><input type="range" id="delay" min="0" max="${MAX_DELAY}" step="5" value="0"><output id="delay-out" for="delay">On time</output></div>
    <div class="scale" aria-hidden="true"><span>On time</span><span>1 h late</span><span>2 h late</span></div>
    ${waitNote}
    <div class="strip" id="strip" aria-hidden="true"></div>
    <dl class="parts" id="parts"></dl>
    <p class="say" id="sim-say"></p>${r.wait ? '' : `<dl class="marks">${[30, 60, 90].map((n) => { const s = simulate(r, n); return `<div><dt>${duration(n)} late</dt><dd>${s.left > 0 ? duration(s.left) : 'None'}</dd></div>`; }).join('')}</dl><p class="fine">Time left if you land late. We found no official waiting times for ${esc(r.via.city)}, so this is the time you have, not the time you need.</p>`}<p class="sr" role="status" id="sim-live"></p></section>`;
}
let liveTimer;
function updateSim({ speak = false } = {}) {
  const r = current.connection?.r;
  if (!r) return;
  const s = simulate(r, sim.delay, sim.pace), short = s.left < 0, scale = Math.max(r.minutes, s.delay + s.immigration + s.gate), advice = delayAdvice(r, s);
  const late = s.delay ? `${duration(s.delay)} late` : 'On time';
  $('delay').value = s.delay; $('delay').setAttribute('aria-valuetext', late); $('delay').style.setProperty('--at', `${(100 * s.delay) / MAX_DELAY}%`);
  $('delay-out').textContent = late;
  const part = (cls, n) => (n > 0 ? `<i class="${cls}" style="flex:${n / scale}"><span>${n / scale > 0.17 ? duration(n) : ''}</span></i>` : '');
  $('strip').innerHTML = part('p-delay', s.delay) + part('p-queue', s.immigration) + part('p-left', Math.max(0, s.left)) + part('p-gate', s.gate);
  $('strip').classList.toggle('over', short);
  const border = r.steps.find((x) => x.id === 'immigration' && x.need === 'yes' && !x.wait);
  const row = (cls, name, note, value) => `<div class="${cls}"><dt><i></i>${name}<small>${note}</small></dt><dd>${value}</dd></div>`;
  $('parts').innerHTML = row('p-left', short ? 'You are short by' : 'Left for everything else', short ? 'Before counting any other step' : r.unknown.join(', ').replace(/^./, (c) => c.toUpperCase()), short ? `−${duration(s.left)}` : duration(s.left))
    + row('p-delay', 'Arrival delay', 'Your what-if', duration(s.delay))
    + (r.wait ? row('p-queue', 'US immigration', sim.pace === 'slow' ? (r.wait.open ? 'At least 1 in 10 passengers waited this long' : '9 in 10 passengers waited this long or less') : `Average for ${r.wait.citizen ? 'US citizens' : 'visitors'} last season${r.wait.hall ? `, ${r.wait.hall}` : ''}`, r.wait.open && sim.pace === 'slow' ? `Over ${duration(s.immigration - 1)}` : duration(s.immigration)) : border ? row('p-none', border.name, 'Comes out of the time left', 'No data') : '')
    + row('p-gate', 'Gate buffer', r.ownGate ? 'Your setting' : r.gateRule ? `Published by ${esc(r.gateRule.airline)}` : 'Our example, check your boarding pass', duration(s.gate))
    + `<div class="sum"><dt>From landing until the gate deadline</dt><dd>${s.toGate < 0 ? `−${duration(s.toGate)}` : duration(s.toGate)}</dd></div>`;
  $('sim-say').textContent = advice.text; $('sim-say').className = `say ${advice.tone}`;
  if (speak) { clearTimeout(liveTimer); liveTimer = setTimeout(() => { $('sim-live').textContent = `${late}. ${short ? `Short by ${duration(s.left)}` : `${duration(s.left)} left`}. ${advice.text}`; }, 500); }
}
function insight(r) {
  const parts = [], w = r.wait, delays = arrivalRecord(r.via, r.cross.in, planner);
  if (w) {
    const split = [[100 - w.over30, 'w1', 'up to 30 min'], [w.over30 - w.over60, 'w2', '31 to 60 min'], [w.over60, 'w3', 'over an hour']];
    parts.push(`<h3>Immigration at ${w.hall ? `${r.via.iata} ${w.hall}` : r.via.iata} last season</h3>
      <div class="two-figures"><p><b>${w.avg_non} min</b>average for visitors</p><p><b>${w.avg_us} min</b>average for US citizens</p></div>
      <div class="split-bar" role="img" aria-label="${split.map(([n, , t]) => `${Math.round(n)}% waited ${t}`).join(', ')}">${split.map(([n, c]) => `<i class="${c}" style="flex:${Math.max(n, 0.01)}"></i>`).join('')}</div>
      <ul class="split-key">${split.map(([n, c, t]) => `<li><i class="${c}"></i><b>${Math.round(n)}%</b> ${t}</li>`).join('')}</ul>
      <p class="fine">Averages are by passport. The bar covers all ${int(w.n)} passengers counted on flights that landed ${w.hour ? `between ${w.hour}:00 and ${w.hour}:59` : 'at any hour'}, 15 December 2025 to 5 January 2026. ${w.hall ? `They cover ${w.hall} only.` : `They cover the whole airport, because ${r.move.arr.options.length === 1 ? 'we have no separate record we can use for your terminal and hour' : 'your arrival terminal is not known'}.`} It is a record, not a forecast for your date, and it does not include security. ${source('cbp_awt')}</p>`);
  }
  if (delays?.kind === 'bands') parts.push(`<h3>How late flights ran at ${r.via.iata}</h3><p><b class="figure">${delays.over30}%</b> of ${r.cross.in ? 'international' : 'domestic'} arrivals were over 30 minutes late, and ${delays.over60}% over an hour.</p><p class="fine">${int(delays.n)} flights, December 2025 and January 2026. ${source(delays.source)}</p>`);
  else if (delays) parts.push(`<h3>How late flights ran at ${r.via.iata}</h3><p><b class="figure">${delays.onTime}%</b> of domestic flights landed less than 15 minutes late in December 2025.</p><p class="fine">${source(delays.source)}</p>`);
  if (!w || !parts.length) {
    const links = officialLinks(r.via);
    parts.push(`<h3>What we could not find</h3><p>${r.border.applies === 'yes' && !w ? `No passport control waits are published for ${esc(r.via.city)}. ` : ''}No airport publishes past security or walking times in a form we can use.</p><p>${links.length ? `Check the airport before you fly:</p><p class="links">${links.join('')}` : 'Ask your airline how long to allow for this connection.'}</p>`);
  }
  return `<section class="insight">${parts.join('')}</section>`;
}
const officialLinks = (a) => [a.website && link(a.website, `${a.iata} official website`), a.security_url && a.security_url !== a.website && link(a.security_url, a.security_kind === 'live' ? `${a.iata} live security waits` : `${a.iata} security page`)].filter(Boolean);
function details(r) {
  const links = officialLinks(r.via);
  const rows = [
    ['Time left', 'Layover, minus the delay you choose, minus the recorded immigration wait where one exists, minus the gate buffer.'],
    ['What that means', 'It is time available, not time needed. We never add an estimate for a step without published times.'],
    r.wait && ['Slower wait', `${r.wait.open ? 'At least 1 in 10 passengers waited longer than 2 hours.' : `At least 9 in 10 of all passengers waited ${r.wait.slow} min or less. The source groups waits in bands, so this is the top of the band.`}`],
    r.wait && answers.passport === 'unknown' && ['Passport', 'You have not told us, so we use the longer average, for visitors.'],
    r.ticketUnknown && ['Booking', 'You have not told us. Steps that only separate tickets need are marked "May apply".'],
    ['Gate deadline', r.ownGate ? 'Your own setting.' : r.gateRule ? `${esc(gateText(r))} ${source(r.gateRule.source)}` : `${r.outair ? `We found no published deadline for ${esc(terminals.airlines[r.outair])}. ` : ''}We use a general example of ${r.gate} min.`],
    r.border.assumed && ['US preclearance', `We assume you clear immigration at ${r.via.iata}, not ${r.from.iata}. ${source('cbp_preclearance')}`],
    r.published && ['Published connection time', `${esc(r.published.text)} It meets or misses that guidance only; it does not make the connection certain. ${source(r.published.source)}`],
    !r.published && r.local && [`Advice from ${r.via.iata}`, `${esc(r.local.text)} ${source(r.local.source)}`],
    r.compare && ['Arrival advice', `${duration(r.compare.minutes)} before departure${r.compare.specific ? '' : ', as general advice'}. It is written for people starting a trip, and used here because you check in again. ${source(r.compare.source)}`],
    ['Minimum connection time', 'Airlines set it for each ticket and do not publish one list. A booked single ticket should already meet it.'],
  ].filter(Boolean);
  return `<details><summary>How we worked this out</summary><dl class="method">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <form id="gate-form" class="gate-form"><label for="c-gate">Gate closes this many minutes before departure</label><input id="c-gate" type="number" min="0" max="120" inputmode="numeric" value="${r.gate}"><button class="btn alt" type="submit">Update</button></form>
    <p class="links">${links.join('')}${link(dataPage('#methodology'), 'Full method and sources')}</p></details>`;
}
function renderConnection(input) {
  const r = assessConnection(input, places, planner, terminals), stops = [r.from, r.via, r.to].filter(Boolean);
  const title = LEVELS[r.level];
  current.connection = { r, input, url: () => shareBase() + toHash('connection', input), file: `holidayflight-${stops.map((a) => a.iata).join('-')}`.toLowerCase(),
    card: { stops: stops.map((a) => [a.iata, a.city]), date: input.date, level: r.level, big: duration(r.minutes), label: `layover in ${r.via.city}`, verdict: title, tip: `${r.tips[0].title}. ${firstSentence(r.tips[0].text)}`,
      rows: [r.arrive !== null && ['Lands', clock(r.arrive)], r.depart !== null && ['Leaves', `${clock(r.depart)}`], r.gateTime !== null && [gateLabel(r), clock(r.gateTime)]].filter(Boolean), note: 'From past records and published rules. Not a forecast.' } };
  $('connection-result').innerHTML = `
    <article class="pass ${r.level}">
      <div class="pass-main">
        <p class="pass-top"><span>${longDay(input.date)} ${input.date.slice(0, 4)}</span>${r.peak ? `<span class="busy">Published busy day at ${r.via.iata}</span>` : ''}</p>
        ${legs(stops, r.via)}
        <p class="lay"><strong>${duration(r.minutes)}</strong> layover in ${esc(r.via.city)}</p>
        ${r.overnight && input.mode === 'time' ? `<p class="night">Your next flight leaves at ${clock(r.depart)}, before ${clock(r.arrive)}, so we count it as the next day. Check both times.</p>` : ''}
        <div class="verdict"><h2 tabindex="-1" id="connection-verdict">${title}</h2><p>${esc(r.reason)}</p></div>
      </div>
      <div class="stub"><dl>${r.arrive === null ? '' : `<div><dt>Lands</dt><dd>${clock(r.arrive)}</dd></div>`}
        <div><dt>${gateLabel(r)}</dt><dd>${r.gateTime === null ? `${r.gate} min before` : clock(r.gateTime)}</dd></div>
        ${r.depart === null ? '' : `<div><dt>Leaves</dt><dd>${clock(r.depart)}${r.overnight ? '<small>next day</small>' : ''}</dd></div>`}
        </dl><button type="button" class="btn alt" data-share="connection">Share</button></div>
    </article>
    <p class="limit">Based on past records and published rules. It is not a forecast, and it cannot say whether you will make the flight.</p>
    ${documentAlert(r)}
    ${terminalBlock(r)}
    <div class="cols">
      <div class="col">
        <section class="ask"><h3>Answer what you know</h3><p class="fine">Each answer updates the result.</p>${questions(r)}</section>
        <section><h3>Three things to do</h3>${tipList(r.tips)}</section>
        ${insight(r)}
      </div>
      <div class="col">
        ${simulator(r)}
        <section><h3>Your steps in ${esc(r.via.city)}</h3>${GLOSSARY}${stepList(r)}${checkTable(r)}</section>
      </div>
    </div>
    ${details(r)}
    ${shareBlock('connection', 'Send it to whoever is travelling with you')}`;
  $('delay').value = sim.delay;
  const pace = document.querySelector(`input[name=pace][value=${sim.pace}]`);
  if (pace) pace.checked = true; else sim.pace = 'typical';
  updateSim();
}
function runConnection({ fresh = true } = {}) {
  const input = readConnection(), lost = [['inair', 'arriving'], ['outair', 'connecting']].find(([k]) => input[k] === '?');
  const error = validate(input, places) ?? (lost ? `We could not find your ${lost[1]} airline. Clear that field if you are not sure.` : null);
  showError('connection', error);
  if (error) { $('connection-error').focus(); return; }
  for (const key of ['from', 'via', 'to']) if (input[key]) writePlace(`c-${key}`, input[key]);
  for (const key of ['inair', 'outair']) writeAirline(`c-${key}`, input[key]);
  if (fresh) sim = { delay: 0, pace: 'typical' };
  renderConnection(input);
  finish('connection', input, fresh);
  if (fresh) countEvent('connection-result');
}
function finish(view, input, focus) {
  showTab(view);
  history.replaceState(null, '', toHash(view, input));
  if (!focus) return;
  $(`${view}-verdict`).focus({ preventScroll: true });
  $(`${view}-result`).scrollIntoView({ block: 'start' });
}

/* ---------- Departure ---------- */
const readDeparture = () => ({ at: readPlace('d-at'), to: readPlace('d-to'), date: $('d-date').value, time: $('d-time').value, ...extras });
function writeDeparture(input) {
  writePlace('d-at', input.at); writePlace('d-to', input.to);
  if (input.date) $('d-date').value = input.date;
  $('d-time').value = input.time ?? '';
  extras = { bags: input.bags ?? 'unknown', extra: input.extra ?? 0, type: input.type ?? null };
}
function departureDelays(a, kind) {
  const uk = planner.uk[a.iata]?.departures[kind === 'domestic' ? 'domestic' : 'international'];
  if (uk && uk.n >= 100) return [`${uk.over15}%`, `of similar flights left over 15 min late in December 2025 and January 2026.`, 'caa_punctuality'];
  if (a.on_time_departures_dec_2025 != null) return [`${Math.round(10 * (100 - a.on_time_departures_dec_2025)) / 10}%`, 'of domestic flights left at least 15 min late, or were cancelled, in December 2025.', 'dot_atcr'];
  if (a.eurocontrol?.dec_2025_delay_minutes != null) return [`${a.eurocontrol.dec_2025_delay_minutes} min`, 'average delay before departure, per flight, in December 2025.', 'eurocontrol_delay'];
  return null;
}
function runDeparture({ fresh = true } = {}) {
  const input = readDeparture(), r = planDeparture(input, places, planner);
  showError('departure', r.error);
  if (r.error) { $('departure-error').focus(); return; }
  const a = r.airport, s = r.advice && insights.sources[r.advice.source], delays = departureDelays(a, r.kind), peaks = a.forecast?.peak_dates ?? [];
  const who = !r.advice ? '' : r.advice.specific ? `${s.kind.includes('airline') ? 'Airline' : 'Airport'} advice for ${a.city}` : `General ${a.country === 'United States' ? 'US' : 'airline'} advice, as we found none for ${a.city}`;
  const trip = { domestic: 'a domestic', short: 'a European', long: 'an international' }[r.kind], links = officialLinks(a);
  const before = (n) => (n < 0 ? '<small>day before</small>' : '');
  const tips = [
    r.advice && { title: 'Security is already included', text: 'The advice covers check-in, security and the walk to the gate. Do not add it twice.' },
    r.preclear && { title: 'Allow for US checks here', html: `Many US flights from ${esc(a.city)} clear US immigration before boarding. Ask your airline for its arrival time. ${source('cbp_preclearance')}` },
    r.peak && { title: 'Leave home earlier', text: 'This is a published busy day here. Roads and car parks may be slower.' },
    a.advice && a.advice.source !== r.advice?.source && { title: `From ${a.iata}`, html: `${esc(a.advice.text)} ${source(a.advice.source)}` },
    a.security_kind === 'live' && { title: 'Check the queue on the day', html: `See ${link(a.security_url, 'live security waits')} on the airport's own page.` },
    { title: 'Check in online', text: 'Save your boarding pass to your phone before you leave home.' }, { title: 'Follow your airline', text: 'If your airline gives an earlier time, use that one.' },
  ].filter(Boolean).slice(0, 3);
  current.departure = { r, input, url: () => shareBase() + toHash('departure', input), file: `holidayflight-${a.iata}`.toLowerCase(),
    card: { stops: [a, r.to].filter(Boolean).map((x) => [x.iata, x.city]), date: input.date, level: 'plan', big: r.arrive === null ? clock(r.depart) : clock(r.arrive), label: r.arrive === null ? 'departure' : `be at the airport by this time${r.dayBefore ? ', the day before' : ''}`,
      verdict: r.advice ? `${duration(r.advice.minutes + r.extra)} before your flight` : 'Ask your airline when to arrive', note: 'From published advice. Your airline may ask for an earlier time.', tip: `${tips[0].title}. ${tips[0].text ?? ''}`, rows: [['Flight leaves', clock(r.depart)], r.gateBy !== null && ['Be at the gate', clock(r.gateBy)]].filter(Boolean) } };
  $('departure-result').innerHTML = `
    <article class="pass plan">
      <div class="pass-main">
        <p class="pass-top"><span>${longDay(input.date)} ${input.date.slice(0, 4)}</span>${r.peak ? `<span class="busy">Published busy day at ${a.iata}</span>` : ''}</p>
        ${legs([a, r.to].filter(Boolean), a)}
        <div class="verdict"><h2 tabindex="-1" id="departure-verdict">${r.arrive === null ? 'Ask your airline when to arrive' : `Arrive at the airport by <strong>${clock(r.arrive)}</strong>${r.dayBefore ? '<small>the day before</small>' : ''}`}</h2>
        <p>${r.advice ? `${duration(r.advice.minutes)} before ${trip} flight${r.extra ? `, plus your extra ${r.extra} min` : ''}. ${who}: ${source(r.advice.source)}.` : `We found no official advice for ${trip} flight from ${esc(a.city)}. Your airline can tell you.`}</p></div>
      </div>
      <div class="stub"><dl>${input.bags === 'none' ? '' : `<div><dt>Bag drop closes</dt><dd>${r.bagBy === null ? '<span class="words">Ask your airline</span>' : `${clock(r.bagBy)}${before(r.bagBy)}`}</dd></div>`}
        <div><dt>Be at the gate</dt><dd>${r.gateBy === null ? '<span class="words">See boarding pass</span>' : `${clock(r.gateBy)}${before(r.gateBy)}`}</dd></div>
        <div><dt>Flight leaves</dt><dd>${clock(r.depart)}</dd></div>
        </dl><button type="button" class="btn alt" data-share="departure">Share</button></div>
    </article>
    <p class="limit">${r.bagBy !== null || r.gateBy !== null ? `Deadlines shown use ${r.rule.airline}'s rules as an example (${source(r.rule.source)}). Yours may differ.` : 'Bag and gate deadlines depend on your airline. Your boarding pass shows them.'}</p>
    <div class="cols">
      <div class="col">
        <section class="ask"><h3>Adjust your plan</h3>${question('Are you checking a bag?', 'x-bags', extras.bags, [['checked', 'Yes'], ['none', 'No'], ['unknown', "Don't know"]])}${question('Want extra time, for children or assistance?', 'x-extra', extras.extra, [[0, 'No'], [30, '30 min'], [60, '1 hour']])}</section>
        <section><h3>Before you go</h3>${tipList(tips)}</section>
      </div>
      <div class="col">
        <section class="insight"><h3>Busy days at ${a.iata}</h3>${peaks.length ? `<ul class="days">${peaks.map((d) => `<li>${longDay(d)}</li>`).join('')}</ul><p class="fine">Published for this season. ${source(a.forecast.source)}</p>` : '<p>We found no published busy days for this airport. That does not mean it will be quiet.</p>'}
        ${delays ? `<h3>Delays last season</h3><p><b class="figure">${delays[0]}</b> ${delays[1]}</p><p class="fine">${source(delays[2])}</p>` : ''}${links.length ? `<p class="links">${links.join('')}</p>` : ''}</section>
      </div>
    </div>
    ${shareBlock('departure', 'Send it to whoever is driving you')}`;
  finish('departure', input, fresh);
  if (fresh) countEvent('departure-result');
}

/* ---------- Sharing ---------- */
const say = (view, text) => { $(`${view}-said`).textContent = text; };
async function imageFile(view) {
  const { card, file } = current[view];
  const blob = await drawCard({ ...card, tr: SPANISH ? tr : (text) => text, date: fmt(card.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), address: shareBase().replace(/^https?:\/\//, '').replace(/\/$/, '') });
  return new File([blob], `${file}.png`, { type: 'image/png' });
}
async function copyLink(view) {
  const url = current[view].url();
  try { await navigator.clipboard.writeText(url); say(view, 'Link copied'); } catch { say(view, ''); prompt(SPANISH ? tr('Copy this link:') : 'Copy this link:', url); }
}
async function share(view) {
  countEvent('share');
  if (!navigator.share) return copyLink(view);
  // The link alone: apps such as WhatsApp can drop it when an image comes with it. The image has its own button.
  try { await navigator.share({ title: 'HolidayFlight', url: current[view].url() }); } catch (error) { if (error.name !== 'AbortError') copyLink(view); }
}
async function saveImage(view) {
  const file = await imageFile(view), a = document.createElement('a');
  countEvent('save-image');
  // On a phone the share sheet can save to Photos, and browsers inside other apps often block downloads.
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (error) { if (error.name === 'AbortError') return; }
  }
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  say(view, 'Image saved');
}

/* ---------- Start-up ---------- */
const EXAMPLES = {
  connection: { from: 'LHR', via: 'JFK', to: 'MIA', date: '2026-12-22', arr: '15:10', dep: '18:00', ticket: 'single', bags: 'checked', inair: 'BA', outair: 'AA' },
  departure: { at: 'LHR', to: 'JFK', date: '2026-12-22', time: '16:30', bags: 'checked' },
};
const run = { connection: runConnection, departure: runDeparture }, write = { connection: writeConnection, departure: writeDeparture };
function openFromAddress() {
  const airport = /^#airport=([A-Za-z]{3})$/.exec(location.hash), shared = fromHash(location.hash), tab = /^#(connection|departure)$/.exec(location.hash);
  if (airport) select(airport[1].toUpperCase(), { focus: true });
  else if (shared) { write[shared.view](shared.input); showTab(shared.view); run[shared.view](); }
  else if (tab) { showTab(tab[1]); $('top').scrollIntoView({ block: 'start' }); }
}
function setAnswer(button) {
  const { set, value } = button.dataset;
  if (set === 'x-bags') extras.bags = value; else if (set === 'x-extra') extras.extra = +value; else answers[set] = value;
  if (set === 'bags' && value !== 'checked') answers.recheck = 'unknown';
  run[set.startsWith('x-') ? 'departure' : 'connection']({ fresh: false });
  document.querySelector(`[data-set="${set}"][data-value="${value}"]`)?.focus({ preventScroll: true });
}
/** Cities can be found by their English or Spanish name. The Spanish page also shows the Spanish one. */
function nameCities() {
  const country = new Intl.DisplayNames(['es'], { type: 'region' });
  for (const place of Object.values(places)) {
    place.other = CITIES[place.iata];
    if (!SPANISH) continue;
    if (place.other) [place.city, place.other] = [place.other, place.city];
    place.country = country.of(place.cc) ?? place.country;
  }
  for (const airport of airports) { airport.other = places[airport.iata].other; if (SPANISH) airport.city = places[airport.iata].city; }
}
function languageLink() {
  const a = $('language');
  if (SPANISH) { a.textContent = 'English'; a.lang = 'en'; a.hreflang = 'en'; }
  a.addEventListener('click', (e) => { e.preventDefault(); countEvent(SPANISH ? 'language-en' : 'language-es'); keepForSwitch(); location.href = `${location.pathname}${SPANISH ? '' : '?lang=es'}${location.hash}`; });
  for (const link of document.querySelectorAll('a[href^="analytics.html"]')) link.href = dataPage(link.hash);
  for (const alternate of document.querySelectorAll('link[rel=canonical]')) if (SPANISH) alternate.href += '?lang=es';
}
/* Changing language reloads the page. What is on screen waits in this tab's own storage and is removed as soon as it is read. */
const SWITCH = 'holidayflight-switch';
function keepForSwitch() {
  if (!document.body.dataset.ready) return;
  const view = $('tab-departure').getAttribute('aria-selected') === 'true' ? 'departure' : 'connection';
  const state = { view, connection: readConnection(), departure: readDeparture(), sim, shown: Object.keys(current).filter((k) => current[k]) };
  try { sessionStorage.setItem(SWITCH, JSON.stringify(state)); } catch { /* the address still holds the journey */ }
}
function afterSwitch() {
  let state = null;
  try { state = JSON.parse(sessionStorage.getItem(SWITCH)); sessionStorage.removeItem(SWITCH); } catch { /* start as usual */ }
  if (!state) return false;
  const airport = /^#airport=([A-Z]{3})$/.exec(location.hash)?.[1], other = state.view === 'connection' ? 'departure' : 'connection';
  writeConnection(state.connection); writeDeparture(state.departure); sim = state.sim;
  document.querySelector(`input[name=mode][value=${state.connection.mode}]`).checked = true;
  for (const view of [other, state.view]) if (state.shown.includes(view)) run[view]({ fresh: false });
  showTab(state.view);
  if (airport) select(airport, { focus: true }); else if (state.shown.includes(state.view)) $(`${state.view}-result`).scrollIntoView({ block: 'start' });
  return true;
}
async function start() {
  languageLink();
  if (SPANISH) startSpanish();
  countPage(SPANISH ? '/planner-es' : '/planner');
  // On a slow connection the button can be pressed before the data arrives. Remember it instead of losing it.
  let early = null;
  for (const view of ['connection', 'departure']) $(`${view}-form`).addEventListener('submit', (e) => { e.preventDefault(); if (!document.body.dataset.ready) early = view; });
  const today = new Date(), iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  for (const id of ['c-date', 'd-date']) $(id).value ||= iso > '2026-12-22' ? iso : '2026-12-22';
  await loadPlaces(buildPlaces);
  nameCities();
  pool = [...airports.map((a) => places[a.iata]), ...Object.values(places).filter((a) => !a.covered)];
  for (const input of document.querySelectorAll('.place')) {
    combobox(input, { find, none: 'No match. Try the city or the three-letter code on your booking.', choose: (a) => { writePlace(input.id, a.iata); } });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('change', () => { const code = readPlace(input.id); if (places[code]) writePlace(input.id, code); });
  }
  for (const input of document.querySelectorAll('.airline')) {
    combobox(input, { find: (text) => searchIn(airlineHits(), text), suggest: () => [UNSURE, ...airlineHits().slice(0, 7)], render: airlineHit, label: 'Matching airlines', none: "No match. Leave it empty if you don't know.", choose: (a) => { writeAirline(input.id, a.iata); } });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('change', () => { const code = readAirline(input.id); if (terminals.airlines[code]) writeAirline(input.id, code); });
  }
  setupExplorer();
  syncMode();
  for (const view of ['connection', 'departure']) {
    // A new route starts from a clean slate, so old answers never leak into it.
    $(`${view}-form`).addEventListener('submit', (e) => {
      e.preventDefault();
      const route = view === 'connection' ? ['c-from', 'c-via', 'c-to'].map(readPlace).join() : '', last = current.connection?.input;
      if (view === 'connection' && last && route !== [last.from, last.via, last.to].join()) answers = { ...UNKNOWN };
      if (view === 'connection' && last && (readAirline('c-inair') !== last.inair || readAirline('c-outair') !== last.outair)) answers = { ...answers, interm: null, outterm: null, terminals: 'unknown' };
      run[view]();
    });
    $(`tab-${view}`).addEventListener('click', () => showTab(view));
    $(`tab-${view}`).addEventListener('keydown', (e) => { if (['ArrowLeft', 'ArrowRight'].includes(e.key)) showTab(view === 'connection' ? 'departure' : 'connection', true); });
  }
  document.addEventListener('input', (e) => {
    if (e.target.name === 'mode') syncMode();
    else if (e.target.id === 'delay') { sim.delay = +e.target.value; updateSim({ speak: true }); }
    else if (e.target.name === 'pace') { sim.pace = e.target.value; updateSim({ speak: true }); }
  });
  document.addEventListener('change', (e) => {
    const key = e.target.dataset?.term;
    if (!key) return;
    answers[key] = e.target.value || null;
    answers.terminals = 'unknown';
    runConnection({ fresh: false });
    $(`t-${key}`).focus({ preventScroll: true });
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'gate-form') return;
    e.preventDefault();
    const value = $('c-gate').value;
    answers.gate = value === '' ? null : Math.max(0, Math.min(120, Math.round(+value)));
    runConnection({ fresh: false });
    document.querySelector('#connection-result > details').open = true;
    $('c-gate').focus({ preventScroll: true });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { plan, code, example, share: s, copy, image } = b.dataset;
    if (plan) {
      writePlace(plan === 'connection' ? 'c-via' : 'd-at', code);
      showTab(plan);
      $('top').scrollIntoView({ block: 'start' });
      $(plan === 'connection' ? 'c-from' : 'd-to').focus({ preventScroll: true });
    } else if (b.dataset.set) setAnswer(b);
    else if (example) { write[example](EXAMPLES[example]); run[example](); }
    else if (b.dataset.airlines !== undefined) { $('airlines').open = true; $('airlines').scrollIntoView({ block: 'center' }); $($('c-inair').value ? 'c-outair' : 'c-inair').focus({ preventScroll: true }); }
    else if (s) share(s); else if (copy) { countEvent('copy-link'); copyLink(copy); } else if (image) saveImage(image);
  });
  addEventListener('hashchange', openFromAddress);
  document.body.dataset.ready = 'yes';
  if (early) run[early](); else if (!afterSwitch()) openFromAddress();
}
start().catch((error) => {
  console.error(error);
  const message = 'The airport data could not be loaded. Refresh the page to try again.';
  for (const view of ['connection', 'departure']) showError(view, message);
  $('panel').innerHTML = `<p class="error">${message}</p>`;
});
