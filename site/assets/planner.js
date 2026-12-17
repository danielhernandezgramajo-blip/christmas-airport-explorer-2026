// Planner logic. Pure functions with no page access, so they can be tested on their own.
// Three kinds of number appear here and are never mixed up: recorded last season, published rules, and the traveller's own what-ifs.
// Steps nobody publishes times for are listed by name and never given a number. Nothing here estimates the chance of missing a flight.
import { canPreclear, domesticPair, isUS, preclearsHere, terminalName, transit } from './transit.js';

export const LEVELS = {
  none: 'Not enough time', short: 'Very short connection', below: 'Shorter than advised', selfshort: 'Risky on separate tickets', little: 'Little room for delays',
  self: 'Self-transfer: confirm each step', depends: 'Possible, with steps to confirm', roomy: 'Room for delays, with steps to confirm',
};
export const MAX_DELAY = 120;
const FIRST_DAY = '2026-12-01', LAST_DAY = '2027-12-31'; // the dates the forms offer
const DAY = 1440;

export const clock = (minutes) => {
  const m = ((minutes % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
export const duration = (minutes) => {
  const n = Math.abs(Math.round(minutes)), h = Math.floor(n / 60), m = n % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
};
export function parseClock(text) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text ?? '');
  return match ? +match[1] * 60 + +match[2] : null;
}
export function validDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text ?? '')) return false;
  const date = new Date(`${text}T12:00:00Z`);
  return !Number.isNaN(+date) && date.toISOString().slice(0, 10) === text;
}
const dateProblem = (text) => (!validDate(text) ? 'Enter a valid travel date.' : text < FIRST_DAY || text > LAST_DAY ? 'Choose a date from 1 December 2026 to 31 December 2027.' : null);
export const addDays = (iso, days) => new Date(+new Date(`${iso}T12:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
export const band = ([low, high]) => (high === null ? `over ${low - 1} min` : high === 0 ? 'on time or early' : low === 0 ? `up to ${high} min` : `${low}\u2013${high} min`);
export const listed = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/* ---------- Places ---------- */
/** Turns places.json and airports.json into one lookup. Airports on the map also carry their own data. */
export function buildPlaces(list, airports) {
  const extra = Object.fromEntries(airports.map((a) => [a.iata, a]));
  return Object.fromEntries(list.airports.map(([iata, city, name, cc]) => {
    const [country, area] = list.countries[cc];
    return [iata, { iata, city, name, country, region: area === 'Europe' ? 'Europe' : 'Other', ...extra[iata], cc, covered: !!extra[iata] }];
  }));
}
/** 'domestic', 'short' (within Europe) or 'long', from the two airports. */
export function flightKind(from, to) {
  if (domesticPair(from, to)) return 'domestic';
  return from.region === 'Europe' && to.region === 'Europe' ? 'short' : 'long';
}

/* ---------- Published advice ---------- */
const scopes = (airport) => [airport.iata, isUS(airport) ? 'US' : airport.region === 'Europe' ? 'EUROPE' : 'OTHER'];
/** How early to arrive when starting a trip. Airport-specific advice comes first, then general advice for the region. */
export function arrivalAdvice(data, airport, kind) {
  for (const scope of scopes(airport)) {
    const found = data.arrive[scope]?.[kind];
    if (found) return { ...found, minutes: found.hours * 60, specific: scope === airport.iata };
  }
  return null;
}
export function deadlines(data, airport, kind) {
  const key = kind === 'short' && airport.region !== 'Europe' ? 'long' : kind;
  for (const scope of scopes(airport)) if (data.deadlines[scope]?.[key]) return data.deadlines[scope][key];
  return null;
}

/* ---------- Connection: reading the input ---------- */
/** Scheduled layover in minutes. Both times are local to the connecting airport, so no time-zone conversion is needed. */
export function layover(input) {
  const arrive = parseClock(input.arr);
  if (input.mode === 'duration') {
    const minutes = Number(input.layover);
    if (input.layover === '' || input.layover == null || !Number.isInteger(minutes)) return { error: 'Enter your layover in hours and minutes.' };
    if (minutes <= 0) return { error: 'The layover must be longer than zero.' };
    if (minutes > 2 * DAY) return { error: 'Layovers over 48 hours are separate trips. Use "When to arrive" for the second flight.' };
    return { arrive, minutes, depart: arrive === null ? null : arrive + minutes };
  }
  if (arrive === null) return { error: 'Enter the time your first flight lands.' };
  const leave = parseClock(input.dep);
  if (leave === null) return { error: 'Enter the time your next flight leaves.' };
  if (leave === arrive) return { error: 'Your flights land and leave at the same time. Check both times.' };
  const minutes = leave > arrive ? leave - arrive : leave + DAY - arrive;
  return { arrive, minutes, depart: arrive + minutes };
}
/** Whether each flight crosses a border. Airports decide; links made before HolidayFlight may only carry a type. */
function crossings(input, places) {
  const from = places[input.from], via = places[input.via], to = places[input.to], type = /^[DI]{2}$/.test(input.type ?? '') ? input.type : null;
  return {
    in: from ? !domesticPair(from, via) : type ? type[0] === 'I' : null,
    out: to ? !domesticPair(via, to) : type ? type[1] === 'I' : null,
  };
}
export function validate(input, places) {
  const via = places[input.via];
  for (const [key, name] of [['from', 'starting airport'], ['via', 'connecting airport'], ['to', 'final airport']]) {
    if (input[key] && !places[input[key]]) return `We could not find your ${name}. Try the city or the three-letter code on your booking.`;
  }
  if (!via) return 'Enter the airport where you change planes.';
  if (input.from && input.from === input.via) return 'Your starting and connecting airports are the same.';
  if (input.to && input.to === input.via) return 'Your final and connecting airports are the same.';
  const cross = crossings(input, places);
  if (cross.in === null) return 'Enter the airport you start from.';
  if (cross.out === null) return 'Enter the airport you are flying to.';
  if (dateProblem(input.date)) return dateProblem(input.date);
  return layover(input).error ?? null;
}

/* ---------- Connection: recorded immigration waits ---------- */
/**
 * Recorded US immigration waits for flights landing in the same hour last season. They describe last season, not this trip.
 * hall: the arrival terminal's own record, when that terminal is known and was counted. Otherwise the figures cover the whole airport.
 */
export function recordedWait(code, arrive, passport, data, hall = null) {
  const hours = data.immigration[code];
  if (!hours) return null;
  const hour = arrive === null ? null : String(Math.floor((arrive % DAY) / 60)).padStart(2, '0');
  const local = hall?.hours[hour ?? 'all'] ?? null;
  const cell = local ?? hours[hour] ?? hours.all, citizen = passport === 'us';
  const typical = (citizen ? cell.avg_us : cell.avg_non) ?? cell.p50[1] ?? cell.p50[0];
  const open = cell.p90[1] === null;
  return { ...cell, hour: local || hours[hour] ? hour : null, hall: local ? hall.name : null, citizen, typical, slow: Math.max(open ? cell.p90[0] : cell.p90[1], typical), open };
}

/* ---------- Connection: the assessment ---------- */
/** Time left at a given delay. This is time available, not time needed. */
export function simulate(r, delay = 0, pace = 'typical') {
  const immigration = r.wait ? r.wait[pace === 'slow' ? 'slow' : 'typical'] : 0;
  const toGate = r.minutes - delay - r.gate;
  return { delay, immigration, gate: r.gate, toGate, left: toGate - immigration, runsOut: Math.max(0, r.minutes - r.gate - immigration) };
}

/**
 * input: { from, via, to, date, mode, arr, dep | layover, ticket, bags, passport, terminals, recheck, precleared, gate, inair, outair, interm, outterm }
 * T: terminals.json, with the airline, terminal and transit rules.
 * Every choice may be missing or 'unknown'. Unknown steps are named in the result instead of being counted as zero.
 */
export function assessConnection(given, places, data, T) {
  const known = (code) => (T.airlines[code] ? code : undefined), input = { ...given, inair: known(given.inair), outair: known(given.outair) };
  const from = places[input.from], via = places[input.via], to = places[input.to], us = isUS(via), code = via.iata;
  const cross = crossings(input, places), { arrive, minutes, depart } = layover(input);
  const route = transit(T, input, { from, via, to, cross, arrive, depart }, data.exceptions), { list, move, separate, ticketUnknown, checked, bagsUnknown, selfBags } = route;
  const entry = list.entry, usArrival = route.arriving, different = move.relation === 'different', exception = route.pilot;
  const hallCode = move.arr.options.length === 1 ? move.arr.options[0] : null, hours = T.immigration[code]?.[hallCode];
  const wait = usArrival ? recordedWait(code, arrive, input.passport, data, hours ? { name: terminalName(T, code, hallCode), hours } : null) : null;
  const border = { applies: { required: 'yes', not: 'no' }[entry.status] ?? (route.mayClear ? 'yes' : 'maybe'), assumed: !!entry.assumed };

  const ownGate = Number.isInteger(input.gate), rule = data.gates?.[input.outair], ruled = rule?.[cross.out ? 'international' : 'domestic'] ?? null;
  // The traveller's own setting wins, then what the connecting airline publishes, then a general example.
  const gate = ownGate ? input.gate : ruled ?? (cross.out ? 30 : 15);
  const gateRule = !ownGate && ruled ? { airline: T.airlines[input.outair], minutes: ruled, kind: rule.kind, source: rule.source } : null;

  /* Steps, in order. need: 'yes', 'maybe' or 'done'. 'say' is how the step reads inside a sentence. Steps that are normally not needed stay out. */
  const steps = [], need = { required: 'yes', conditional: 'maybe', unverified: 'maybe' };
  const add = (id, name, rule, say, more = {}) => { if (rule.status !== 'not') steps.push({ id, name, need: need[rule.status], unverified: rule.status === 'unverified', say, detail: rule.text, source: rule.source, ...more }); };
  steps.push({ id: 'leave', name: 'Leave the plane', need: 'yes' });
  if (entry.done) steps.push({ id: 'immigration', name: 'US immigration', need: 'done', detail: entry.text, source: entry.source });
  else if (us) add('immigration', 'US immigration', entry, wait ? null : 'US immigration', { need: 'yes', wait: !!wait, detail: wait && !route.mayClear ? null : entry.text, source: wait && !route.mayClear ? 'cbp_awt' : entry.source });
  else add('immigration', 'Passport control', entry, 'passport control');
  add('bags', list.bags.status === 'required' || usArrival ? 'Collect your bags' : 'Checked bags', list.bags, usArrival || selfBags ? 'bags' : null);
  if (list.customs.status === 'required' || usArrival) add('customs', 'Clear customs', list.customs, 'customs', { need: 'yes' });
  const change = () => add('transfer', different ? 'Change terminal' : 'Check if you change terminal', list.transfer, 'changing terminal', { row: move.row });
  if (usArrival) add('recheck', separate ? 'Check in and drop your bags' : 'Hand your bags back', list.recheck, null);
  change();
  if (!usArrival && list.recheck.status === 'required') add('recheck', 'Check in and drop your bags', list.recheck, 'check-in');
  else if (!usArrival || list.recheck.status === 'not') add('checkin', 'Check in for your next flight', separate ? list.checkin : { status: 'not' }, 'check-in');
  add('security', 'Security', list.security, 'security', list.security.assumed ? { need: 'yes' } : {});
  if (steps.some((x) => x.id === 'immigration')) { if (list.exit.status === 'required') add('exit', 'Exit passport control', list.exit, 'exit passport control'); } else add('immigration', 'Exit passport control', list.exit, 'passport control');
  if (preclearsHere(via, to)) steps.push({ id: 'immigration', name: 'US checks before boarding', need: 'maybe', say: 'US checks before boarding', detail: `Many US flights from ${via.city} clear US immigration here, before you board.`, source: 'cbp_preclearance' });
  steps.push({ id: 'walk', name: 'Get to your next gate', need: 'yes', say: 'getting to your gate', detail: move.single || move.relation === 'same' ? 'The same terminal does not mean a short walk. Check the gate when you land.' : null });

  const local = data.connect[code] ?? null;
  const advised = local?.same ? (move.arr.options.length === 1 && move.dep.options.length === 1 ? move.row?.advice : null) ?? (different ? local.different : local.same) : null;
  const published = advised && !separate && !selfBags ? { minutes: advised, other: !['same', 'different'].includes(move.relation) && local.different !== advised ? local.different : null, text: local.text, source: local.source } : null;
  // Separate tickets mean a fresh departure, so advice for passengers starting a trip is a fair comparison. It is not a minimum connection time.
  const compare = separate ? arrivalAdvice(data, via, to ? flightKind(via, to) : cross.out ? 'long' : 'domestic') : null;

  const r = { minutes, arrive, depart, gate, ownGate, gateRule, sameAirline: ticketUnknown && !!input.inair && input.inair === input.outair, gateTime: depart === null ? null : depart - gate, overnight: depart !== null && depart >= DAY, long: minutes > DAY,
    from, via, to, cross, us, usArrival, border, wait, separate, ticketUnknown, checked, bagsUnknown, different, conflict: route.conflict, exception, selfBags, steps, local,
    checks: list, move, documents: route.documents, inair: input.inair, outair: input.outair, published, compare,
    preclear: canPreclear(from, via), peak: via.forecast?.peak_dates?.includes(input.date) ?? false };
  r.unknown = [...new Set(steps.filter((s) => s.say && s.need === 'yes').map((s) => s.say))];
  r.possible = [...new Set(steps.filter((s) => s.say && s.need === 'maybe').map((s) => s.say))].filter((s) => !r.unknown.includes(s));

  const now = simulate(r), slowLate = simulate(r, 60, 'slow'), slowLast = simulate(r, MAX_DELAY, 'slow');
  const who = wait?.citizen ? 'US citizens' : 'visitors', about = (n) => duration(Math.max(5, 5 * Math.round(n / 5)));
  const open = wait ? `Immigration took ${who} ${wait.typical} min on average${wait.hall ? ` at ${wait.hall}` : ''} last season. That would leave about` : 'You have about';
  const spare = `${open} ${about(now.left)} for ${listed(r.unknown)}${r.possible.length ? `, and possibly ${listed(r.possible)}` : ''}.`;
  if (now.toGate <= 0) { r.level = 'none'; r.reason = 'The gate could close before you leave the first plane, even if you land on time.'; }
  else if (now.left <= 0) { r.level = 'short'; r.reason = `Immigration took ${who} ${wait.typical} min on average${wait.hall ? ` at ${wait.hall}` : ''} last season. That alone would use all your time.`; }
  else if (published && minutes < published.minutes) { r.level = 'below'; r.reason = local.text; }
  else if (separate && compare && minutes - now.immigration < compare.minutes) {
    r.level = 'selfshort';
    r.reason = `You check in again here. ${wait ? `After an average immigration wait, about ${about(minutes - now.immigration)} is left before departure` : `Your layover is ${duration(minutes)}`}, and people starting a trip here are told to arrive ${duration(compare.minutes)} early.`;
  } else if (slowLate.left <= 0) { r.level = 'little'; r.reason = `${spare} Landing an hour late could use it all.`; }
  else {
    r.level = separate ? 'self' : slowLast.left >= 60 ? 'roomy' : 'depends';
    r.reason = `${spare} We found no reliable published times for ${r.unknown.length + r.possible.length > 1 ? 'those steps' : 'that'}.`;
  }
  r.tips = tips(r, { ...input, inairName: T.airlines[input.inair] });
  return r;
}
function tips(r, input) {
  const list = [], add = (title, text) => list.push({ title, text });
  const end = r.to?.iata ?? 'your final airport';
  if (['none', 'short', 'below'].includes(r.level) || (r.level === 'selfshort')) add(r.separate ? 'Move one of your flights' : 'Ask for a later connection', r.separate ? 'Or ask whether both can go on one booking.' : 'Contact your airline now, before seats fill up.');
  if (r.ticketUnknown) add('Check your booking', r.sameAirline ? `Flying ${input.inairName} twice does not prove it is one ticket. Look for one booking reference covering both flights.` : 'One booking reference for both flights means one ticket. Two references mean you check in twice.');
  if (r.separate) add('Protect the second flight', 'If you miss it, that airline may not rebook you. Read its rules and your insurance.');
  if (r.usArrival && r.checked && !r.exception?.bags) add('Collect your bags first', `Pick them up after immigration, even if the tag says ${end}, and hand them to the recheck desk.`);
  if (r.exception && !r.separate && r.usArrival) add('Ask about the faster transfer', `Some ${r.exception.airlines} passengers on this route keep their bags checked through.`);
  if (r.preclear && input.precleared !== 'yes' && input.precleared !== 'no') add('Ask about US preclearance', `If you clear US immigration at ${r.from.iata}, you skip it at ${r.via.iata}.`);
  if (r.different) add('Plan the terminal change', r.move.row?.leaves === 'yes' ? 'You leave the secure area to change terminal. Keep your next boarding pass ready.' : 'Look up the route before you land, and keep your next boarding pass ready.');
  if (r.overnight) add('Plan the night', 'Check that the terminal stays open and when security starts again.');
  if (r.level === 'little') add('Know your plan B', `Look up the next flight to ${end} now.`);
  if (r.checked && !r.usArrival && !r.separate && input.recheck !== 'no' && !r.selfBags) add('Ask about your bags', `At check-in, ask if they are tagged to ${end}.`);
  if (r.wait) add('Try the faster line', 'See if you can use Mobile Passport Control, a free official app, or Global Entry.');
  if (!['same', 'different'].includes(r.move.relation)) add('Check both terminals', 'Your airline\'s app shows where you land and where you leave.');
  if (!r.separate) add('Act early if you are late', 'Open your airline\'s app as soon as you land and ask about the next flight.');
  add('Check the gate when you land', 'Gates change. Look at the screens or your airline\'s app before you start walking.');
  add('Check in online', 'Save both boarding passes to your phone before you travel.');
  return list.slice(0, 3);
}

/** How the published gate rule reads, and what the deadline is called. Airlines mean different things by it. */
export const gateLabel = (r) => ({ gate: 'Be at the gate', aboard: 'Be on board' }[r.gateRule?.kind] ?? 'Gate may close');
export function gateText(r) {
  if (r.ownGate) return `${r.gate} min before departure, as you set it.`;
  if (!r.gateRule) return `Our example: ${r.gate} min before departure. Your boarding pass decides.`;
  const { airline, minutes, kind } = r.gateRule;
  return `${airline} ${{ closes: 'closes boarding', gate: 'asks you to be at the gate', aboard: 'asks you to be on board' }[kind]} ${minutes} min before departure. Your boarding pass decides.`;
}

/** Plain advice for one position of the delay slider. */
export function delayAdvice(r, s) {
  if (s.left <= 0) return { tone: 'bad', text: `${s.left < 0 ? `You would be ${duration(s.left)} short` : 'You would have no time left'}, before counting any other step. Ask your airline about the next flight as soon as you know.` };
  if (r.published && r.minutes - s.delay < r.published.minutes) return { tone: 'warn', text: `This would leave less than the published ${r.published.minutes} min for connecting here.` };
  if (r.separate && r.compare && r.minutes - s.delay - s.immigration < r.compare.minutes) return { tone: 'warn', text: `This leaves less than the ${duration(r.compare.minutes)} advised for starting a trip here.` };
  return { tone: s.delay ? 'note' : 'plain', text: `${s.delay ? `Landing ${duration(s.delay)} late` : 'Landing on time'} leaves ${duration(s.left)} for ${listed(r.unknown)}. At ${duration(s.runsOut)} late, nothing would be left.` };
}

/** What is known about arrival delays at this airport for this kind of flight. */
export function arrivalRecord(airport, international, data) {
  const uk = data.uk[airport.iata]?.arrivals[international ? 'international' : 'domestic'];
  if (uk && uk.n >= 100) return { kind: 'bands', ...uk, source: 'caa_punctuality' };
  const share = data.us_arrivals_on_time[airport.iata]?.all;
  if (share != null && !international) return { kind: 'share', onTime: share, source: 'dot_atcr' };
  return null;
}

/* ---------- Departure ---------- */
export function planDeparture(input, places, data) {
  const airport = places[input.at], to = places[input.to];
  if (!airport) return { error: input.at === '' || input.at === undefined ? 'Enter the airport you leave from.' : 'We could not find that airport. Try the city or the three-letter code on your booking.' };
  if (input.to && !to) return { error: 'We could not find your destination. Try the city or the three-letter code on your booking.' };
  if (to === airport) return { error: 'Your departure and destination airports are the same.' };
  const kind = to ? flightKind(airport, to) : input.type;
  if (!['domestic', 'short', 'long'].includes(kind)) return { error: 'Enter the airport you are flying to.' };
  if (dateProblem(input.date)) return { error: dateProblem(input.date) };
  const depart = parseClock(input.time);
  if (depart === null) return { error: 'Enter the time your flight leaves.' };
  const advice = arrivalAdvice(data, airport, kind), rule = deadlines(data, airport, kind);
  const extra = [0, 30, 60].includes(input.extra) ? input.extra : 0;
  const arrive = advice ? depart - advice.minutes - extra : null;
  return {
    airport, to, kind, depart, advice, extra, arrive, rule, dayBefore: arrive !== null && arrive < 0,
    bagBy: input.bags !== 'none' && rule?.bag ? depart - rule.bag : null, gateBy: rule?.gate ? depart - rule.gate : null,
    preclear: preclearsHere(airport, to), peak: airport.forecast?.peak_dates?.includes(input.date) ?? false,
  };
}

/* ---------- Shareable links ----------
   Only airports, dates, times and trip choices, kept after the # so they never reach a server.
   Passport answers are never written to a link. Older links that contain one still open, and it is dropped. */
const CODE = /^[A-Z]{3}$/, TIME = /^\d{2}:\d{2}$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
const CONNECTION = {
  from: CODE, via: CODE, to: CODE, date: DATE, arr: TIME, dep: TIME, layover: /^\d{1,4}$/, type: /^[DI]{2}$/, ticket: /^(single|separate)$/, bags: /^(none|checked)$/,
  recheck: /^(yes|no)$/, terminals: /^(same|different)$/, precleared: /^[01]$/, gate: /^\d{1,3}$/,
  inair: /^[A-Z0-9]{2}$/, outair: /^[A-Z0-9]{2}$/, interm: /^[A-Z0-9]{1,3}$/, outterm: /^[A-Z0-9]{1,3}$/,
};
const DEPARTURE = { at: CODE, to: CODE, date: DATE, time: TIME, type: /^(domestic|short|long)$/, bags: CONNECTION.bags, extra: /^(0|30|60)$/ };
const encode = (fields, input) => new URLSearchParams(Object.keys(fields).filter((k) => fields[k].test(String(input[k] ?? ''))).map((k) => [k, input[k]])).toString().replace(/%3A/g, ':');
const decode = (fields, text) => {
  const params = new URLSearchParams(text), result = {};
  for (const key of Object.keys(fields)) if (fields[key].test(params.get(key) ?? '')) result[key] = params.get(key);
  return result;
};
export function toHash(view, input) {
  const clean = { ...input };
  if (view === 'connection') {
    if (input.mode === 'duration') delete clean.dep; else delete clean.layover;
    if (input.from && input.to) delete clean.type;
    clean.precleared = { yes: '1', no: '0' }[input.precleared];
  } else if (input.to) delete clean.type;
  return `#${view}?${encode(view === 'connection' ? CONNECTION : DEPARTURE, clean)}`;
}
export function fromHash(hash) {
  const match = /^#(connection|departure)\?(.+)$/.exec(hash ?? '');
  if (!match) return null;
  const input = decode(match[1] === 'connection' ? CONNECTION : DEPARTURE, match[2]);
  if (match[1] === 'connection') {
    input.mode = input.layover ? 'duration' : 'time';
    if (input.precleared) input.precleared = input.precleared === '1' ? 'yes' : 'no';
    for (const key of ['gate', 'layover']) if (input[key] != null) input[key] = Number(input[key]);
  } else input.extra = Number(input.extra ?? 0);
  return { view: match[1], input };
}
