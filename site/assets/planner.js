// Planner logic. Pure functions with no page access, so they can be tested on their own.
// Three kinds of number appear here and are never mixed up: recorded last season, published rules, and the traveller's own what-ifs.
// Steps nobody publishes times for are listed by name and never given a number. Nothing here estimates the chance of missing a flight.

export const LEVELS = {
  none: 'Not enough time', short: 'Very short connection', below: 'Shorter than advised', selfshort: 'Risky on separate tickets', little: 'Little room for delays',
  self: 'Self-transfer: confirm each step', depends: 'Possible, with steps to confirm', roomy: 'Room for delays, with steps to confirm',
};
export const MAX_DELAY = 120;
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
export const addDays = (iso, days) => new Date(+new Date(`${iso}T12:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
export const band = ([low, high]) => (high === null ? `over ${low - 1} min` : high === 0 ? 'on time or early' : low === 0 ? `up to ${high} min` : `${low}\u2013${high} min`);
export const listed = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/* ---------- Places ---------- */
const SCHENGEN = new Set('AT BE BG HR CZ DK EE FI FR DE GR HU IS IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE CH'.split(' '));
const COMMON_TRAVEL = new Set(['GB', 'IE', 'JE', 'GG', 'IM']);
const US_AREA = new Set(['US', 'PR', 'VI']);
// Airports where US entry checks can be done before departure (US Customs and Border Protection).
const PRECLEARANCE = new Set('DUB SNN AUA BDA AUH NAS YYC YYZ YTZ YEG YHZ YUL YOW YVR YWG'.split(' '));
const NO_EXIT_CHECKS = new Set(['US', 'PR', 'VI', 'GB', 'IE', 'CA']); // no routine passport control when leaving

/** Turns places.json and airports.json into one lookup. Airports on the map also carry their own data. */
export function buildPlaces(list, airports) {
  const extra = Object.fromEntries(airports.map((a) => [a.iata, a]));
  return Object.fromEntries(list.airports.map(([iata, city, name, cc]) => {
    const [country, area] = list.countries[cc];
    return [iata, { iata, city, name, country, region: area === 'Europe' ? 'Europe' : 'Other', ...extra[iata], cc, covered: !!extra[iata] }];
  }));
}
export const domesticPair = (a, b) => a.cc === b.cc || (US_AREA.has(a.cc) && US_AREA.has(b.cc));
export const canPreclear = (from, via) => !!from && PRECLEARANCE.has(from.iata) && US_AREA.has(via.cc) && !US_AREA.has(from.cc);
const isUS = (airport) => US_AREA.has(airport.cc);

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
  if (!validDate(input.date)) return 'Enter a valid travel date.';
  return layover(input).error ?? null;
}

/* ---------- Connection: border checks ---------- */
/** applies: 'yes', 'maybe' or 'no'. Geography alone does not settle it, so preclearance, Schengen and staying airside are handled first. */
function borderCheck(input, { from, via, to, cross, leavesSecure }) {
  const name = 'Passport control';
  if (isUS(via)) {
    if (!cross.in) return { applies: 'no' };
    if (canPreclear(from, via) && input.precleared === 'yes') return { applies: 'no', cleared: true, source: 'cbp_preclearance' };
    return { applies: 'yes', name: 'US immigration', measured: true, assumed: canPreclear(from, via) && input.precleared !== 'no' };
  }
  if (SCHENGEN.has(via.cc)) {
    const cite = via.cc === 'NL' ? 'nl_transit' : 'eu_schengen';
    const inside = (place, crosses) => (place ? SCHENGEN.has(place.cc) : crosses ? null : true);
    const before = inside(from, cross.in), after = inside(to, cross.out);
    if (before === null || after === null) return { applies: 'maybe', name, detail: 'It depends on whether each flight stays inside the Schengen area.', source: cite };
    if (before && after) return { applies: 'no' };
    if (before) return { applies: 'yes', name, detail: 'You leave the Schengen area here, so your passport is checked before the next flight.', source: cite };
    if (after) return { applies: 'yes', name, entry: true, detail: 'You enter the Schengen area here. Non-EU travellers may also give fingerprints and a photo.', source: cite };
    return leavesSecure === 'yes' ? { applies: 'yes', name, entry: true, detail: 'You enter the country to collect bags or check in again.' }
      : leavesSecure === 'maybe' ? { applies: 'maybe', name, detail: 'Only if you leave the transit area, for example to check in again.', source: cite } : { applies: 'no', airside: true };
  }
  if (!cross.in && !cross.out) return { applies: 'no' };
  if (!cross.in) return NO_EXIT_CHECKS.has(via.cc) ? { applies: 'no' } : { applies: 'maybe', name, detail: 'Many countries check passports before an international departure.' };
  if (from && COMMON_TRAVEL.has(from.cc) && COMMON_TRAVEL.has(via.cc)) return { applies: 'maybe', name, detail: 'Checks vary between the UK, Ireland, the Channel Islands and the Isle of Man.' };
  if (!cross.out) return { applies: 'yes', name, entry: true, detail: 'You enter the country here before your domestic flight.' };
  return leavesSecure === 'yes' ? { applies: 'yes', name, entry: true, detail: 'You enter the country to collect bags or check in again.' }
    : leavesSecure === 'maybe' ? { applies: 'maybe', name, detail: 'Only if you leave the transit area, for example to check in again.' } : { applies: 'no', airside: true };
}

/** Recorded US immigration waits for flights landing in the same hour last season. They describe last season, not this trip. */
export function recordedWait(code, arrive, passport, data) {
  const hours = data.immigration[code];
  if (!hours) return null;
  const hour = arrive === null ? null : String(Math.floor((arrive % DAY) / 60)).padStart(2, '0');
  const cell = hours[hour] ?? hours.all, citizen = passport === 'us';
  const typical = (citizen ? cell.avg_us : cell.avg_non) ?? cell.p50[1] ?? cell.p50[0];
  const open = cell.p90[1] === null;
  return { ...cell, hour: hours[hour] ? hour : null, citizen, typical, slow: Math.max(open ? cell.p90[0] : cell.p90[1], typical), open };
}

/* ---------- Connection: the assessment ---------- */
/** Time left at a given delay. This is time available, not time needed. */
export function simulate(r, delay = 0, pace = 'typical') {
  const immigration = r.wait ? r.wait[pace === 'slow' ? 'slow' : 'typical'] : 0;
  const toGate = r.minutes - delay - r.gate;
  return { delay, immigration, gate: r.gate, toGate, left: toGate - immigration, runsOut: Math.max(0, r.minutes - r.gate - immigration) };
}

/**
 * input: { from, via, to, date, mode, arr, dep | layover, ticket, bags, passport, terminals, recheck, precleared, gate }
 * Every choice may be missing or 'unknown'. Unknown steps are named in the result instead of being counted as zero.
 */
export function assessConnection(input, places, data) {
  const from = places[input.from], via = places[input.via], to = places[input.to], us = isUS(via), code = via.iata;
  const cross = crossings(input, places), { arrive, minutes, depart } = layover(input);
  const separate = input.ticket === 'separate', ticketUnknown = !['single', 'separate'].includes(input.ticket);
  const checked = input.bags === 'checked', bagsUnknown = !['none', 'checked'].includes(input.bags);
  const exception = from ? data.exceptions[`${from.iata}-${code}`] ?? null : null;
  const different = input.terminals === 'different';

  // Does the traveller have to leave the secure area to handle bags or check in?
  const selfBags = checked && (input.recheck === 'yes' || (separate && input.recheck !== 'no'));
  const leavesSecure = selfBags ? 'yes' : separate || ticketUnknown || (checked && input.recheck !== 'no') ? 'maybe' : 'no';
  const border = borderCheck(input, { from, via, to, cross, leavesSecure });
  const usArrival = us && border.applies === 'yes';
  const wait = border.measured ? recordedWait(code, arrive, input.passport, data) : null;

  const ownGate = Number.isInteger(input.gate), gate = ownGate ? input.gate : cross.out ? 30 : 15;

  /* Steps, in order. need: 'yes' or 'maybe'. 'say' is how the step reads inside a sentence. */
  const steps = [{ id: 'leave', name: 'Leave the plane', need: 'yes' }];
  if (border.applies !== 'no') {
    steps.push({ id: 'immigration', name: border.name, need: border.applies, say: wait ? null : border.measured ? 'US immigration' : 'passport control', wait: !!wait,
      detail: wait ? null : border.detail ?? 'No recorded waits are published for this airport.', source: wait ? 'cbp_awt' : border.source });
  } else if (border.cleared) steps.push({ id: 'immigration', name: 'US immigration', need: 'done', detail: `Already done at ${from.iata}, so you land like a domestic passenger.`, source: border.source });

  const conflict = usArrival && checked && input.recheck === 'no';
  if (usArrival && (checked || bagsUnknown)) {
    const pilot = exception?.bags && !separate;
    steps.push({ id: 'bags', name: 'Collect bags and hand them back', need: pilot || bagsUnknown ? 'maybe' : 'yes', say: 'bags',
      detail: pilot ? `Some ${exception.airlines} passengers on this route can skip this. Ask your airline before you fly.`
        : `${conflict ? 'You said your bags are tagged through. In the US you normally still collect them' : bagsUnknown ? 'If you check a bag, you normally collect it here' : 'You normally collect them here'}, clear customs, then hand them to the recheck desk.`,
      source: pilot ? exception.source : { ORD: 'ord_intl', SEA: 'sea_connect' }[code] ?? 'cbp_irbs' });
  } else if (selfBags) {
    steps.push({ id: 'bags', name: separate ? 'Collect bags and check in again' : 'Collect and recheck bags', need: 'yes', say: 'bags and check-in', detail: 'Bag drop closes well before departure. Check your airline\'s deadline.' });
  } else if (checked && input.recheck !== 'no') {
    steps.push({ id: 'bags', name: 'Checked bags', need: 'maybe', detail: 'Ask at check-in whether they are tagged to your final airport.' });
  } else if (checked && separate) {
    steps.push({ id: 'bags', name: 'Checked bags', need: 'maybe', detail: 'You said they go straight through. On separate tickets, confirm that with both airlines.' });
  }
  if (separate && !checked) steps.push({ id: 'checkin', name: 'Check in for your next flight', need: 'maybe', say: 'check-in', detail: 'Check in online and save your boarding pass before you travel.' });

  const heathrow = code === 'LHR';
  const screening = usArrival || heathrow || selfBags ? 'yes' : us && !separate && !different ? 'no' : 'maybe';
  if (screening !== 'no') {
    const pilot = exception?.security && !separate;
    steps.push({ id: 'security', name: 'Security', need: pilot ? 'maybe' : screening, say: 'security',
      detail: pilot ? `Some ${exception.airlines} passengers on this route can skip a second check. Ask your airline.` : screening === 'maybe' ? border.entry ? 'Many airports check passengers again after an international flight.' : 'Only if your route takes you out of the secure area, or the airport checks transfer passengers.' : heathrow ? 'Every connecting passenger at Heathrow goes through security.' : 'You go through security again before your next flight.',
      source: pilot ? exception.source : heathrow ? 'lhr_connect' : usArrival ? 'tsa_oss' : undefined });
  }
  if (PRECLEARANCE.has(code) && to && US_AREA.has(to.cc)) steps.push({ id: 'immigration', name: 'US checks before boarding', need: 'maybe', say: 'US checks before boarding', detail: `Many US flights from ${via.city} clear US immigration here, before you board.`, source: 'cbp_preclearance' });
  steps.push(different ? { id: 'walk', name: 'Change terminal', need: 'yes', say: 'changing terminal', detail: 'Look up the route and the shuttle before you land.' }
    : { id: 'walk', name: 'Get to your next gate', need: 'yes', say: 'getting to your gate', detail: input.terminals === 'same' ? null : 'Check whether it is in another terminal.' });

  const local = data.connect[code] ?? null;
  const published = local?.same && !separate && !selfBags ? { minutes: different ? local.different : local.same, other: !different && input.terminals !== 'same' && local.different !== local.same ? local.different : null, text: local.text, source: local.source } : null;
  // Separate tickets mean a fresh departure, so advice for passengers starting a trip is a fair comparison. It is not a minimum connection time.
  const compare = separate ? arrivalAdvice(data, via, to ? flightKind(via, to) : cross.out ? 'long' : 'domestic') : null;

  const r = { minutes, arrive, depart, gate, ownGate, gateTime: depart === null ? null : depart - gate, overnight: depart !== null && depart >= DAY, long: minutes > DAY,
    from, via, to, cross, us, usArrival, border, wait, separate, ticketUnknown, checked, bagsUnknown, different, conflict, exception, selfBags, steps, local, published, compare,
    preclear: canPreclear(from, via), peak: via.forecast?.peak_dates?.includes(input.date) ?? false };
  r.unknown = steps.filter((s) => s.say && s.need === 'yes').map((s) => s.say);
  r.possible = steps.filter((s) => s.say && s.need === 'maybe').map((s) => s.say);

  const now = simulate(r), slowLate = simulate(r, 60, 'slow'), slowLast = simulate(r, MAX_DELAY, 'slow');
  const who = wait?.citizen ? 'US citizens' : 'visitors', about = (n) => duration(Math.max(5, 5 * Math.round(n / 5)));
  const open = wait ? `Immigration took ${who} ${wait.typical} min on average last season. That would leave about` : 'You have about';
  const spare = `${open} ${about(now.left)} for ${listed(r.unknown)}${r.possible.length ? `, and possibly ${listed(r.possible)}` : ''}.`;
  if (now.toGate <= 0) { r.level = 'none'; r.reason = 'The gate could close before you leave the first plane, even if you land on time.'; }
  else if (now.left <= 0) { r.level = 'short'; r.reason = `Immigration took ${who} ${wait.typical} min on average last season. That alone would use all your time.`; }
  else if (published && minutes < published.minutes) { r.level = 'below'; r.reason = local.text; }
  else if (separate && compare && minutes - now.immigration < compare.minutes) {
    r.level = 'selfshort';
    r.reason = `You check in again here. ${wait ? `After an average immigration wait, about ${about(minutes - now.immigration)} is left before departure` : `Your layover is ${duration(minutes)}`}, and people starting a trip here are told to arrive ${duration(compare.minutes)} early.`;
  } else if (slowLate.left <= 0) { r.level = 'little'; r.reason = `${spare} Landing an hour late could use it all.`; }
  else {
    r.level = separate ? 'self' : slowLast.left >= 60 ? 'roomy' : 'depends';
    r.reason = `${spare} We found no reliable published times for ${r.unknown.length + r.possible.length > 1 ? 'those steps' : 'that'}.`;
  }
  r.tips = tips(r, input);
  return r;
}
function tips(r, input) {
  const list = [], add = (title, text) => list.push({ title, text });
  const end = r.to?.iata ?? 'your final airport';
  if (['none', 'short', 'below'].includes(r.level) || (r.level === 'selfshort')) add(r.separate ? 'Move one of your flights' : 'Ask for a later connection', r.separate ? 'Or ask whether both can go on one booking.' : 'Contact your airline now, before seats fill up.');
  if (r.ticketUnknown) add('Check your booking', 'One booking reference for both flights means one ticket. Two references mean you check in twice.');
  if (r.separate) add('Protect the second flight', 'If you miss it, that airline may not rebook you. Read its rules and your insurance.');
  if (r.usArrival && r.checked && !r.exception?.bags) add('Collect your bags first', `Pick them up after immigration, even if the tag says ${end}, and hand them to the recheck desk.`);
  if (r.exception && !r.separate && r.usArrival) add('Ask about the faster transfer', `Some ${r.exception.airlines} passengers on this route keep their bags checked through.`);
  if (r.preclear && input.precleared !== 'yes' && input.precleared !== 'no') add('Ask about US preclearance', `If you clear US immigration at ${r.from.iata}, you skip it at ${r.via.iata}.`);
  if (r.overnight) add('Plan the night', 'Check that the terminal stays open and when security starts again.');
  if (r.level === 'little') add('Know your plan B', `Look up the next flight to ${end} now.`);
  if (r.border.entry && !r.us) add('Check entry rules', 'You may need a visa or permit for this country, even for a connection.');
  if (r.checked && !r.usArrival && !r.separate && input.recheck !== 'no' && !r.selfBags) add('Ask about your bags', `At check-in, ask if they are tagged to ${end}.`);
  if (r.different) add('Plan the terminal change', 'Look up the shuttle or walking route before you land.');
  if (r.wait) add('Try the faster line', 'See if you can use Mobile Passport Control, a free official app, or Global Entry.');
  if (!r.different && input.terminals !== 'same') add('Check both terminals', 'Your airline\'s app shows where you land and where you leave.');
  if (!r.separate) add('Act early if you are late', 'Open your airline\'s app as soon as you land and ask about the next flight.');
  add('Check the gate when you land', 'Gates change. Look at the screens or your airline\'s app before you start walking.');
  return list.slice(0, 3);
}

/** Plain advice for one position of the delay slider. */
export function delayAdvice(r, s) {
  if (s.left <= 0) return { tone: 'bad', text: `${s.left < 0 ? `You would be ${duration(s.left)} short` : 'You would have no time left'}, before counting any other step. Ask your airline about the next flight as soon as you know.` };
  if (r.published && r.minutes - s.delay < r.published.minutes) return { tone: 'warn', text: `This would leave less than the published ${r.published.minutes} min for connecting here.` };
  if (r.separate && r.compare && r.minutes - s.delay - s.immigration < r.compare.minutes) return { tone: 'warn', text: `This leaves less than the ${duration(r.compare.minutes)} advised for starting a trip here.` };
  return { tone: s.delay ? 'note' : 'plain', text: `It has to cover ${listed(r.unknown)}. At ${duration(s.runsOut)} late, nothing would be left.` };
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
  if (!validDate(input.date)) return { error: 'Enter a valid travel date.' };
  const depart = parseClock(input.time);
  if (depart === null) return { error: 'Enter the time your flight leaves.' };
  const advice = arrivalAdvice(data, airport, kind), rule = deadlines(data, airport, kind);
  const extra = [0, 30, 60].includes(input.extra) ? input.extra : 0;
  const arrive = advice ? depart - advice.minutes - extra : null;
  return {
    airport, to, kind, depart, advice, extra, arrive, rule, dayBefore: arrive !== null && arrive < 0,
    bagBy: input.bags !== 'none' && rule?.bag ? depart - rule.bag : null, gateBy: rule?.gate ? depart - rule.gate : null,
    preclear: !!to && PRECLEARANCE.has(airport.iata) && US_AREA.has(to.cc), peak: airport.forecast?.peak_dates?.includes(input.date) ?? false,
  };
}

/* ---------- Shareable links ----------
   Only airports, dates, times and trip choices, kept after the # so they never reach a server.
   Passport answers are never written to a link. Older links that contain one still open, and it is dropped. */
const CODE = /^[A-Z]{3}$/, TIME = /^\d{2}:\d{2}$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
const CONNECTION = {
  from: CODE, via: CODE, to: CODE, date: DATE, arr: TIME, dep: TIME, layover: /^\d{1,4}$/, type: /^[DI]{2}$/, ticket: /^(single|separate)$/, bags: /^(none|checked)$/,
  recheck: /^(yes|no)$/, terminals: /^(same|different)$/, precleared: /^[01]$/, gate: /^\d{1,3}$/,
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
