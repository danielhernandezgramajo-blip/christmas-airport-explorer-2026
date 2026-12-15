// Planner logic. Pure functions with no page access, so they can be tested on their own.
// Nothing here estimates the chance of missing a flight. Where no published time exists, the stage has no number.

export const SCENARIOS = [
  { id: 'ontime', name: 'Lands on time', delay: 0, queue: 'p50', queueName: 'typical' },
  { id: 'late30', name: '30 min late', delay: 30, queue: 'p75', queueName: 'slower' },
  { id: 'late60', name: '1 hour late', delay: 60, queue: 'p90', queueName: 'slowest' },
];
export const LEVELS = {
  comfortable: 'Comfortable', reasonable: 'Reasonable', tight: 'Tight', high: 'High risk', impossible: 'Not enough time', open: 'Not rated yet',
};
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
export const band = ([low, high]) => (high === null ? `over ${low - 1} min` : high === 0 ? 'on time or early' : low === 0 ? `up to ${high} min` : `${low}–${high} min`);

const isUS = (airport) => airport.country === 'United States';
const scopes = (airport) => [airport.iata, isUS(airport) ? 'US' : airport.region === 'Europe' ? 'EUROPE' : 'OTHER'];
/** Published advice on how early to arrive. Airport-specific advice comes first, then general advice for the region. */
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

/** Scheduled layover in minutes. Both times are local to the connecting airport, so no time-zone conversion is needed. */
export function layover(input) {
  const arrive = parseClock(input.arr);
  if (arrive === null) return { error: 'Enter the time your first flight lands.' };
  if (input.mode === 'duration') {
    const minutes = Number(input.layover);
    if (input.layover === '' || input.layover == null || !Number.isInteger(minutes)) return { error: 'Enter your layover in hours and minutes.' };
    if (minutes <= 0) return { error: 'The layover must be longer than zero.' };
    if (minutes > 2 * DAY) return { error: 'Layovers over 48 hours are separate trips. Use the departure planner instead.' };
    return { arrive, minutes, depart: arrive + minutes };
  }
  const leave = parseClock(input.dep);
  if (leave === null) return { error: 'Enter the time your next flight departs.' };
  if (leave === arrive) return { error: 'Your flights land and depart at the same time. Check both times.' };
  const minutes = leave > arrive ? leave - arrive : leave + DAY - arrive;
  return { arrive, minutes, depart: arrive + minutes };
}

export function validate(input, byCode) {
  if (!byCode[input.via]) return 'Choose a connecting airport from the list of 60 covered.';
  if (input.from && input.from === input.via) return 'Your origin and connecting airport are the same.';
  if (input.to && input.to === input.via) return 'Your destination and connecting airport are the same.';
  if (!validDate(input.date)) return 'Enter a valid travel date.';
  if (!['DD', 'DI', 'ID', 'II'].includes(input.type)) return 'Choose a connection type.';
  return layover(input).error ?? null;
}

/**
 * input: { via, from, to, date, arr, dep | layover, mode, type, ticket, bags, recheck, terminals, precleared, passport, gate, own }
 * Returns the scenarios, stages and rating. Every number carries the kind of evidence behind it.
 */
export function assessConnection(input, airport, data) {
  const { arrive, minutes, depart } = layover(input);
  const arrivesAbroad = input.type[0] === 'I', leavesAbroad = input.type[1] === 'I';
  const us = isUS(airport), separate = input.ticket === 'separate', checked = input.bags === 'checked';
  const code = airport.iata, kind = leavesAbroad ? 'long' : 'domestic';

  const gateRule = leavesAbroad ? 30 : 15;
  const gate = input.gate ?? gateRule;

  const controlled = arrivesAbroad && !input.precleared && (us || !leavesAbroad || separate);
  const waits = controlled ? data.immigration[code] : null;
  const hour = String(Math.floor(arrive / 60)).padStart(2, '0');
  const queue = waits ? waits[hour] ?? waits.all : null;
  // Published bands mix all passengers. Visitors wait longer than US citizens, so use their average when it is higher.
  const visitor = us && input.passport !== 'us';
  const queueMinutes = (key) => (queue ? Math.max(queue[key][1] ?? queue[key][0], visitor ? queue.avg_non ?? 0 : 0) : 0);

  // At US airports, arriving passengers collect checked bags even on one ticket.
  const usCollect = us && arrivesAbroad && !input.precleared && checked;
  const collect = checked && (separate || input.recheck === 'yes' || (usCollect && input.recheck !== 'no'));
  const screened = separate || (us && arrivesAbroad && !input.precleared) || code === 'LHR';

  const advice = arrivalAdvice(data, airport, kind);
  const lead = advice?.minutes ?? null;
  const local = data.connect[code] ?? null;
  const different = input.terminals === 'different';
  const minimum = local && !separate && !collect ? (different ? local.different : local.same) : null;

  const scenarios = SCENARIOS.map((s) => {
    const immigration = queueMinutes(s.queue), net = minutes - s.delay - immigration;
    return { ...s, immigration, net, left: net - gate };
  });
  const [best, middle, worst] = scenarios;
  const own = separate || !Number.isInteger(input.own) ? null : input.own;
  const unknownQueue = controlled && !queue;

  let level, reason;
  if (best.left <= 0) {
    level = 'impossible';
    reason = `Even with an on-time landing, nothing is left before the gate closes${queue ? ' after a typical immigration wait' : ''}.`;
  } else if (separate) {
    if (lead === null) { level = 'open'; reason = 'No verified arrival advice was found for this airport, so separate tickets cannot be rated.'; }
    else if (minutes < lead) { level = 'high'; reason = `On separate tickets you check in again. Your layover is shorter than the ${duration(lead)} advised before this type of flight.`; }
    else if (best.net < lead) { level = 'tight'; reason = `A typical immigration wait leaves less than the ${duration(lead)} advised before this type of flight.`; }
    else if (middle.net < lead) { level = 'tight'; reason = `You have the ${duration(lead)} advised before this type of flight, but a 30-minute delay would use it up.`; }
    else if (worst.net < lead) { level = 'reasonable'; reason = `A 30-minute delay still leaves the ${duration(lead)} advised before this type of flight.`; }
    else { level = 'comfortable'; reason = `An hour's delay still leaves the ${duration(lead)} advised before this type of flight.`; }
  } else if (minimum && minutes < minimum) {
    level = 'high'; reason = `Your layover is below the published guidance of ${minimum} minutes for this connection.`;
  } else if (middle.left <= 0) {
    level = 'high'; reason = 'A 30-minute delay would use all your time before the gate closes.';
  } else if (own !== null) {
    if (worst.left >= own) { level = 'comfortable'; reason = `Your own ${own}-minute allowance still fits if you land an hour late.`; }
    else if (middle.left >= own) { level = 'reasonable'; reason = `Your own ${own}-minute allowance still fits if you land 30 minutes late.`; }
    else if (best.left >= own) { level = 'tight'; reason = `Your own ${own}-minute allowance fits only if you land close to on time.`; }
    else { level = 'high'; reason = `Your own ${own}-minute allowance does not fit, even if you land on time.`; }
  } else if (worst.left <= 0) {
    level = 'tight'; reason = "An hour's delay would use all your time before the gate closes.";
  } else if (minimum) {
    if (worst.net >= minimum) { level = 'comfortable'; reason = `An hour's delay still leaves the published ${minimum} minutes for this connection.`; }
    else if (middle.net >= minimum) { level = 'reasonable'; reason = `A 30-minute delay still leaves the published ${minimum} minutes for this connection.`; }
    else { level = 'tight'; reason = `You meet the published ${minimum} minutes, but a 30-minute delay would take you below it.`; }
  } else if (lead !== null && worst.net >= lead) {
    level = 'comfortable'; reason = `An hour's delay still leaves ${duration(worst.net)}. Starting a trip here needs ${duration(lead)}.`;
  } else if (lead !== null && middle.net >= lead) {
    level = 'reasonable'; reason = `A 30-minute delay still leaves ${duration(middle.net)}. Starting a trip here needs ${duration(lead)}.`;
  } else {
    level = 'open'; reason = `Landing 30 minutes late leaves ${duration(middle.left)}. Nobody publishes walking and security times here, so choose how long you need.`;
  }
  // Without immigration data the calculation misses a step, so it never earns the best rating.
  if (unknownQueue && level === 'comfortable') { level = 'reasonable'; reason += ' Passport queues here are not published, so allow for them.'; }

  const stages = [{ id: 'leave', name: 'Leave the aircraft', evidence: 'none' }];
  if (controlled) {
    stages.push(queue
      ? { id: 'immigration', name: 'Immigration', evidence: 'observed', time: `${band(queue.p50)} typical`, detail: `${queue.over30}% waited over 30 min and ${queue.over60}% over an hour. Average: ${queue.avg_us} min for US citizens, ${queue.avg_non} min for others.`, source: 'cbp_awt' }
      : { id: 'immigration', name: 'Passport control', evidence: 'none' });
  } else if (arrivesAbroad && input.precleared) stages.push({ id: 'immigration', name: 'Immigration', evidence: 'rule', time: 'Already cleared', detail: 'You told us you cleared US immigration before departure.' });
  else if (arrivesAbroad || leavesAbroad) stages.push({ id: 'immigration', name: 'Passport control', evidence: 'none', detail: 'Only on some routes. Your airline can confirm.' });
  if (collect) stages.push({ id: 'bags', name: separate ? 'Collect and check in bags' : 'Collect and recheck bags', evidence: usCollect && !separate ? 'rule' : 'none', time: usCollect && !separate ? 'Required' : undefined, detail: usCollect && !separate ? 'US airports make you collect checked bags after immigration, even when they are tagged through. A few routes are exempt.' : undefined, source: usCollect ? 'ord_intl' : undefined });
  else if (checked && input.recheck !== 'no') stages.push({ id: 'bags', name: 'Checked bags', evidence: 'none', time: 'Ask at check-in', detail: 'Ask whether your bags are tagged to your final destination.' });
  if (separate && !checked) stages.push({ id: 'checkin', name: 'Check in for the next flight', evidence: 'none', detail: 'Check in online if you can.' });
  if (screened) stages.push({ id: 'security', name: 'Security', evidence: 'none' });
  else stages.push({ id: 'security', name: 'Security', evidence: 'none', detail: 'Only if your route takes you out of the secure area.' });
  stages.push({ id: 'walk', name: different ? 'Change terminal' : 'Walk to your gate', evidence: 'none' });
  stages.push({ id: 'gate', name: 'Gate closes', evidence: input.gate == null ? 'rule' : 'yours', time: clock(depart - gate), detail: input.gate == null ? `${gate} minutes before departure, using American Airlines' rule. Your boarding pass may differ.` : `${gate} minutes before departure, as you entered.`, source: input.gate == null ? 'aa_gate' : undefined });
  if (own !== null) for (const s of stages) if (s.evidence === 'none' && !s.time) s.covered = true;

  return { minutes, arrive, depart, gate, gateTime: depart - gate, overnight: depart >= DAY, long: minutes > DAY, scenarios, level, reason, stages,
    queue, queueHour: waits?.[hour] ? hour : null, controlled, unknownQueue, collect, usCollect, screened, separate, advice, minimum, local, own,
    arrivals: arrivalRecord(airport, arrivesAbroad, data), tips: tips({ input, separate, checked, collect, usCollect, controlled, us, level, minutes, depart, different, arrivesAbroad }) };
}

/** What is known about arrival delays at this airport for this kind of flight. */
export function arrivalRecord(airport, international, data) {
  const uk = data.uk[airport.iata]?.arrivals[international ? 'international' : 'domestic'];
  if (uk && uk.n >= 100) return { kind: 'bands', ...uk, source: 'caa_punctuality' };
  const share = data.us_arrivals_on_time[airport.iata]?.all;
  if (share != null && !international) return { kind: 'share', onTime: share, source: 'dot_atcr' };
  return null;
}

function tips({ input, separate, checked, collect, usCollect, controlled, us, level, minutes, depart, different, arrivesAbroad }) {
  const list = [];
  if (['impossible', 'high'].includes(level)) list.push(separate ? 'Move one of your flights, or ask whether both can go on one ticket.' : 'Ask your airline about a later connection before you travel.');
  if (level === 'tight') list.push('Look up the next flight on this route now, in case you need it.');
  if (separate) list.push('Your second airline does not have to wait or rebook you. Check its missed-flight rules and your insurance.');
  else list.push('On one ticket, your airline should help you rebook if a delay makes you miss the connection. Keep its app open.');
  if (checked && !collect) list.push('At check-in, ask where your bags are tagged to.');
  if (usCollect) list.push('Collect your bags straight after immigration, then hand them to the recheck desk.');
  else if (collect) list.push('Pack hand luggage only if you can. It removes the bag queue.');
  if (us && controlled) list.push('If you are eligible, use Mobile Passport Control or Global Entry.');
  if (different) list.push('Look up how to change terminals before you land.');
  if (depart >= DAY) list.push('This connection runs overnight. Check whether you can stay in the terminal and when security reopens.');
  if (minutes > DAY) list.push('Connections over 24 hours may not include bag transfer. Ask your airline.');
  if (arrivesAbroad || input.type[1] === 'I') list.push('Check visa and transit rules for this country.');
  return list.slice(0, 5);
}

export function planDeparture(input, airport, data) {
  if (!airport) return { error: 'Choose a departure airport from the list of 60 covered.' };
  if (!validDate(input.date)) return { error: 'Enter a valid travel date.' };
  const depart = parseClock(input.time);
  if (depart === null) return { error: 'Enter your scheduled departure time.' };
  if (!['domestic', 'short', 'long'].includes(input.type)) return { error: 'Choose a flight type.' };
  const advice = arrivalAdvice(data, airport, input.type), rule = deadlines(data, airport, input.type);
  const extra = [0, 30, 60].includes(input.extra) ? input.extra : 0;
  const arrive = advice ? depart - advice.minutes - extra : null;
  return {
    depart, advice, extra, arrive, rule, dayBefore: arrive !== null && arrive < 0,
    bagBy: input.bags === 'checked' && rule?.bag ? depart - rule.bag : null, gateBy: rule?.gate ? depart - rule.gate : null,
    peak: airport.forecast?.peak_dates.includes(input.date) ?? false,
  };
}

/* ---------- Shareable links: only airports, dates, times and choices, kept after the # so they never reach a server ---------- */
const CONNECTION = {
  via: /^[A-Z]{3}$/, from: /^[A-Z]{3}$/, to: /^[A-Z]{3}$/, date: /^\d{4}-\d{2}-\d{2}$/, arr: /^\d{2}:\d{2}$/, dep: /^\d{2}:\d{2}$/, layover: /^\d{1,4}$/,
  type: /^[DI]{2}$/, ticket: /^(single|separate)$/, bags: /^(none|checked)$/, recheck: /^(unknown|yes|no)$/, terminals: /^(unknown|same|different)$/,
  precleared: /^1$/, passport: /^(us|other)$/, gate: /^\d{1,3}$/, own: /^\d{1,3}$/,
};
const DEPARTURE = { at: /^[A-Z]{3}$/, date: CONNECTION.date, time: CONNECTION.arr, type: /^(domestic|short|long)$/, bags: CONNECTION.bags, extra: /^(0|30|60)$/ };
const encode = (fields, input) => new URLSearchParams(Object.keys(fields).filter((k) => fields[k].test(String(input[k] ?? ''))).map((k) => [k, input[k]])).toString().replace(/%3A/g, ':');
const decode = (fields, text) => {
  const params = new URLSearchParams(text), result = {};
  for (const key of Object.keys(fields)) if (fields[key].test(params.get(key) ?? '')) result[key] = params.get(key);
  return result;
};
export function toHash(view, input) {
  const clean = { ...input };
  if (view === 'connection') { if (input.mode === 'duration') delete clean.dep; else delete clean.layover; clean.precleared = input.precleared ? '1' : ''; }
  return `#${view}?${encode(view === 'connection' ? CONNECTION : DEPARTURE, clean)}`;
}
export function fromHash(hash) {
  const match = /^#(connection|departure)\?(.+)$/.exec(hash ?? '');
  if (!match) return null;
  const input = decode(match[1] === 'connection' ? CONNECTION : DEPARTURE, match[2]);
  if (match[1] === 'connection') {
    input.mode = input.layover ? 'duration' : 'time';
    input.precleared = input.precleared === '1';
    for (const key of ['gate', 'own', 'layover']) if (input[key] != null) input[key] = Number(input[key]);
  } else input.extra = Number(input.extra ?? 0);
  return { view: match[1], input };
}
