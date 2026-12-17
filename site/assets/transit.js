// Terminals and international transit. Pure functions with no page access, so they can be tested on their own.
// Every answer carries its source, and a gap in the data is reported as a gap: nothing here turns "not known" into "not needed".

export const STATUS = { required: 'Required', not: 'Normally not required', conditional: 'Conditional', unverified: 'Unable to verify' };
// The Schengen area, including Bulgaria and Romania since 2025. Source: European Commission.
export const SCHENGEN = new Set('AT BE BG HR CZ DK EE FI FR DE GR HU IS IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE CH'.split(' '));
const NOT_IN_EU_CUSTOMS = new Set(['CH', 'LI', 'NO', 'IS']);
const COMMON_TRAVEL = new Set(['GB', 'IE', 'JE', 'GG', 'IM']);
const US_AREA = new Set(['US', 'PR', 'VI']);
// Airports where US entry checks can be done before departure (US Customs and Border Protection).
const PRECLEARANCE = new Set('DUB SNN AUA BDA AUH NAS YYC YYZ YTZ YEG YHZ YUL YOW YVR YYJ YWG'.split(' '));
const NO_EXIT_CHECKS = new Set(['US', 'PR', 'VI', 'GB', 'IE', 'CA']); // no routine passport control when leaving

export const isUS = (airport) => US_AREA.has(airport.cc);
export const domesticPair = (a, b) => a.cc === b.cc || (isUS(a) && isUS(b));
export const canPreclear = (from, via) => !!from && PRECLEARANCE.has(from.iata) && isUS(via) && !isUS(from);
export const preclearsHere = (via, to) => PRECLEARANCE.has(via.iata) && !!to && isUS(to) && !isUS(via);

/* ---------- Airlines and terminals ---------- */
const minutesOf = (text) => +text.slice(0, 2) * 60 + +text.slice(3);
/** One flight's place in the world, as seen from the connecting airport: D domestic, S Schengen, N outside Schengen, I international elsewhere. */
export function zone(via, other, crosses) {
  if (other ? domesticPair(via, other) : crosses === false) return 'D';
  if (!SCHENGEN.has(via.cc)) return 'I';
  return other ? (SCHENGEN.has(other.cc) ? 'S' : 'N') : '?';
}
const APPLIES = { domestic: ['D'], international: ['I', 'S', 'N'], schengen: ['D', 'S'], non_schengen: ['N'] };
export const terminalName = (T, iata, code) => T.airports[iata]?.terminals[code] ?? null;

/**
 * Where an airline normally arrives or leaves. The most specific published line wins: route, then time of day, then type of flight.
 * Returns the possible terminals, never a guess between them.
 */
export function expectedTerminals(T, via, airline, { direction, other, crosses, minute = null, date = null }) {
  const airport = T.airports[via.iata];
  if (!airport) return { options: [], why: 'airport' };
  const all = Object.keys(airport.terminals);
  if (all.length === 1) return { options: all, source: airport.source, only: true };
  if (!airline) return { options: [], why: 'airline' };
  const here = zone(via, other, crosses), side = direction === 'arrive' ? 'arr' : 'dep';
  const rows = (airport.airlines?.[airline] ?? []).filter((r) => r[side]?.length && (!r.from || !date || date >= r.from) && (!r.to || !date || date <= r.to)
    && (!r.applies || here === '?' || APPLIES[r.applies].includes(here)) && (!r.routes || r.routes.includes(other?.iata)));
  if (!rows.length) return { options: [], why: 'unlisted' };
  const inHours = (r) => { const [a, b] = r.hours.split('-').map(minutesOf); return a < b ? minute >= a && minute < b : minute >= a || minute < b; };
  const timed = rows.filter((r) => r.hours), score = (r) => (r.routes ? 4 : 0) + (r.hours ? 2 : 0) + (r.applies ? 1 : 0);
  const open = timed.length && minute !== null ? rows.filter((r) => !r.hours || inHours(r)) : rows;
  const best = Math.max(...open.map(score)), chosen = open.filter((r) => score(r) === best);
  // When the type of flight is not known, every line that could apply is kept.
  const used = here === '?' ? open : chosen;
  return { options: all.filter((t) => used.some((r) => r[side].includes(t))), note: used.find((r) => r.note)?.note ?? null, source: used[0].source, checked: used[0].checked };
}

/** Both ends of the connection. The traveller's own answer always replaces the expected terminal. */
export function terminals(T, input, { from, via, to, cross, arrive, depart }) {
  const codes = Object.keys(T.airports[via.iata]?.terminals ?? {});
  const end = (chosen, airline, rest) => {
    const expected = expectedTerminals(T, via, airline, rest);
    if (codes.includes(chosen)) return { ...expected, options: [chosen], own: true, expected: expected.options };
    return { ...expected, own: false, expected: expected.options };
  };
  const clock = (n) => (n === null || n === undefined ? null : n % 1440);
  const note = T.airports[via.iata]?.note ?? null;
  const a = end(input.interm, input.inair, { direction: 'arrive', other: from, crosses: cross.in, minute: clock(arrive), date: input.date });
  const d = end(input.outterm, input.outair, { direction: 'leave', other: to, crosses: cross.out, minute: clock(depart), date: input.date });
  return { codes, arr: a, dep: d, single: codes.length === 1, note };
}
const fits = (list, code) => list.includes('*') || list.includes(code);
export function transferBetween(T, iata, a, b, flow) {
  for (const row of T.airports[iata]?.transfers ?? []) if ((!row.flow || row.flow === flow) && ((fits(row.a, a) && fits(row.b, b)) || (fits(row.a, b) && fits(row.b, a))) && (a !== b || (row.a.join() === row.b.join() && row.a.length === 1 && row.a[0] === a))) return row;
  return null;
}
/** relation: same, different, either (several are possible) or unknown. */
export function transfer(T, input, ctx) {
  const t = terminals(T, input, ctx), flow = `${zone(ctx.via, ctx.from, ctx.cross.in)}>${zone(ctx.via, ctx.to, ctx.cross.out)}`;
  const pairs = t.arr.options.flatMap((a) => t.dep.options.map((d) => [a, d])), known = pairs.length > 0;
  let relation = !known ? 'unknown' : pairs.every(([a, d]) => a === d) ? 'same' : pairs.every(([a, d]) => a !== d) ? 'different' : 'either';
  const stated = input.terminals === 'same' || input.terminals === 'different' ? input.terminals : null;
  const picked = t.arr.own && t.dep.own;
  if (stated && !picked && !t.single) relation = stated; // what the traveller says outranks what is expected
  const every = T.airports[ctx.via.iata]?.transfers ?? [];
  const exact = pairs.length === 1 ? transferBetween(T, ctx.via.iata, ...pairs[0], flow) : null;
  const rows = exact ? [exact] : known ? [...new Set(pairs.filter(([a, d]) => a !== d).map(([a, d]) => transferBetween(T, ctx.via.iata, a, d, flow)))] : every;
  const worst = (values, order) => order.find((v) => values.includes(v)) ?? null;
  const pool = rows.filter(Boolean), gap = rows.length !== pool.length || !rows.length;
  // What the change of terminal does to the rest of the journey.
  const leaves = relation === 'same' ? 'no' : relation === 'different' ? (gap || pool.length > 1 ? (pool.length && pool.every((r) => r.leaves === 'yes') && !gap ? 'yes' : pool.length && pool.every((r) => r.leaves === 'no') && !gap ? 'no' : 'maybe') : pool[0].leaves)
    : pool.length && pool.every((r) => r.leaves === 'no') && !gap ? 'no' : 'maybe';
  const security = relation === 'same' ? null : gap ? 'unverified' : pool.every((r) => r.security === pool[0].security) ? (relation === 'different' ? pool[0].security : pool[0].security === 'not' ? 'not' : 'conditional') : worst(pool.map((r) => r.security), ['conditional', 'required', 'not']) && 'conditional';
  return { ...t, relation, stated: !!stated && !picked, flow, row: relation !== 'same' || exact ? exact : null, rows: pool, leaves, security };
}

/* ---------- The eight procedures ---------- */
const ruleFor = (T, iata, id, a, b) => (T.airports[iata]?.rules ?? []).find((r) => r.id === id && (r.in === '*' || r.in === a || (r.in === 'I' && a !== 'D')) && (r.out === '*' || r.out === b || (r.out === 'I' && b !== 'D'))) ?? null;

/**
 * ctx: { from, via, to, cross, arrive, depart }. Returns entry, exit, customs, bags, recheck, checkin, security and transfer, each with a status and a reason.
 * The eight are judged one by one. Unknown answers give Conditional, and airports without published rules give Unable to verify.
 */
export function transit(T, input, ctx, exceptions = {}) {
  const { from, via, to, cross } = ctx, us = isUS(via), code = via.iata, schengen = SCHENGEN.has(via.cc);
  const a = zone(via, from, cross.in), b = zone(via, to, cross.out);
  const single = input.ticket === 'single', separate = input.ticket === 'separate', ticketUnknown = !single && !separate;
  const checked = input.bags === 'checked', noBags = input.bags === 'none', bagsUnknown = !checked && !noBags;
  const move = transfer(T, input, ctx);
  const routes = from ? exceptions[`${from.iata}-${code}`] ?? [] : [];
  const pilot = separate ? null : routes.find((r) => !input.inair || r.codes.includes(input.inair)) ?? null;
  const selfBags = checked && (input.recheck === 'yes' || (separate && input.recheck !== 'no'));
  // Do bags, check-in or the terminals themselves take the traveller out of the secure area?
  const byBags = selfBags ? 'yes' : separate || ticketUnknown || (checked && input.recheck !== 'no') ? 'maybe' : 'no';
  const landside = byBags === 'yes' || move.leaves === 'yes' ? 'yes' : byBags === 'maybe' || move.leaves === 'maybe' ? 'maybe' : 'no';
  const list = {}, set = (id, status, text, source = null, more = {}) => { list[id] = { id, status, text, source, ...more }; };
  const because = byBags === 'yes' ? 'You enter the country to collect bags or check in again.' : 'You enter the country because the change of terminal is outside the secure area.';
  const only = byBags === 'maybe' && move.leaves === 'maybe' ? 'Only if you leave the transit area, to collect bags, check in again or change terminal.'
    : byBags === 'maybe' ? 'Only if you leave the transit area, for example to check in again.' : 'Only if your change of terminal takes you out of the transit area.';

  /* 1. Entry immigration */
  const cleared = us && canPreclear(from, via) && input.precleared === 'yes', mayClear = us && canPreclear(from, via) && !['yes', 'no'].includes(input.precleared);
  const entryRule = ruleFor(T, code, 'entry', a, b), exitRule = ruleFor(T, code, 'exit', a, b), bagRule = ruleFor(T, code, 'bags', a, b), customsRule = ruleFor(T, code, 'customs', a, b);
  if (us) {
    if (a === 'D') set('entry', 'not', 'You arrive on a domestic flight.');
    else if (cleared) set('entry', 'not', `Already done at ${from.iata}, so you land like a domestic passenger.`, 'cbp_preclearance', { done: true });
    else set('entry', mayClear ? 'conditional' : 'required', mayClear ? `Unless you clear US immigration at ${from.iata} before you fly. Not every flight or passenger does.` : 'You clear immigration at the first US airport, even if you are only connecting.', mayClear ? 'cbp_preclearance' : 'cbp_entry', { assumed: mayClear });
  } else if (a === 'D') set('entry', 'not', 'You arrive on a domestic flight.');
  else if (schengen && a === 'S') set('entry', 'not', 'You arrive from inside the Schengen area.', 'eu_schengen');
  else if (!schengen && from && COMMON_TRAVEL.has(from.cc) && COMMON_TRAVEL.has(via.cc)) set('entry', 'conditional', 'Checks vary between the UK, Ireland, the Channel Islands and the Isle of Man.');
  else if (a === '?' || b === '?') set('entry', 'conditional', 'It depends on whether each flight stays inside the Schengen area.', 'eu_schengen');
  else if (b === 'D' && entryRule) set('entry', entryRule.status, entryRule.text, entryRule.source);
  else if (b === 'D' || b === 'S') set('entry', 'required', schengen ? 'You enter the Schengen area here. Non-EU travellers may also give fingerprints and a photo.' : 'You enter the country here before your domestic flight.', schengen ? 'eu_schengen' : null);
  else if (entryRule?.status === 'required') set('entry', 'required', entryRule.text, entryRule.source);
  else if (landside === 'yes') set('entry', 'required', because, byBags === 'yes' ? null : move.row?.source);
  else if (!schengen && !entryRule && byBags === 'no' && !move.codes.length) set('entry', 'unverified', `We found no published rule for connecting passengers in ${via.city}.`);
  else if (landside === 'maybe') set('entry', 'conditional', only, entryRule?.source ?? (schengen ? 'eu_schengen' : null));
  else if (entryRule) set('entry', entryRule.status, entryRule.text, entryRule.source);
  else if (schengen) set('entry', 'not', 'You stay in the international transit area between two flights outside Schengen.', 'eu_transit_visa');
  else set('entry', 'unverified', `We found no published rule for connecting passengers in ${via.city}.`);
  const entry = list.entry.status, enters = entry === 'required' ? 'yes' : entry === 'not' ? 'no' : 'maybe';

  /* 2. Exit passport control */
  if (b === 'D') set('exit', 'not', 'Your next flight is domestic.');
  else if (NO_EXIT_CHECKS.has(via.cc)) set('exit', 'not', 'This country has no routine passport control when you leave. Your airline checks your documents.');
  else if (schengen && b === 'S') set('exit', 'not', 'Your next flight stays inside the Schengen area.', 'eu_schengen');
  else if (schengen && (a === 'S' || a === 'D') && b === 'N') set('exit', 'required', 'You leave the Schengen area here, so your passport is checked before the next flight.', via.cc === 'NL' ? 'nl_transit' : 'eu_schengen');
  else if (exitRule) set('exit', exitRule.status, exitRule.text, exitRule.source);
  else if (a === 'D') set('exit', 'conditional', 'Many countries check passports before an international departure.');
  else if (enters === 'yes' && code !== 'BCN') set('exit', schengen ? 'required' : 'conditional', 'Having entered the country, you leave it again before your next flight.', schengen ? 'eu_schengen' : null);
  else if (enters === 'no' || code === 'BCN') set('exit', 'not', 'You do not enter the country, so you do not leave it.', list.entry.source);
  else if (entry === 'conditional') set('exit', 'conditional', 'Only if you enter the country during your connection.');
  else set('exit', 'unverified', `We found no published rule for connecting passengers in ${via.city}.`);

  /* 3 to 5. Baggage collection, customs and baggage recheck */
  const arriving = us && a !== 'D' && !cleared; // first US airport
  const conflict = arriving && checked && input.recheck === 'no';
  const recheckSource = { ORD: 'ord_intl', SEA: 'sea_connect', JFK: 'jfk_connect', ATL: 'atl_faq' }[code] ?? 'cbp_irbs';
  if (noBags) { set('bags', 'not', 'You have no checked bags.'); set('recheck', 'not', 'You have no checked bags.'); }
  else if (arriving) {
    const skip = pilot?.bags, text = skip ? `Some ${pilot.airlines} passengers on this route can skip this. Ask your airline before you fly.` : `${conflict ? 'You said your bags are tagged through. In the US you normally still collect them' : bagsUnknown ? 'If you check a bag, you normally collect it here' : 'You normally collect them here'}, even if the tag shows your final airport.`;
    const status = skip || bagsUnknown ? 'conditional' : 'required', where = skip ? pilot.source : recheckSource;
    set('bags', status, text, where);
    set('recheck', status, skip ? 'Only if you have to collect your bags.' : separate ? 'On separate tickets, drop your bags at your next airline\'s counter.' : 'After customs, hand your bags back at the recheck desk.', where);
  } else if (bagRule?.status === 'required' || (bagRule?.status === 'conditional' && !selfBags)) {
    // Some airports make every checked bag stop here before a domestic flight, whatever the tag says.
    const status = bagRule.status === 'required' && checked ? 'required' : 'conditional';
    set('bags', status, bagRule.text, bagRule.source);
    set('recheck', status, status === 'required' ? 'After customs, hand your bags back to your airline.' : 'Only if you have to collect your bags.', bagRule.source);
  } else if (selfBags) {
    set('bags', 'required', input.recheck === 'yes' ? 'Your bags are not tagged to your final airport, so you collect them here.' : 'On separate tickets, bags are normally tagged only to this airport. Plan to collect them unless your airline confirms otherwise.', bagRule?.source);
    set('recheck', 'required', 'Bag drop closes well before departure. Check your airline\'s deadline.');
  } else if (checked && input.recheck === 'no' && !separate) {
    set('bags', 'not', 'You said your bags are tagged to your final airport.', bagRule?.source); set('recheck', 'not', 'You said your bags are tagged to your final airport.');
  } else {
    const text = separate && checked ? 'You said they go straight through. On separate tickets, confirm that with both airlines.' : bagsUnknown ? 'It depends on whether you check a bag, and how it is tagged.' : bagRule?.text ?? 'Ask at check-in whether they are tagged to your final airport.';
    set('bags', 'conditional', text, { AMS: 'ams_transfer', LHR: 'lhr_connect', CDG: 'cdg_connect' }[code] ?? bagRule?.source); set('recheck', 'conditional', 'Only if you have to collect your bags.');
  }
  if (a === 'D') set('customs', 'not', 'You arrive on a domestic flight.');
  else if (cleared) set('customs', 'not', `Already done at ${from.iata}.`, 'cbp_preclearance');
  else if (us) set('customs', mayClear ? 'conditional' : 'required', mayClear ? `Unless you clear customs at ${from.iata} before you fly.` : 'You clear customs at the first US airport, with any bags you checked.', mayClear ? 'cbp_preclearance' : 'cbp_entry');
  else if (customsRule) set('customs', customsRule.status, customsRule.text, customsRule.source);
  else if (schengen && a === 'S' && ![from?.cc, via.cc].some((c) => NOT_IN_EU_CUSTOMS.has(c))) set('customs', 'not', 'You arrive from inside the EU customs area.');
  else if (enters === 'no' && b !== 'D' && b !== 'S' && byBags === 'no') set('customs', 'not', noBags ? 'You stay in the transit area, so you do not pass customs.' : 'You stay in the transit area and your bags travel on.', list.entry.source);
  else if (list.bags.status === 'required') set('customs', 'required', 'You take your bags through customs when you leave the baggage hall.');
  else if (entry === 'unverified' && b !== 'D') set('customs', 'unverified', `We found no published rule for connecting passengers in ${via.city}.`);
  else if (noBags) set('customs', 'conditional', enters === 'yes' ? 'You may walk through customs on your way out, even with no checked bags.' : 'Only if you enter the country during your connection.');
  else set('customs', 'conditional', 'It depends on where your bags are tagged to. Follow the signs at the airport.');

  /* 6. Check-in */
  if (single) set('checkin', 'not', 'One booking normally covers both flights. Have both boarding passes before you travel.');
  else if (ticketUnknown) set('checkin', 'conditional', 'Only if your flights are on separate bookings.');
  else set('checkin', selfBags || arriving && checked ? 'required' : 'conditional', selfBags || checked ? 'Separate bookings mean you check in again and drop your bags.' : 'Check in online and save your boarding pass before you travel.');

  /* 7. Security */
  const secure = ruleFor(T, code, 'security', a, b);
  if (pilot?.security && (arriving || secure?.status === 'required')) set('security', 'conditional', `Some ${pilot.airlines} passengers on this route can skip a second check. Ask your airline.`, pilot.source);
  else if (arriving) set('security', 'required', 'After customs, you go through security again before your next flight.', code === 'JFK' ? 'jfk_connect' : 'tsa_oss', { assumed: mayClear });
  else if (selfBags) set('security', 'required', 'You check in again, so you go through security like any departing passenger.');
  else if (secure?.status === 'required') set('security', 'required', secure.text, secure.source);
  else if (move.security === 'required') set('security', 'required', 'Changing terminal here means going through security again.', move.row?.source);
  else if (secure?.status === 'conditional') set('security', 'conditional', secure.text, secure.source);
  else if (separate || ticketUnknown && !us) set('security', 'conditional', 'Only if you leave the secure area, for example to check in again.');
  else if (move.relation !== 'same' && move.security === 'unverified' && !us) set('security', 'unverified', `We found no published rule for connecting passengers in ${via.city}. Many airports check them again.`);
  else if (move.relation !== 'same' && move.security && move.security !== 'not') set('security', 'conditional', 'Only if your change of terminal takes you out of the secure area, or the airport checks transfer passengers.', move.row?.source);
  else if (secure) set('security', secure.status, secure.text, secure.source);
  else if (us) set('security', 'not', cleared ? 'You were screened before boarding, and you stay inside the secure area.' : 'You arrive inside the secure area and stay there.', move.relation !== 'same' ? move.row?.source ?? move.rows[0]?.source : null);
  else set('security', 'unverified', `We found no published rule for connecting passengers in ${via.city}. Many airports check them again.`);

  /* 8. Terminal transfer */
  const names = (t) => t.options.map((c) => terminalName(T, code, c));
  if (move.single) set('transfer', 'not', move.note ?? 'The airport has one terminal building. Gates can still be far apart.', move.arr.source);
  else if (move.relation === 'same') set('transfer', 'not', move.stated ? 'You said both flights use the same terminal.' : `Both flights are expected at ${names(move.arr)[0]}. Gates can still be far apart.`, move.stated ? null : move.arr.source);
  else if (move.relation === 'different') set('transfer', 'required', move.row?.text ?? 'Look up the route and the shuttle before you land.', move.row?.source);
  else if (move.relation === 'either') set('transfer', 'conditional', 'Your airline uses more than one terminal. Check both on your booking.', move.arr.source ?? move.dep.source);
  else set('transfer', 'unverified', move.codes.length ? 'Add your airlines, or choose your terminals, to see whether you change.' : `We found no official terminal data for ${via.city}.`);

  return { list, move, a, b, us, schengen, arriving, cleared, mayClear, pilot, selfBags, conflict, landside, enters, single, separate, ticketUnknown, checked, noBags, bagsUnknown, documents: documents(T, { via, a, b, entry, enters }) };
}

/** General alerts about permission to enter or transit. They never decide whether a person needs a visa. */
function documents(T, { via, a, entry, enters }) {
  if (a === 'D' || a === 'S') return null;
  const region = isUS(via) ? 'US' : SCHENGEN.has(via.cc) ? 'SCHENGEN' : via.cc, known = T.documents[region] ?? null;
  const common = entry === 'not' && (!known || known.airside === 'entry' || known.airside === 'always');
  if (common) return known && known.airside === 'entry' ? { tone: 'note', title: 'If you leave the transit area', text: known.text, sources: known.sources } : null;
  const title = enters === 'yes' ? 'Your connection may require permission to enter this country.' : entry === 'not' ? 'Some travellers need an airport transit visa.' : 'You may need permission to enter or transit this country.';
  // Entering the Schengen area needs more than the airport transit visa that the general text describes.
  const entering = region === 'SCHENGEN' && enters === 'yes' ? 'You enter the Schengen area on this route, so some travellers need a visa. An airport transit visa does not cover it.' : null;
  return { tone: enters === 'yes' ? 'warn' : 'note', title, sources: known?.sources ?? [], text: entering ?? known?.text ?? 'We found no official transit page for this country. Ask your airline or its embassy what your passport needs.' };
}
