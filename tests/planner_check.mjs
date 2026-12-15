// Unit checks for the planner logic. Usage: node tests/planner_check.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8');
const P = await import(`data:text/javascript,${encodeURIComponent(read('assets/planner.js'))}`);
const data = JSON.parse(read('data/planner.json')), byCode = Object.fromEntries(JSON.parse(read('data/airports.json')).map((a) => [a.iata, a]));
const base = { via: 'ATL', date: '2026-12-22', arr: '12:00', dep: '14:00', mode: 'time', type: 'DD', ticket: 'single', bags: 'none', passport: 'other' };
const go = (change) => { const input = { ...base, ...change }; assert.equal(P.validate(input, byCode), null); return P.assessConnection(input, byCode[input.via], data); };
const stage = (r, id) => r.stages.find((s) => s.id === id);
let count = 0;
const test = (name, run) => { run(); count += 1; console.log(`PASS  ${name}`); };

test('layover from two local times', () => assert.equal(P.layover(base).minutes, 120));
test('overnight connection rolls to the next day', () => {
  const r = go({ arr: '23:10', dep: '06:40' });
  assert.equal(r.minutes, 450); assert.ok(r.overnight); assert.equal(P.clock(r.gateTime), '06:25');
  assert.ok(r.tips.some((t) => t.includes('overnight')));
});
test('layover entered as a duration', () => assert.equal(P.layover({ arr: '10:00', mode: 'duration', layover: 95 }).depart, 695));
test('invalid layovers are refused', () => {
  for (const layover of [0, -30, null, 2881, 1.5]) assert.ok(P.layover({ arr: '10:00', mode: 'duration', layover }).error, String(layover));
  assert.ok(P.layover({ arr: '10:00', dep: '10:00', mode: 'time' }).error);
  assert.ok(P.layover({ arr: '', dep: '10:00', mode: 'time' }).error);
  assert.ok(P.layover({ arr: '25:00', dep: '10:00', mode: 'time' }).error);
});
test('invalid airports and dates are refused', () => {
  assert.ok(P.validate({ ...base, via: 'XXX' }, byCode)); assert.ok(P.validate({ ...base, from: 'ATL' }, byCode)); assert.ok(P.validate({ ...base, to: 'ATL' }, byCode));
  assert.ok(P.validate({ ...base, date: '2026-02-30' }, byCode)); assert.ok(P.validate({ ...base, type: 'XX' }, byCode));
});
test('remaining time = layover - delay - immigration - gate', () => {
  const r = go({ via: 'JFK', type: 'ID', arr: '15:10', dep: '18:00' });
  for (const s of r.scenarios) assert.equal(s.left, r.minutes - s.delay - s.immigration - r.gate);
  assert.deepEqual(r.scenarios.map((s) => s.immigration), [45, 45, 90]);
});
test('immigration applies to US international arrivals only', () => {
  assert.ok(!go({ via: 'JFK', type: 'DD' }).controlled); assert.ok(!go({ via: 'JFK', type: 'DI' }).controlled);
  assert.ok(go({ via: 'JFK', type: 'ID' }).queue); assert.ok(go({ via: 'JFK', type: 'II' }).queue);
  assert.ok(!go({ via: 'JFK', type: 'ID', precleared: true }).controlled);
});
test('US citizens use the published bands, visitors at least their own average', () => {
  const q = data.immigration.JFK['15'];
  assert.equal(go({ via: 'JFK', type: 'ID', arr: '15:10', dep: '18:00', passport: 'us' }).scenarios[0].immigration, q.p50[1]);
  assert.ok(go({ via: 'JFK', type: 'ID', arr: '15:10', dep: '18:00' }).scenarios[0].immigration >= q.avg_non);
});
test('gate closes 15 min before domestic and 30 before international, unless entered', () => {
  assert.equal(go({}).gate, 15); assert.equal(go({ type: 'DI' }).gate, 30); assert.equal(go({ gate: 45 }).gate, 45); assert.equal(go({ gate: 0 }).gate, 0);
});
test('US international arrivals collect checked bags, with or without one ticket', () => {
  assert.ok(stage(go({ via: 'MIA', type: 'ID', bags: 'checked' }), 'bags').time === 'Required');
  assert.ok(!go({ via: 'MIA', type: 'ID', bags: 'none' }).collect); assert.ok(!go({ via: 'MIA', type: 'DD', bags: 'checked' }).collect);
  assert.ok(!go({ via: 'MIA', type: 'ID', bags: 'checked', recheck: 'no' }).collect);
  assert.ok(go({ via: 'LHR', type: 'II', bags: 'checked', recheck: 'yes' }).collect);
});
test('stages without published times never carry a number', () => {
  for (const via of Object.keys(byCode)) for (const type of ['DD', 'DI', 'ID', 'II']) for (const ticket of ['single', 'separate']) for (const bags of ['none', 'checked']) {
    const r = go({ via, type, ticket, bags });
    for (const s of r.stages) if (s.evidence === 'none') assert.ok(!/\d/.test(s.time ?? ''), `${via} ${s.id}`);
    assert.ok(P.LEVELS[r.level] && r.reason && !/undefined|null|NaN/.test(JSON.stringify(r.stages) .replace(/:null/g, '') + r.reason + r.tips.join()), via);
  }
});
test('separate tickets are measured against arrival advice', () => {
  assert.equal(go({ ticket: 'separate', dep: '13:50' }).level, 'high');   // 1 h 50 against 2 h
  assert.equal(go({ ticket: 'separate', dep: '14:10' }).level, 'tight');
  assert.equal(go({ ticket: 'separate', dep: '14:35' }).level, 'reasonable');
  assert.equal(go({ ticket: 'separate', dep: '15:00' }).level, 'comfortable');
  assert.equal(go({ ticket: 'separate', dep: '15:00', own: 10 }).own, null);
});
test('published connection guidance sets the rating at Gatwick', () => {
  const lgw = (dep, terminals = 'same', more = {}) => go({ via: 'LGW', type: 'II', dep, terminals, ...more }).level;
  assert.equal(lgw('12:55'), 'high'); assert.equal(lgw('13:10'), 'tight'); assert.equal(lgw('13:30'), 'tight'); assert.equal(lgw('13:40'), 'reasonable'); assert.equal(lgw('14:00'), 'comfortable');
  assert.equal(lgw('13:15', 'different'), 'high'); assert.equal(go({ via: 'LGW', type: 'II', ticket: 'separate' }).minimum, null);
});
test('short layovers cannot look safe', () => {
  assert.equal(go({ dep: '12:15' }).level, 'impossible'); assert.equal(go({ dep: '12:40' }).level, 'high'); assert.equal(go({ dep: '13:10' }).level, 'tight');
});
test('an unrated connection becomes rated with your own allowance', () => {
  assert.equal(go({ dep: '13:45' }).level, 'open'); assert.equal(go({ dep: '13:45', own: 30 }).level, 'comfortable');
  assert.equal(go({ dep: '13:45', own: 45 }).level, 'reasonable'); assert.equal(go({ dep: '13:45', own: 80 }).level, 'tight'); assert.equal(go({ dep: '13:45', own: 120 }).level, 'high');
});
test('rating never improves as the layover shortens', () => {
  const order = ['impossible', 'high', 'tight', 'open', 'reasonable', 'comfortable'];
  for (const via of ['ATL', 'JFK', 'LHR', 'LGW', 'AMS', 'MAD', 'PTY', 'GUA']) for (const type of ['DD', 'DI', 'ID', 'II']) for (const ticket of ['single', 'separate']) {
    let last = 0;
    for (let layover = 5; layover < 900; layover += 5) { const at = order.indexOf(go({ via, type, ticket, mode: 'duration', layover }).level); assert.ok(at >= last, `${via} ${type} ${ticket} ${layover}`); last = at; }
  }
});
test('missing passport data blocks the best rating', () => {
  const r = go({ via: 'MAD', type: 'ID', dep: '21:00' });
  assert.ok(r.unknownQueue); assert.equal(r.level, 'reasonable'); assert.equal(r.arrivals, null);
});
test('arrival records separate domestic and international', () => {
  assert.notEqual(P.arrivalRecord(byCode.LHR, true, data).n, P.arrivalRecord(byCode.LHR, false, data).n);
  assert.equal(P.arrivalRecord(byCode.JFK, true, data), null); assert.equal(P.arrivalRecord(byCode.JFK, false, data).kind, 'share');
});
const plan = (at, change) => P.planDeparture({ date: '2026-12-20', time: '16:30', type: 'long', bags: 'checked', extra: 0, ...change }, byCode[at], data);
test('departure: 3 h before an international 16:30 is 13:30', () => assert.equal(P.clock(plan('LHR').arrive), '13:30'));
test('departure: domestic and short-haul use their own advice', () => { assert.equal(P.clock(plan('ATL', { type: 'domestic' }).arrive), '14:30'); assert.equal(P.clock(plan('AMS', { type: 'short' }).arrive), '14:30'); });
test('departure: early flights roll back to the day before', () => { const r = plan('GUA', { time: '01:30', extra: 30 }); assert.equal(P.clock(r.arrive), '22:00'); assert.ok(r.dayBefore); });
test('departure: bag deadlines only where verified', () => { assert.equal(P.clock(plan('JFK', { type: 'domestic' }).bagBy), '15:30'); assert.equal(plan('LHR').bagBy, null); assert.equal(plan('JFK', { type: 'domestic', bags: 'none' }).bagBy, null); });
test('departure: general advice is marked as general', () => { assert.ok(plan('LHR').advice.specific); assert.ok(!plan('PTY').advice.specific); assert.equal(plan('PTY', { type: 'domestic' }).advice, null); });
test('departure: invalid input is refused', () => { assert.ok(plan('XXX').error); assert.ok(plan('LHR', { time: '' }).error); assert.ok(plan('LHR', { date: 'x' }).error); });
test('links survive a round trip', () => {
  const input = { ...base, from: 'GUA', to: 'LHR', recheck: 'unknown', terminals: 'same', precleared: false, gate: 20, own: 45 }, back = P.fromHash(P.toHash('connection', input)).input;
  for (const [k, v] of Object.entries(input)) assert.equal(back[k], v, k);
  assert.equal(P.fromHash(P.toHash('connection', { ...base, mode: 'duration', layover: 95 })).input.layover, 95);
});
test('links carry no free text and ignore tampering', () => {
  assert.ok(!P.toHash('connection', { ...base, from: 'Ana <x>', note: 'ABC123' }).match(/Ana|ABC123/));
  assert.deepEqual(P.fromHash('#connection?via=<script>&arr=99').input, { mode: 'time', precleared: false }); assert.equal(P.fromHash('#airport=LHR'), null);
});
console.log(`${count} planner checks passed`);
