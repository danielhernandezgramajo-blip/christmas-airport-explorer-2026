// Unit checks for the planner logic. Usage: node tests/planner_check.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8');
const P = await import(`data:text/javascript,${encodeURIComponent(read('assets/planner.js'))}`);
const data = JSON.parse(read('data/planner.json')), places = P.buildPlaces(JSON.parse(read('data/places.json')), JSON.parse(read('data/airports.json')));
const base = { from: 'SEA', via: 'ATL', to: 'ORD', date: '2026-12-22', arr: '12:00', dep: '14:00', mode: 'time' };
const go = (change) => { const input = { ...base, ...change }; assert.equal(P.validate(input, places), null); return P.assessConnection(input, places, data); };
const step = (r, id) => r.steps.find((s) => s.id === id);
let count = 0;
const test = (name, run) => { run(); count += 1; console.log(`PASS  ${name}`); };
const JFK = { from: 'LHR', via: 'JFK', to: 'MIA', arr: '15:10', dep: '18:00', ticket: 'single', bags: 'checked', passport: 'other' };

/* The journeys named in the product brief */
test('LHR-JFK-MIA is conditional, never reassuring', () => {
  const r = go(JFK);
  assert.equal(r.minutes, 170); assert.equal(r.gate, 15); assert.equal(r.wait.typical, 45); assert.equal(r.level, 'depends');
  assert.equal(P.simulate(r).left, 110); assert.equal(P.simulate(r, 0, 'slow').left, 65);
  assert.deepEqual(r.unknown, ['bags', 'security', 'getting to your gate']);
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

/* Links */
test('links survive a round trip', () => {
  const input = { ...JFK, date: '2026-12-22', mode: 'time', terminals: 'same', precleared: 'no', gate: 20 }, back = P.fromHash(P.toHash('connection', input)).input;
  for (const [k, v] of Object.entries(input)) if (k !== 'passport') assert.equal(back[k], v, k);
  assert.equal(P.fromHash(P.toHash('connection', { ...base, mode: 'duration', layover: 95 })).input.layover, 95);
});
test('links never carry passport answers or free text', () => {
  assert.doesNotMatch(P.toHash('connection', JFK), /passport|own/); assert.doesNotMatch(P.toHash('connection', { ...base, from: 'Ana <x>', note: 'ABC123' }), /Ana|ABC123/);
  assert.deepEqual(P.fromHash('#connection?via=<script>&arr=99').input, { mode: 'time' }); assert.equal(P.fromHash('#airport=LHR'), null);
});
test('links shared before HolidayFlight still open', () => {
  const old = P.fromHash('#connection?via=JFK&from=LHR&to=MIA&date=2026-12-22&arr=15:10&dep=18:00&type=ID&ticket=single&bags=checked&recheck=unknown&terminals=unknown&passport=other&own=20').input;
  assert.equal(P.validate(old, places), null); assert.equal(P.assessConnection(old, places, data).level, 'depends'); assert.ok(!('passport' in old));
  const bare = P.fromHash('#connection?via=ATL&date=2026-12-22&arr=12:00&dep=14:00&type=ID&ticket=single&bags=none&precleared=1').input;
  assert.equal(P.validate(bare, places), null); assert.ok(P.assessConnection(bare, places, data).cross.in);
  for (const type of ['DD', 'DI', 'ID', 'II']) for (const via of ['JFK', 'AMS', 'LHR', 'PTY']) P.assessConnection({ via, date: '2026-12-22', arr: '12:00', dep: '14:00', mode: 'time', type }, places, data);
  const leave = P.fromHash('#departure?at=GUA&date=2026-12-20&time=01:30&type=long&bags=checked&extra=30').input; assert.equal(P.clock(P.planDeparture(leave, places, data).arrive), '22:00');
});
console.log(`${count} planner checks passed`);
