// Unit checks for the planner logic. Usage: node tests/planner_check.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8');
const module = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const transitUrl = module(read('assets/transit.js'));
const X = await import(transitUrl), P = await import(module(read('assets/planner.js').replace('./transit.js', transitUrl.replaceAll("'", '%27'))));
const T = JSON.parse(read('data/terminals.json'));
const data = JSON.parse(read('data/planner.json')), places = P.buildPlaces(JSON.parse(read('data/places.json')), JSON.parse(read('data/airports.json')));
const sources = new Set(Object.keys(JSON.parse(read('data/insights.json')).sources));
const base = { from: 'SEA', via: 'ATL', to: 'ORD', date: '2026-12-22', arr: '12:00', dep: '14:00', mode: 'time' };
const go = (change) => { const input = { ...base, ...change }; assert.equal(P.validate(input, places), null); return P.assessConnection(input, places, data, T); };
const step = (r, id) => r.steps.find((s) => s.id === id);
let count = 0;
let bad = 0;
const test = (name, run) => { try { run(); count += 1; console.log(`PASS  ${name}`); } catch (e) { bad += 1; console.log(`FAIL  ${name}\n${e.stack.split('\n').filter((l) => !l.includes('data:text')).slice(0, 12).join('\n').slice(0, 700)}`); } };
const JFK = { from: 'LHR', via: 'JFK', to: 'MIA', arr: '15:10', dep: '18:00', ticket: 'single', bags: 'checked', passport: 'other' };

/* The journeys named in the product brief */
test('LHR-JFK-MIA is conditional, never reassuring', () => {
  const r = go(JFK);
  assert.equal(r.minutes, 170); assert.equal(r.gate, 15); assert.equal(r.wait.typical, 45); assert.equal(r.level, 'depends');
  assert.equal(P.simulate(r).left, 110); assert.equal(P.simulate(r, 0, 'slow').left, 65);
  assert.deepEqual(r.unknown, ['bags', 'customs', 'security', 'getting to your gate']);
  for (const id of ['bags', 'security', 'walk', 'leave']) assert.equal(step(r, id).need, 'yes', id);
  assert.match(r.reason, /no reliable published times/); assert.match(r.tips[0].title, /Collect your bags/);
});
test('a personal allowance no longer changes anything', () => { assert.deepEqual(go({ ...JFK, own: 20 }).level, go(JFK).level); assert.ok(!('own' in P.fromHash('#connection?via=JFK&own=20&arr=15:10&dep=18:00').input)); });
test('the JFK record matches the official file', () => {
  const w = go(JFK).wait;
  assert.deepEqual([w.n, w.avg_non, w.avg_us, w.over30, w.over60, w.hour], [63015, 45, 11, 30.7, 14, '15']);
});
test('90 minutes in Atlanta after an international flight has little room', () => {
  const r = go({ from: 'GUA', via: 'ATL', to: 'ORD', arr: '14:00', dep: '15:30', passport: 'other' });
  assert.equal(r.level, 'little'); assert.ok(step(r, 'immigration').wait); assert.equal(step(r, 'bags').need, 'maybe');
});
test('a domestic connection has no immigration or bag collection', () => {
  const r = go({ bags: 'checked', ticket: 'single' });
  assert.ok(!step(r, 'immigration')); assert.equal(r.wait, null); assert.equal(step(r, 'bags').need, 'maybe'); assert.equal(r.level, 'depends');
});
test('Heathrow international connection: security always, no passport control when airside', () => {
  const r = go({ from: 'GUA', via: 'LHR', to: 'NRT', ticket: 'single', bags: 'none' });
  assert.equal(step(r, 'security').need, 'yes'); assert.ok(!step(r, 'immigration')); assert.equal(r.gate, 30);
});
test('self-transfer with a checked bag adds passport control, bags and check-in', () => {
  const trip = { from: 'JFK', via: 'LHR', to: 'MAD', ticket: 'separate', bags: 'checked' }, r = go({ ...trip, dep: '15:15' });
  for (const id of ['immigration', 'bags', 'security']) assert.equal(step(r, id).need, 'yes', id);
  assert.equal(r.level, 'self'); assert.equal(go({ ...trip, dep: '13:30' }).level, 'selfshort');
});
test('missing waiting data is said, not counted as zero', () => {
  const r = go({ from: 'GUA', via: 'MAD', to: 'BCN', dep: '16:00' });
  assert.equal(r.wait, null); assert.equal(step(r, 'immigration').need, 'yes'); assert.ok(r.unknown.includes('passport control')); assert.match(r.reason, /passport control/);
});
test('an overnight connection rolls to the next day', () => {
  const r = go({ arr: '23:10', dep: '06:40' });
  assert.equal(r.minutes, 450); assert.ok(r.overnight); assert.equal(P.clock(r.gateTime), '06:25'); assert.ok(r.tips.some((t) => t.title === 'Plan the night'));
});
test("a New Year's Day journey works and is not called a forecast", () => { const r = go({ ...JFK, date: '2027-01-01' }); assert.equal(r.level, 'depends'); assert.match(r.reason, /last season/); });

/* Rules */
test('time left = layover - delay - immigration - gate, including below zero', () => {
  const r = go(JFK);
  for (let d = 0; d <= P.MAX_DELAY; d += 5) for (const pace of ['typical', 'slow']) {
    const s = P.simulate(r, d, pace);
    assert.equal(s.left, r.minutes - d - s.immigration - r.gate); assert.equal(s.toGate, r.minutes - d - r.gate);
  }
  const s = P.simulate(r, 120, 'slow'); assert.equal(s.left, -55); assert.equal(P.delayAdvice(r, s).tone, 'bad'); assert.match(P.delayAdvice(r, s).text, /55 min short/);
});
test('no result sounds like a guarantee', () => { for (const label of Object.values(P.LEVELS)) assert.doesNotMatch(label, /comfortable|reasonable|safe|fine|easy|plenty/i); });
test('steps without published times never carry a time', () => {
  for (const via of ['ATL', 'JFK', 'BOS', 'LHR', 'LGW', 'AMS', 'MAD', 'PTY', 'GUA', 'DUB', 'YYZ', 'DXB', 'NRT']) for (const from of ['LHR', 'SEA', 'CDG', 'GUA']) for (const to of ['ORD', 'MIA', 'BCN', 'LIM']) {
    if ([from, to].includes(via)) continue;
    for (const ticket of ['single', 'separate', 'unknown']) for (const bags of ['none', 'checked', 'unknown']) {
      const r = go({ from, via, to, ticket, bags, dep: '15:30' });
      for (const s of r.steps) if (!s.wait) assert.ok(!/\d+ ?(min|h)\b/.test(s.detail ?? ''), `${via} ${s.detail}`);
      assert.ok(P.LEVELS[r.level] && r.tips.length === 3 && !/undefined|null|NaN/.test(r.reason + r.tips.map((t) => t.title + t.text).join()), `${from} ${via} ${to}`);
      assert.ok(r.unknown.length >= 1);
    }
  }
});
test('US arrivals collect bags even when tagged through, and the conflict is explained', () => {
  const r = go({ ...JFK, recheck: 'no' });
  assert.ok(r.conflict); assert.equal(step(r, 'bags').need, 'yes'); assert.match(step(r, 'bags').detail, /You said your bags are tagged through/);
  assert.ok(!step(go({ ...JFK, bags: 'none' }), 'bags'));
});
test('pilot routes may skip bags and security, but only on one ticket', () => {
  const r = go({ from: 'LHR', via: 'DFW', to: 'AUS', bags: 'checked', ticket: 'single' });
  assert.equal(step(r, 'bags').need, 'maybe'); assert.equal(step(r, 'security').need, 'maybe');
  const incheon = go({ from: 'ICN', via: 'ATL', to: 'ORD', bags: 'checked', ticket: 'single' });
  assert.equal(step(incheon, 'bags').need, 'maybe'); assert.equal(step(incheon, 'security').need, 'yes');
  assert.equal(step(go({ from: 'LHR', via: 'DFW', to: 'AUS', bags: 'checked', ticket: 'separate' }), 'bags').need, 'yes');
});
test('preclearance removes US immigration only when confirmed', () => {
  const trip = { from: 'DUB', via: 'JFK', to: 'ORD', bags: 'checked' };
  assert.ok(go(trip).border.assumed); assert.ok(go(trip).wait); assert.ok(go(trip).tips.some((t) => /preclearance/.test(t.title)));
  const done = go({ ...trip, precleared: 'yes' }); assert.equal(done.wait, null); assert.equal(step(done, 'immigration').need, 'done'); assert.equal(step(done, 'bags').need, 'maybe');
  assert.equal(go({ ...JFK, precleared: 'yes' }).border.applies, 'yes');
  assert.ok(go({ from: 'CDG', via: 'DUB', to: 'BOS' }).steps.some((s) => s.name === 'US checks before boarding'));
});
test('Schengen rules decide passport control, not distance', () => {
  const at = (from, via, to, more) => step(go({ from, via, to, ticket: 'single', bags: 'none', ...more }), 'immigration')?.need ?? 'no';
  assert.equal(at('CDG', 'AMS', 'MAD'), 'no'); assert.equal(at('JFK', 'AMS', 'MAD'), 'yes'); assert.equal(at('MAD', 'AMS', 'JFK'), 'yes'); assert.equal(at('JFK', 'AMS', 'LHR'), 'no');
  assert.equal(at('JFK', 'AMS', 'LHR', { ticket: 'separate', bags: 'checked' }), 'yes'); assert.equal(at('JFK', 'AMS', 'LHR', { ticket: 'unknown' }), 'maybe');
  assert.equal(at('DUB', 'LHR', 'EDI'), 'maybe'); assert.equal(at('SJU', 'MIA', 'ORD'), 'no');
});
test('US citizens use their own average, unknown passports the longer one', () => {
  assert.equal(go({ ...JFK, passport: 'us' }).wait.typical, 11); assert.equal(go({ ...JFK, passport: 'unknown' }).wait.typical, 45);
});
test('the slower wait is the top of a published band', () => { const r = go(JFK); assert.equal(r.wait.slow, data.immigration.JFK['15'].p90[1]); assert.ok(r.wait.slow >= r.wait.typical); });
test('published guidance at Gatwick and Schiphol', () => {
  const lgw = (dep, more) => go({ from: 'JER', via: 'LGW', to: 'EDI', dep, ticket: 'single', ...more });
  assert.equal(lgw('12:50').level, 'below'); assert.equal(lgw('13:10').level, 'little'); assert.equal(lgw('13:15', { terminals: 'different' }).level, 'below'); assert.equal(lgw('13:10', { ticket: 'separate' }).published, null);
  assert.equal(P.delayAdvice(lgw('13:10'), P.simulate(lgw('13:10'), 15)).tone, 'warn');
});
test('arrival advice is compared only with separate tickets', () => { assert.equal(go({ ticket: 'single' }).compare, null); assert.equal(go({}).compare, null); assert.equal(go({ ticket: 'separate' }).compare.minutes, 120); });
test('impossible and very short connections say so', () => { assert.equal(go({ dep: '12:15' }).level, 'none'); assert.equal(go({ ...JFK, dep: '16:00' }).level, 'short'); });
test('the result never improves as the layover shortens', () => {
  const order = ['none', 'short', 'below', 'selfshort', 'little', 'self', 'depends', 'roomy'];
  for (const via of ['ATL', 'JFK', 'LHR', 'LGW', 'AMS', 'MAD', 'PTY', 'GUA']) for (const [from, to] of [['SEA', 'ORD'], ['CDG', 'BCN'], ['SEA', 'BCN']]) for (const ticket of ['single', 'separate']) {
    let last = 0;
    for (let layover = 5; layover < 900; layover += 5) { const at = order.indexOf(go({ from, via, to, ticket, mode: 'duration', layover }).level); assert.ok(at >= last, `${from} ${via} ${to} ${ticket} ${layover}`); last = at; }
  }
});
test('gate buffer is an example the traveller can replace', () => { assert.equal(go({}).gate, 15); assert.ok(!go({}).ownGate); assert.equal(go({ to: 'LHR' }).gate, 30); assert.equal(go({ gate: 0 }).gate, 0); assert.ok(go({ gate: 45 }).ownGate); });
test('a layover length alone is enough', () => { const r = go({ ...JFK, arr: '', dep: '', mode: 'duration', layover: 170 }); assert.equal(r.arrive, null); assert.equal(r.wait.hour, null); assert.equal(r.gateTime, null); });
test('invalid input is refused with a reason', () => {
  for (const layover of [0, -30, null, 2881, 1.5]) assert.ok(P.layover({ mode: 'duration', layover }).error, String(layover));
  for (const bad of [{ via: 'XXX' }, { via: '' }, { from: 'ATL' }, { to: 'ATL' }, { from: '' }, { to: '' }, { to: '?' }, { date: '2026-02-30' }, { arr: '' }, { dep: '12:00' }, { arr: '25:00' }]) assert.ok(P.validate({ ...base, ...bad }, places), JSON.stringify(bad));
});
test('airports outside the 60 on the map also work', () => { const r = go({ from: 'LHR', via: 'BOS', to: 'DEN' }); assert.equal(r.wait, null); assert.ok(r.unknown.includes('US immigration')); });
test('arrival records separate domestic and international', () => {
  assert.notEqual(P.arrivalRecord(places.LHR, true, data).n, P.arrivalRecord(places.LHR, false, data).n);
  assert.equal(P.arrivalRecord(places.JFK, true, data), null); assert.equal(P.arrivalRecord(places.JFK, false, data).kind, 'share');
});

/* Airlines, terminals and transit: the journeys in the terminal brief */
const status = (r) => Object.fromEntries(Object.values(r.checks).map((c) => [c.id, c.status]));
const ids = (r) => r.steps.map((s) => s.id).join(' ');
test('LHR-JFK-MIA on British Airways and American stays in Terminal 8', () => {
  const r = go({ ...JFK, inair: 'BA', outair: 'AA' });
  assert.deepEqual([r.move.arr.options, r.move.dep.options, r.move.relation], [['8'], ['8'], 'same']);
  assert.equal(r.wait.hall, 'Terminal 8'); assert.equal(r.wait.typical, T.immigration.JFK['8']['15'].avg_non); assert.match(r.reason, /Terminal 8/);
  assert.equal(ids(r), 'leave immigration bags customs recheck security walk'); assert.equal(step(r, 'walk').need, 'yes');
  assert.deepEqual(status(r), { entry: 'required', exit: 'not', customs: 'required', bags: 'required', recheck: 'required', checkin: 'not', security: 'required', transfer: 'not' });
});
test('LHR-JFK-MIA on Virgin Atlantic and Delta stays in Terminal 4', () => { const r = go({ ...JFK, inair: 'VS', outair: 'DL' }); assert.deepEqual([r.move.arr.options, r.move.dep.options, r.move.relation, r.wait.hall], [['4'], ['4'], 'same', 'Terminal 4']); });
test('JFK with different terminals: AirTrain, outside security, screened again', () => {
  const r = go({ ...JFK, inair: 'BA', outair: 'DL' });
  assert.equal(r.move.relation, 'different'); assert.equal(r.move.row.leaves, 'yes'); assert.equal(r.move.row.security, 'required'); assert.match(r.move.row.text, /AirTrain/); assert.equal(r.move.row.ride, undefined);
  assert.equal(ids(r), 'leave immigration bags customs recheck transfer security walk'); assert.ok(r.unknown.includes('changing terminal'));
  const home = go({ from: 'SEA', via: 'JFK', to: 'MIA', inair: 'AS', outair: 'DL', ticket: 'single', bags: 'none' }); assert.equal(status(home).security, 'required'); assert.equal(status(home).entry, 'not');
});
test('JetBlue at JFK depends on the time and type of flight', () => {
  const at = (change) => go({ ...JFK, inair: 'B6', outair: 'B6', mode: 'time', ...change }).move.arr.options;
  assert.deepEqual(at({ arr: '15:10' }), ['5']); assert.deepEqual(at({ arr: '22:30', dep: '07:00' }), ['4']); assert.deepEqual(at({ arr: '04:59', dep: '09:00' }), ['4']); assert.deepEqual(at({ arr: '05:00', dep: '09:00' }), ['5']);
  assert.deepEqual(at({ from: 'BOS', arr: '23:00', dep: '07:00' }), ['5']);
  const open = go({ ...JFK, inair: 'B6', outair: 'B6', arr: '', dep: '', mode: 'duration', layover: 170 }); assert.deepEqual(open.move.arr.options, ['4', '5']); assert.equal(open.move.relation, 'either'); assert.equal(status(open).transfer, 'conditional'); assert.equal(open.wait.hall, null);
});
test('GUA-MAD-CDG on Iberia crosses the Schengen border and changes building', () => {
  const r = go({ from: 'GUA', via: 'MAD', to: 'CDG', dep: '15:00', inair: 'IB', outair: 'IB', ticket: 'single', bags: 'checked', recheck: 'no' });
  assert.deepEqual([r.move.arr.options, r.move.dep.options], [['4S'], ['4']]); assert.equal(r.move.row.mode, 'train'); assert.equal(r.move.row.leaves, 'no');
  assert.deepEqual(status(r), { entry: 'required', exit: 'not', customs: 'conditional', bags: 'not', recheck: 'not', checkin: 'not', security: 'required', transfer: 'required' });
  assert.equal(r.documents.tone, 'warn'); assert.equal(r.documents.title, 'Your connection may require permission to enter this country.');
});
test('GUA-MAD-LHR stays outside Schengen and inside T4S', () => {
  const r = go({ from: 'GUA', via: 'MAD', to: 'LHR', dep: '15:00', inair: 'IB', outair: 'BA', ticket: 'single', bags: 'none' });
  assert.deepEqual([r.move.arr.options, r.move.dep.options, r.move.relation], [['4S'], ['4S'], 'same']); assert.equal(status(r).entry, 'not'); assert.equal(status(r).exit, 'not'); assert.equal(status(r).security, 'required');
  assert.match(r.documents.title, /airport transit visa/);
  const bus = go({ from: 'GUA', via: 'MAD', to: 'LHR', dep: '15:00', inair: 'IB', outair: 'FR', ticket: 'single', bags: 'none' }); assert.equal(status(bus).entry, 'conditional'); assert.equal(status(bus).transfer, 'required');
});
test('MAD-LHR-JFK keeps the passenger airside, with security', () => {
  const r = go({ from: 'MAD', via: 'LHR', to: 'JFK', dep: '15:00', inair: 'IB', outair: 'BA', ticket: 'single', bags: 'checked', recheck: 'no' });
  assert.deepEqual([r.move.arr.options, r.move.dep.options], [['5'], ['5']]); assert.equal(status(r).security, 'required'); assert.equal(status(r).entry, 'not'); assert.ok(!step(r, 'immigration')); assert.match(r.documents.title, /airport transit visa/);
});
test('MAD-LHR-EDI enters the UK before the domestic flight', () => {
  const r = go({ from: 'MAD', via: 'LHR', to: 'EDI', dep: '15:00', inair: 'BA', outair: 'BA', ticket: 'single', bags: 'checked', recheck: 'no' });
  assert.equal(status(r).entry, 'required'); assert.equal(status(r).exit, 'not'); assert.equal(status(r).security, 'required'); assert.equal(r.documents.tone, 'warn');
});
test('DUB-JFK-MIA with and without confirmed preclearance', () => {
  const trip = { ...JFK, from: 'DUB', inair: 'EI', outair: 'AA' }, yes = go({ ...trip, precleared: 'yes' }), no = go({ ...trip, precleared: 'no' }), unsure = go(trip);
  assert.deepEqual([status(yes).entry, status(yes).customs, yes.wait], ['not', 'not', null]); assert.equal(step(yes, 'immigration').need, 'done'); assert.equal(status(yes).security, 'required'); // Terminals 6 and 8
  assert.equal(status(no).entry, 'required'); assert.equal(status(no).bags, 'required'); assert.equal(status(unsure).entry, 'conditional'); assert.equal(step(unsure, 'immigration').need, 'yes'); assert.ok(unsure.wait);
  assert.equal(status(go({ ...trip, precleared: 'yes', outair: 'EI' })).security, 'not');
});
test('a self-transfer with a bag enters the country, collects, checks in and is screened', () => {
  const r = go({ from: 'JFK', via: 'LHR', to: 'MAD', dep: '17:00', inair: 'VS', outair: 'IB', ticket: 'separate', bags: 'checked' });
  assert.deepEqual(status(r), { entry: 'required', exit: 'not', customs: 'required', bags: 'required', recheck: 'required', checkin: 'required', security: 'required', transfer: 'required' });
  assert.equal(ids(r), 'leave immigration bags customs transfer recheck security walk'); assert.deepEqual([r.move.arr.options, r.move.dep.options], [['3'], ['5']]);
});
test('a codeshare follows the operating airline', () => { assert.deepEqual(go({ ...JFK, inair: 'VS' }).move.arr.options, ['4']); assert.deepEqual(go({ ...JFK, inair: 'AF', from: 'CDG' }).move.arr.options, ['1']); });
test('unknown terminal data is unable to verify, never no', () => {
  for (const [via, from, to] of [['GUA', 'MIA', 'LIM'], ['NRT', 'LHR', 'SYD'], ['BOS', 'LHR', 'DEN'], ['ATL', 'GUA', 'ORD'], ['MIA', 'GUA', 'LHR']]) {
    const r = go({ via, from, to, dep: '17:00', inair: 'AA', outair: 'DL', ticket: 'single', bags: 'none' }); assert.equal(r.move.relation, 'unknown'); assert.equal(status(r).transfer, 'unverified'); assert.ok(r.possible.includes('changing terminal'), via);
  }
  const r = go({ via: 'NRT', from: 'LHR', to: 'SYD', dep: '17:00', ticket: 'single', bags: 'none' }); assert.equal(status(r).entry, 'unverified'); assert.equal(status(r).security, 'unverified'); assert.ok(step(r, 'immigration').unverified);
  assert.equal(go({ ...JFK, inair: 'ZZ' }).move.arr.why, 'airline'); assert.equal(go({ ...JFK, inair: 'FR' }).move.arr.why, 'unlisted');
});
test('the Schengen border is judged by direction', () => {
  const at = (from, to) => { const s = status(go({ from, via: 'AMS', to, dep: '15:00', ticket: 'single', bags: 'none' })); return [s.entry, s.exit]; };
  assert.deepEqual(at('CDG', 'MAD'), ['not', 'not']); assert.deepEqual(at('JFK', 'MAD'), ['required', 'not']); assert.deepEqual(at('MAD', 'JFK'), ['not', 'required']); assert.deepEqual(at('JFK', 'LHR'), ['not', 'not']); assert.deepEqual(at('OTP', 'SOF'), ['not', 'not']); assert.deepEqual(at('DUB', 'LCA'), ['not', 'not']);
});
test('Gatwick has no airside transit', () => { const r = go({ from: 'BCN', via: 'LGW', to: 'JFK', dep: '17:00', inair: 'VY', outair: 'B6', ticket: 'single', bags: 'none' }); assert.equal(status(r).entry, 'required'); assert.equal(r.documents.tone, 'warn'); });
test('the traveller can correct any terminal', () => {
  const r = go({ ...JFK, inair: 'BA', outair: 'AA', outterm: '4' }); assert.ok(r.move.dep.own); assert.deepEqual(r.move.dep.expected, ['8']); assert.equal(r.move.relation, 'different');
  assert.equal(go({ ...JFK, inair: 'BA', outair: 'AA', terminals: 'different' }).move.relation, 'different'); assert.equal(go({ ...JFK, outterm: '99' }).move.dep.own, false);
  const ba = go({ from: 'MAD', via: 'LHR', to: 'MIA', dep: '17:00', inair: 'BA', outair: 'BA', ticket: 'single', bags: 'none' }); assert.deepEqual(ba.move.dep.options, ['3', '5']); assert.equal(ba.move.relation, 'either');
});
test('faster bag routes apply only to the airlines that run them', () => {
  const trip = { from: 'LHR', via: 'DFW', to: 'AUS', bags: 'checked', ticket: 'single', arr: '12:00', dep: '15:00' };
  assert.equal(status(go({ ...trip, inair: 'BA' })).bags, 'conditional'); assert.equal(status(go({ ...trip, inair: 'VS' })).bags, 'required'); assert.equal(status(go({ from: 'HND', via: 'ATL', to: 'ORD', bags: 'checked', ticket: 'single', inair: 'DL' })).bags, 'conditional');
});
test('Paris uses the published time for each pair of terminals', () => {
  const at = (interm, outterm, dep = '13:20') => go({ from: 'GUA', via: 'CDG', to: 'MAD', dep, interm, outterm, ticket: 'single', bags: 'none' });
  assert.equal(at('1', '2F').published.minutes, 120); assert.equal(at('1', '2G').published.minutes, 150); assert.equal(at('3', '3').published.minutes, 60); assert.equal(at('2E', '2F').published.minutes, 90); assert.equal(at('2E', '2E').published.minutes, 90); assert.equal(at('1', '2F').level, 'below');
});
test('every airport, airline pair and answer gives eight sourced or explained checks', () => {
  let n = 0;
  for (const via of [...Object.keys(T.airports), 'NRT', 'YYZ', 'BOS', 'ZRH', 'DUB']) for (const from of ['LHR', 'SEA', 'CDG', 'GUA', 'DUB']) for (const to of ['ORD', 'EDI', 'BCN', 'LIM']) {
    if ([from, to].includes(via)) continue;
    const codes = Object.keys(T.airports[via]?.airlines ?? { AA: 1 });
    for (const inair of [undefined, codes[0], codes.at(-1)]) for (const ticket of ['single', 'separate', 'unknown']) for (const bags of ['none', 'checked']) {
      const r = go({ from, via, to, inair, outair: codes[n % codes.length], ticket, bags, dep: '17:30' }); n += 1;
      assert.equal(Object.keys(r.checks).length, 8);
      for (const c of Object.values(r.checks)) { assert.ok(X.STATUS[c.status], c.id); assert.ok(c.text && !/undefined|null|NaN/.test(c.text), `${via} ${c.id} ${c.text}`); if (c.source) assert.ok(sources.has(c.source), c.source); }
      for (const c of Object.values(r.checks)) if (c.status === 'required' || c.status === 'unverified') assert.ok(r.steps.some((s) => s.name) && !r.reason.includes('undefined'));
      assert.ok(r.tips.length === 3 && r.unknown.length);
    }
  }
  assert.ok(n > 1000);
});

/* Departure */
const plan = (at, change) => P.planDeparture({ at, to: 'JFK', date: '2026-12-22', time: '16:30', bags: 'checked', extra: 0, ...change }, places, data);
test('departure: 3 h before an international 16:30 is 13:30', () => assert.equal(P.clock(plan('LHR').arrive), '13:30'));
test('departure: the destination sets the type of flight', () => {
  assert.equal(plan('ATL', { to: 'ORD' }).kind, 'domestic'); assert.equal(P.clock(plan('ATL', { to: 'ORD' }).arrive), '14:30');
  assert.equal(plan('AMS', { to: 'MAD' }).kind, 'short'); assert.equal(P.clock(plan('AMS', { to: 'MAD' }).arrive), '14:30');
});
test('departure: early flights roll back to the day before', () => { const r = plan('GUA', { date: '2027-01-01', time: '01:30', extra: 30 }); assert.equal(P.clock(r.arrive), '22:00'); assert.ok(r.dayBefore); });
test('departure: bag deadlines only where verified', () => { assert.equal(P.clock(plan('JFK', { to: 'LAX' }).bagBy), '15:30'); assert.equal(plan('LHR').bagBy, null); assert.equal(plan('JFK', { to: 'LAX', bags: 'none' }).bagBy, null); });
test('departure: general advice is marked as general', () => { assert.ok(plan('LHR').advice.specific); assert.ok(!plan('PTY').advice.specific); });
test('departure: invalid input is refused', () => { for (const bad of [{ at: 'XXX' }, { at: '' }, { to: '' }, { to: 'LHR' }, { time: '' }, { date: 'x' }]) assert.ok(plan('LHR', bad).error, JSON.stringify(bad)); });

/* Bogotá and the other hubs added before launch */
const BOG = { from: 'BCN', via: 'BOG', to: 'GUA', date: '2026-12-18', arr: '20:25', dep: '22:40', inair: 'AV', outair: 'AV' };
test('BCN-BOG-GUA: same terminal, security required, entry left open', () => {
  const r = go(BOG), c = r.checks;
  assert.equal(r.minutes, 135); assert.equal(P.clock(r.gateTime), '22:20'); assert.equal(r.gate, 20); assert.equal(r.level, 'depends');
  assert.deepEqual([r.move.arr.options, r.move.dep.options, r.move.relation], [['1'], ['1'], 'same']);
  assert.equal(c.security.status, 'required'); assert.equal(c.security.source, 'bog_security'); assert.equal(c.entry.status, 'conditional'); assert.equal(c.bags.status, 'conditional');
  assert.match(r.reason, /no reliable published times/); assert.ok(r.documents);
});
test('BCN-BOG-GUA: one airline is not taken as one ticket', () => { const r = go(BOG); assert.ok(r.sameAirline); assert.equal(r.checks.checkin.status, 'conditional'); assert.equal(r.tips[0].title, 'Check your booking'); });
test('BCN-BOG-GUA on one ticket with tagged bags stays airside', () => {
  const c = go({ ...BOG, ticket: 'single', bags: 'checked', recheck: 'no' }).checks;
  assert.deepEqual(['entry', 'exit', 'bags', 'customs', 'security'].map((k) => c[k].status), ['not', 'not', 'not', 'not', 'required']);
});
test('BCN-BOG-GUA on separate tickets enters Colombia', () => {
  const r = go({ ...BOG, ticket: 'separate', bags: 'checked' }); assert.equal(r.level, 'selfshort');
  assert.deepEqual(['entry', 'bags', 'customs', 'security'].map((k) => r.checks[k].status), ['required', 'required', 'required', 'required']);
});
test('a published gate deadline is used, and a personal one wins', () => { assert.equal(go(BOG).gateRule.source, 'avianca_airport'); assert.equal(go({ ...BOG, gate: 45 }).gate, 45); assert.match(P.gateText(go({ ...BOG, outair: 'CM' })), /Our example/); });
test('baggage rules differ by airport', () => {
  assert.equal(go({ from: 'GUA', via: 'MEX', to: 'GDL', ticket: 'single', bags: 'checked', recheck: 'no' }).checks.bags.status, 'required');
  assert.equal(go({ from: 'LHR', via: 'GRU', to: 'GIG', ticket: 'single', bags: 'checked', recheck: 'no' }).checks.bags.status, 'conditional');
  assert.equal(go({ from: 'LHR', via: 'SIN', to: 'SYD', inair: 'SQ', outair: 'SQ', ticket: 'single', bags: 'checked', recheck: 'no' }).checks.bags.status, 'not');
});
test('Toronto has border control between two international flights', () => assert.equal(go({ from: 'LHR', via: 'YYZ', to: 'MEX', inair: 'AC', outair: 'AC', ticket: 'single', bags: 'none' }).checks.entry.status, 'required'));
test('Asiana changes terminal in Singapore on 17 December', () => { const t = (date) => go({ from: 'ICN', via: 'SIN', to: 'SYD', inair: 'OZ', outair: 'SQ', date }).move.arr.options; assert.deepEqual([t('2026-12-16'), t('2026-12-17')], [['3'], ['4']]); });
test('San Salvador and Guatemala stay unverified', () => { for (const via of ['SAL', 'GUA']) { const c = go({ from: 'BCN', via, to: 'SJO', ticket: 'single', bags: 'checked', recheck: 'no' }).checks; assert.equal(c.entry.status, 'unverified'); assert.equal(c.security.status, 'unverified'); } });

/* Links */
test('links survive a round trip', () => {
  const input = { ...JFK, date: '2026-12-22', mode: 'time', terminals: 'same', precleared: 'no', gate: 20 }, back = P.fromHash(P.toHash('connection', input)).input;
  for (const [k, v] of Object.entries(input)) if (k !== 'passport') assert.equal(back[k], v, k);
  assert.equal(P.fromHash(P.toHash('connection', { ...base, mode: 'duration', layover: 95 })).input.layover, 95);
});
test('links carry airlines and terminals, and drop anything else', () => {
  const back = P.fromHash(P.toHash('connection', { ...JFK, date: '2026-12-22', mode: 'time', inair: 'BA', outair: 'B6', interm: '8', outterm: '5' })).input;
  assert.deepEqual([back.inair, back.outair, back.interm, back.outterm], ['BA', 'B6', '8', '5']);
  assert.deepEqual(P.fromHash('#connection?via=JFK&inair=British&interm=%3Cb%3E').input, { via: 'JFK', mode: 'time' });
});
test('links never carry passport answers or free text', () => {
  assert.doesNotMatch(P.toHash('connection', JFK), /passport|own/); assert.doesNotMatch(P.toHash('connection', { ...base, from: 'Ana <x>', note: 'ABC123' }), /Ana|ABC123/);
  assert.deepEqual(P.fromHash('#connection?via=<script>&arr=99').input, { mode: 'time' }); assert.equal(P.fromHash('#airport=LHR'), null);
});
test('links shared before HolidayFlight still open', () => {
  const old = P.fromHash('#connection?via=JFK&from=LHR&to=MIA&date=2026-12-22&arr=15:10&dep=18:00&type=ID&ticket=single&bags=checked&recheck=unknown&terminals=unknown&passport=other&own=20').input;
  assert.equal(P.validate(old, places), null); assert.equal(P.assessConnection(old, places, data, T).level, 'depends'); assert.ok(!('passport' in old));
  const bare = P.fromHash('#connection?via=ATL&date=2026-12-22&arr=12:00&dep=14:00&type=ID&ticket=single&bags=none&precleared=1').input;
  assert.equal(P.validate(bare, places), null); assert.ok(P.assessConnection(bare, places, data, T).cross.in);
  for (const type of ['DD', 'DI', 'ID', 'II']) for (const via of ['JFK', 'AMS', 'LHR', 'PTY']) P.assessConnection({ via, date: '2026-12-22', arr: '12:00', dep: '14:00', mode: 'time', type }, places, data, T);
  const leave = P.fromHash('#departure?at=GUA&date=2026-12-20&time=01:30&type=long&bags=checked&extra=30').input; assert.equal(P.clock(P.planDeparture(leave, places, data).arrive), '22:00');
});

/* Found in the launch review */
test('dates outside the season are refused in both planners', () => {
  for (const date of ['2026-11-30', '2028-01-01', '0026-12-22']) { assert.match(P.validate({ ...base, date }, places), /Choose a date/, date); assert.match(P.planDeparture({ at: 'LHR', to: 'JFK', date, time: '10:00' }, places, data).error, /Choose a date/); }
  for (const date of ['2026-12-01', '2027-01-01', '2027-12-31']) assert.equal(P.validate({ ...base, date }, places), null, date);
  assert.equal(P.validate({ ...base, date: '2026-12-32' }, places), 'Enter a valid travel date.');
});
test('where bags are tagged is never stated as a fact the traveller did not give', () => {
  const trip = { from: 'JFK', via: 'LHR', to: 'MAD', ticket: 'separate', bags: 'checked' };
  assert.match(go(trip).checks.bags.text, /normally tagged only to this airport/); assert.match(go({ ...trip, recheck: 'yes' }).checks.bags.text, /are not tagged/);
});
test('entering the Schengen area is not described as an airside transit', () => {
  assert.match(go({ from: 'GUA', via: 'MAD', to: 'CDG', ticket: 'single' }).documents.text, /You enter the Schengen area/);
  assert.match(go({ from: 'GUA', via: 'MAD', to: 'LHR', ticket: 'single', bags: 'none', inair: 'IB', outair: 'IB' }).documents.text, /airport transit visa/);
});
const C = await import(module(read('assets/count.js')));
test('the visit counter can only send a name, the linking site and the screen', () => {
  const url = new URL(C.counterAddress('demo', 'share', { event: true, referrer: 'https://example.org/page?user=1#x', screen: '390,844,3' }));
  assert.equal(url.host, 'demo.goatcounter.com'); assert.deepEqual(Object.fromEntries(url.searchParams), { p: 'share', e: 'true', r: 'https://example.org', s: '390,844,3' });
});
console.log(`${count} planner checks passed${bad ? `, ${bad} failed` : ''}`);
process.exit(bad ? 1 : 0);
