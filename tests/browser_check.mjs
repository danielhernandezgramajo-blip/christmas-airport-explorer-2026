// End-to-end check against a running site.
// Usage: npm i --no-save playwright-core axe-core && node tests/browser_check.mjs http://localhost:8000/
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const url = process.argv[2] ?? 'http://localhost:8000/';
const axe = createRequire(import.meta.url).resolve('axe-core');
const browser = await chromium.launch({ channel: 'chrome' });
const results = [], errors = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`); };
const watch = (page) => {
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
};
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
watch(page);
await page.goto(url);
await page.waitForSelector('body[data-ready]');
const airports = await page.evaluate(() => fetch('data/airports.json').then((r) => r.json()));
const panel = () => page.locator('#panel').innerText();

// Search: name, city, accent-free text, code, no match, keyboard
for (const [text, code] of [['heathrow', 'LHR'], ['guatemala', 'GUA'], ['sao paulo', 'GRU'], ['hnd', 'HND'], ['barajas', 'MAD'], ['Tocumen', 'PTY'], ['zurich', 'ZRH']]) {
  await page.fill('#search', text);
  const first = await page.locator('#search-list li').first().getAttribute('data-code');
  check(`search "${text}"`, first === code, first);
}
await page.fill('#search', 'zzzz');
check('search with no match explains itself', (await page.locator('#search-list').innerText()).includes('No match'));
await page.fill('#search', 'london');
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
check('search works by keyboard', /London (Gatwick|Luton|Heathrow)/.test(await panel()));

// Every panel renders, with no leaked undefined, null or NaN
let bad = [];
for (const a of airports) {
  await page.evaluate((c) => { location.hash = `airport=${c}`; }, a.iata);
  await page.waitForFunction((c) => document.querySelector('#panel .code')?.textContent === c, a.iata);
  await page.evaluate(() => document.querySelectorAll('#panel details').forEach((d) => { d.open = true; }));
  if (/undefined|null|NaN|\[object/.test(await panel())) bad.push(a.iata);
}
check('all 60 airport panels render cleanly', !bad.length, bad.join());
await page.evaluate(() => { location.hash = 'airport=SAW'; });
await page.waitForFunction(() => document.querySelector('#panel .code')?.textContent === 'SAW');
await page.evaluate(() => document.querySelectorAll('#panel details').forEach((d) => { d.open = true; }));
check('missing data is labelled unavailable', (await panel()).includes('Unavailable'));
await page.click('#close-panel');
check('panel closes', (await panel()).includes('Choose an airport'));

// Filters against an independent count
const count = async () => parseInt(await page.locator('#count').innerText(), 10);
for (const region of [...new Set(airports.map((a) => a.region))]) {
  await page.selectOption('#f-region', region);
  check(`region filter: ${region}`, await count() === airports.filter((a) => a.region === region).length);
}
await page.click('#filters button[type=reset]');
await page.waitForTimeout(50);
check('reset restores all airports', await count() === 60);
const data = {
  peaks: (a) => a.forecast?.peak_dates.length, live: (a) => a.security_kind === 'live', immigration: (a) => a.country === 'United States',
  delay: (a) => a.on_time_departures_dec_2025 !== null || (a.eurocontrol && a.eurocontrol.dec_2025_delay_minutes !== null),
};
for (const [name, test] of Object.entries(data)) {
  await page.selectOption('#f-data', name);
  check(`data filter: ${name}`, await count() === airports.filter(test).length);
}
await page.selectOption('#f-region', 'Middle East');
await page.selectOption('#f-data', 'immigration');
check('empty filter result explains itself', (await page.locator('#count').innerText()).includes('No airports match'));
await page.click('#filters button[type=reset]');
await page.waitForTimeout(50);

// A reset during the zoom animation must still return to the world view
const inView = () => page.evaluate(() => {
  const m = document.querySelector('#map').getBoundingClientRect();
  return [...document.querySelectorAll('.group, .pin')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.left < m.right && r.right > m.left && r.top < m.bottom && r.bottom > m.top;
  }).length;
});
await page.waitForTimeout(900);
const worldView = await inView();
await page.selectOption('#f-region', 'Europe');
await page.click('#filters button[type=reset]');
await page.waitForTimeout(900);
check('reset during a zoom returns to the world view', worldView > 15 && await inView() === worldView, `${worldView} then ${await inView()}`);

// Map, rankings, comparison
await page.locator('#map').scrollIntoViewIfNeeded();
const groups = await page.locator('.group').count();
await page.locator('.group').first().click();
await page.waitForTimeout(600);
check('clusters expand', groups > 0 && await page.locator('.pin').count() > 0);
const pin = page.locator('.pin').first();
await pin.focus();
await page.keyboard.press('Enter');
check('markers work by keyboard', await page.locator('#panel .code').count() === 1);

// Map to planner
await page.evaluate(() => { location.hash = 'airport=MIA'; });
await page.waitForFunction(() => document.querySelector('#panel .code')?.textContent === 'MIA');
await page.click('[data-plan=connection]');
check('an airport on the map fills the connection form', await page.inputValue('#c-via') === 'Miami (MIA)');

// Connection: the short form, by keyboard, as a traveller would fill it in
const result = () => page.locator('#connection-result').innerText();
const verdict = (p = page) => p.locator('#connection-verdict').innerText();
await page.click('#connection-form button[type=submit]');
check('a missing origin is explained', (await page.locator('#connection-error').innerText()).includes('start from'));
check('the form asks for seven things at most', await page.locator('#connection-form input:visible:not([type=radio])').count() <= 7);
const type = async (id, text) => { await page.focus(id); await page.keyboard.type(text); await page.keyboard.press('Enter'); };
await page.fill('#c-via', '');
await type('#c-from', 'heathrow'); await type('#c-via', 'jfk'); await type('#c-to', 'miami');
check('autocomplete works by keyboard', await page.inputValue('#c-from') === 'London (LHR)' && await page.inputValue('#c-via') === 'New York (JFK)' && await page.inputValue('#c-to') === 'Miami (MIA)');
await page.fill('#c-date', '2026-12-22'); await page.fill('#c-arr', '15:10'); await page.fill('#c-dep', '18:00');
await page.click('#connection-form button[type=submit]');
check('seven inputs give a first result', (await verdict()).startsWith('Possible'));
check('focus moves to the result', await page.evaluate(() => document.activeElement.id === 'connection-verdict'));
await page.click('[data-set=ticket][data-value=single]'); await page.click('[data-set=bags][data-value=checked]'); await page.click('[data-set=passport][data-value=other]');
let text = await result();
check('LHR-JFK-MIA: facts, conditions and no reassurance', ['2 h 50 min', '17:45', '1 h 50 min', 'Possible, with steps to confirm', 'Hand your bags back', 'Time not published', 'It is not a forecast'].every((s) => text.includes(s)) && !/comfortable|reasonable|not rated/i.test(text), text.slice(0, 300));
check('LHR-JFK-MIA: last season in plain numbers', ['45 min', '11 min', '63,015 passengers', '69%', '17%', '14%', 'between 15:00 and 15:59', 'does not include security'].every((s) => text.includes(s)));
check('three recommendations', await page.locator('#connection-result .tips li').count() === 3);
check('answers keep keyboard focus', await page.evaluate(() => document.activeElement.dataset.set === 'passport'));
check('no leaked values in the result', !/undefined|null|NaN|\[object/.test(text));

// Delay slider
const left = () => page.locator('#parts .p-left dd').innerText();
await page.focus('#delay');
for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowRight');
check('slider works by keyboard', await page.locator('#delay-out').innerText() === '30 min late' && await left() === '1 h 20 min', await left());
await page.check('input[name=pace][value=slow]', { force: true });
check('the slower wait updates the time left', await left() === '35 min', await left());
await page.focus('#delay'); await page.keyboard.press('End');
check('negative time is shown', await left() === '−55 min' && (await page.locator('#sim-say').innerText()).includes('55 min short'), await left());
await page.waitForTimeout(700);
check('slider changes are announced', (await page.locator('#sim-live').innerText()).includes('Short by 55 min'));
await page.click('[data-set=terminals][data-value=different]');
check('answers keep the slider where it was', await page.inputValue('#delay') === '120' && await left() === '−55 min');
await page.locator('#connection-result > details > summary').click();
await page.fill('#c-gate', '45'); await page.press('#c-gate', 'Enter');
check('the gate buffer can be changed', (await page.locator('#parts .p-gate').innerText()).includes('45 min') && (await result()).includes('17:15'));

// Sharing
const shared = page.url();
check('a link holds no passport answer', !shared.includes('passport') && [...new URLSearchParams(shared.split('?').pop()).keys()].every((k) => 'via from to date arr dep ticket bags terminals gate'.split(' ').includes(k)), shared);
const other = await browser.newPage({ acceptDownloads: true });
watch(other);
await other.goto(shared);
await other.waitForSelector('#connection-verdict');
check('a shared link reopens the same result', await verdict(other) === await verdict());
const [file] = await Promise.all([other.waitForEvent('download'), other.click('[data-image=connection]')]);
const png = readFileSync(await file.path());
check('journey card saves as a 1080 by 1350 PNG', png.subarray(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 1080 && png.readUInt32BE(20) === 1350 && file.suggestedFilename() === 'holidayflight-lhr-jfk-mia.png');
await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
await page.click('[data-copy=connection]');
await page.waitForFunction(() => document.querySelector('#connection-said').textContent === 'Link copied');
check('copy link', await page.evaluate(() => navigator.clipboard.readText()) === shared);

// Airlines and terminals
const air = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
watch(air);
await air.goto(`${url}#connection?from=LHR&via=JFK&to=MIA&date=2026-12-22&arr=15:10&dep=18:00&ticket=single&bags=checked`);
await air.waitForSelector('#terms-title');
const terms = () => air.locator('.terms').innerText();
check('airlines stay optional', (await terms()).includes('Add your airlines') && !(await air.locator('#airlines').evaluate((d) => d.open)));
await air.click('[data-airlines]');
check('the prompt opens the airline fields', await air.evaluate(() => document.querySelector('#airlines').open && document.activeElement.id === 'c-inair'));
check('"I don\'t know" comes first, then airlines listed at the airport', (await air.locator('#c-inair-list li').first().innerText()).includes("I don't know") && (await air.locator('#c-inair-list li').nth(1).innerText()).includes('Listed at JFK'));
await air.keyboard.press('ArrowDown'); await air.keyboard.press('Enter');
check('"I don\'t know" leaves the field empty', await air.inputValue('#c-inair') === '');
await air.fill('#c-inair', ''); await air.focus('#c-inair'); await air.keyboard.type('british'); await air.keyboard.press('Enter');
await air.focus('#c-outair'); await air.keyboard.type('DL'); await air.keyboard.press('Enter');
check('airlines are found by name and by code', await air.inputValue('#c-inair') === 'British Airways (BA)' && await air.inputValue('#c-outair') === 'Delta Air Lines (DL)');
await air.click('#connection-form button[type=submit]');
let shown = await terms();
check('JFK: Terminal 8 to Terminal 4 by AirTrain, with no invented ride time', ['Terminal 8', 'Terminal 4', 'Expected, not confirmed', 'AirTrain', 'You leave it', 'Not published'].every((s) => shown.includes(s)), shown);
check('waits come from the arrival terminal', (await air.locator('#connection-result').innerText()).includes('Immigration at JFK Terminal 8'));
check('the walkthrough lists only the stages that apply, in order', (await air.locator('.steps > li b').allInnerTexts()).join('|') === 'Land at Terminal 8|Leave the plane|US immigration|Collect your bags|Clear customs|Hand your bags back|Change terminal|Security|Get to your next gate|Be at the gate|Next flight leaves from Terminal 4', (await air.locator('.steps > li b').allInnerTexts()).join('|'));
check('the simulator names the terminal change', (await air.locator('#parts').innerText()).includes('changing terminal'));
check('entry permission alert with official links', (await air.locator('.alert').innerText()).includes('Your connection may require permission to enter this country.') && await air.locator('.alert a').count() >= 1);
await air.locator('.checks summary').click();
check('eight separate checks', await air.locator('.checks li').count() === 8);
await air.selectOption('#t-outterm', '8');
shown = await terms();
check('a terminal can be corrected', shown.includes('Same terminal') && shown.includes('You entered this') && await air.evaluate(() => document.activeElement.id === 't-outterm'));
const moved = new URL(air.url()).hash;
check('links carry airlines and terminals only', /inair=BA&outair=DL&outterm=8/.test(moved), moved);
await air.locator('.checks summary').click();
await air.addScriptTag({ path: axe });
const onTerms = await air.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0].html.slice(0, 120)}`)));
check('axe WCAG 2.2 AA, terminals', !onTerms.length, onTerms.join(' | '));
await air.fill('#c-inair', 'qqqq'); await air.click('#connection-form button[type=submit]');
check('an unknown airline is explained', (await air.locator('#connection-error').innerText()).includes('arriving airline'));
await air.close();

// The other journeys in the brief, and links shared before the redesign
const journeys = [
  ['90 minutes in Atlanta', 'from=GUA&via=ATL&to=ORD&date=2026-12-22&arr=14:00&dep=15:30&ticket=single&bags=none', ['Little room for delays', 'Know your plan B']],
  ['domestic', 'from=SEA&via=DEN&to=ORD&date=2026-12-20&arr=10:00&dep=11:40&ticket=single&bags=checked', ['Possible', '1 h 40 min', 'getting to your gate']],
  ['Heathrow international', 'from=JFK&via=LHR&to=NRT&date=2026-12-23&arr=10:00&dep=12:15&ticket=single&bags=none', ['Every connecting passenger at Heathrow', 'What we could not find']],
  ['self-transfer with a bag', 'from=JFK&via=LHR&to=MAD&date=2026-12-23&arr=10:00&dep=11:40&ticket=separate&bags=checked', ['Risky on separate tickets', 'Check in and drop your bags', 'Protect the second flight']],
  ['no waiting data', 'from=GUA&via=MAD&to=BCN&date=2026-12-23&arr=13:00&dep=16:00&ticket=single', ['No passport control waits are published', 'MAD official website']],
  ['overnight', 'from=LIM&via=MIA&to=ORD&date=2026-12-23&arr=23:10&dep=06:40&ticket=single&bags=none', ['next day', 'Plan the night']],
  ["New Year's Day", 'from=LHR&via=JFK&to=MIA&date=2027-01-01&arr=15:10&dep=18:00', ['Fri 1 Jan 2027', 'not a forecast']],
  ['old link with passport and allowance', 'via=JFK&from=LHR&to=MIA&date=2026-12-22&arr=15:10&dep=18:00&type=ID&ticket=single&bags=checked&passport=other&own=20', ['Possible, with steps to confirm']],
  ['old link without origin', 'via=ATL&date=2026-12-22&arr=12:00&dep=14:00&type=ID&ticket=single&bags=none', ['2 h']],
  ['Virgin Atlantic to Delta', 'from=LHR&via=JFK&to=MIA&date=2026-12-22&arr=15:10&dep=18:00&ticket=single&bags=checked&inair=VS&outair=DL', ['Same terminal', 'Immigration at JFK Terminal 4']],
  ['JetBlue late at night', 'from=LHR&via=JFK&to=MIA&date=2026-12-22&arr=23:10&dep=08:00&ticket=single&bags=checked&inair=B6&outair=B6', ['Terminal 4', 'Terminal 5', '22:30 to 05:00']],
  ['GUA-MAD-CDG', 'from=GUA&via=MAD&to=CDG&date=2026-12-22&arr=12:10&dep=15:00&ticket=single&bags=checked&recheck=no&inair=IB&outair=IB', ['Terminal 4S', 'Terminal 4', 'Passport control', 'automatic train', 'may require permission to enter']],
  ['GUA-MAD-LHR', 'from=GUA&via=MAD&to=LHR&date=2026-12-22&arr=12:10&dep=15:00&ticket=single&bags=none&inair=IB&outair=BA', ['Same terminal', 'airport transit visa']],
  ['MAD-LHR-JFK', 'from=MAD&via=LHR&to=JFK&date=2026-12-22&arr=12:10&dep=15:00&ticket=single&bags=none&inair=IB&outair=BA', ['Same terminal', 'Every connecting passenger at Heathrow']],
  ['MAD-LHR-EDI', 'from=MAD&via=LHR&to=EDI&date=2026-12-22&arr=12:10&dep=15:00&ticket=single&bags=none&inair=BA&outair=BA', ['Passport control', 'may require permission to enter']],
  ['DUB-JFK-MIA precleared', 'from=DUB&via=JFK&to=MIA&date=2026-12-22&arr=12:10&dep=15:00&ticket=single&bags=checked&precleared=1&inair=EI&outair=AA', ['Already done at DUB', 'Terminal 6', 'Terminal 8']],
  ['no terminal data', 'from=MIA&via=GUA&to=LIM&date=2026-12-22&arr=12:10&dep=15:00&ticket=single&bags=none&inair=AA&outair=AV', ['no official list of airlines by terminal', 'Not verified']],
  ['Test A: LHR-JFK-MIA in full', 'from=LHR&via=JFK&to=MIA&date=2026-12-22&arr=15:10&dep=18:00&ticket=single&bags=checked&inair=BA&outair=AA', ['Terminal 8', 'Same terminal', 'Expected, not confirmed', 'Immigration at JFK Terminal 8', 'They cover Terminal 8 only', '17:45', 'American Airlines closes boarding 15 min before departure', 'The same terminal does not mean a short walk', 'Possible, with steps to confirm']],
  ['Dubai', 'from=LHR&via=DXB&to=SYD&date=2026-12-23&arr=00:20&dep=02:15&ticket=single&bags=checked&inair=EK&outair=EK', ['Terminal 3', 'Same terminal', 'We found no published rule for connecting passengers in Dubai', 'Possible, with steps to confirm']],
  ['separate tickets, bag tags not confirmed', 'from=JFK&via=LHR&to=MAD&date=2026-12-23&arr=10:00&dep=14:40&ticket=separate&bags=checked&inair=BA&outair=IB', ['Self-transfer: confirm each step', 'Plan to collect them unless your airline confirms otherwise']],
  ['airport without detailed data', 'from=LHR&via=ADD&to=NBO&date=2026-12-22&arr=06:10&dep=09:00&ticket=single&bags=checked', ['no official list of airlines by terminal', 'Not verified', 'We found no official waiting times for Addis Ababa']],
  ['five minutes', 'from=LHR&via=JFK&to=MIA&date=2026-12-22&arr=15:10&dep=15:15&ticket=single', ['Not enough time', 'The gate could close before you leave the first plane']],
  ['times the wrong way round', 'from=LHR&via=JFK&to=MIA&date=2026-12-22&arr=15:10&dep=15:05&ticket=single', ['23 h 55 min', 'so we count it as the next day. Check both times.']],
  ['layover length only', 'from=LHR&via=BOS&to=DEN&date=2026-12-22&layover=120', ['2 h', '15 min before']],
];
for (const [name, hash, expected] of journeys) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  watch(p);
  await p.goto(`${url}#connection?${hash}`);
  await p.waitForSelector('#connection-verdict');
  const t = await p.locator('#connection-result').innerText();
  check(`journey: ${name}`, expected.every((s) => t.includes(s)) && !/undefined|null|NaN|\[object/.test(t) && !/passport=|own=/.test(p.url()), expected.filter((s) => !t.includes(s)).join(' / ') || p.url());
  await p.close();
}
await page.check('input[name=mode][value=duration]', { force: true });
await page.fill('#c-hours', '0'); await page.fill('#c-mins', '0');
await page.click('#connection-form button[type=submit]');
check('a zero layover is refused', await page.locator('#connection-error').isVisible());

// Departure planner
await page.focus('#tab-connection'); await page.keyboard.press('ArrowRight');
check('tabs work by keyboard', await page.locator('#departure').isVisible() && !(await page.locator('#connection').isVisible()) && await page.evaluate(() => document.activeElement.id === 'tab-departure'));
await page.click('[data-example=departure]');
text = await page.locator('#departure-result').innerText();
check('a 16:30 flight from Heathrow means 13:30', text.includes('13:30') && text.includes('Heathrow Airport'));
await page.click('[data-set=x-extra][data-value="60"]');
check('extra time moves the arrival', (await page.locator('#departure-verdict').innerText()).includes('12:30'));
let failed = [];
for (const a of airports) for (const to of ['JFK', 'CDG', 'YYZ']) {
  if (a.iata === to) continue;
  await page.fill('#d-at', a.iata); await page.fill('#d-to', to);
  await page.click('#departure-form button[type=submit]');
  const t = await page.locator('#departure-result').innerText();
  if (/undefined|null|NaN|\[object/.test(t) || !t.includes(a.iata)) failed.push(`${a.iata} ${to}`);
}
check('departure plan for all 60 airports', !failed.length, failed.join());

// Accessibility
await page.addScriptTag({ path: axe });
const violations = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0].html.slice(0, 120)}`)));
check('axe WCAG 2.2 AA, departure', !violations.length, violations.join(' | '));
await other.addScriptTag({ path: axe });
const onResult = await other.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0].html.slice(0, 120)}`)));
check('axe WCAG 2.2 AA, connection result', !onResult.length, onResult.join(' | '));
await other.close();

// Bogotá, shared link, English and Spanish
const bogota = '#connection?from=BCN&via=BOG&to=GUA&date=2026-12-18&arr=20:25&dep=22:40&inair=AV&outair=AV';
const bog = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
watch(bog);
await bog.goto(new URL(bogota, url).href); await bog.waitForSelector('#connection-result .verdict');
const bogText = () => bog.locator('#connection-result').innerText();
const english = await bogText();
check('BCN-BOG-GUA in English', ['2 h 15 min', '22:20', 'Terminal 1', 'Same terminal', 'Expected, not confirmed', 'Bogotá screens every passenger', 'does not always mean one booking', 'Immigration checks your passport'].every((s) => english.includes(s)), english);
check('English is the default language', await bog.evaluate(() => document.documentElement.lang === 'en-GB' || document.documentElement.lang === 'en'));
await bog.click('#language'); await bog.waitForSelector('html[lang=es] #connection-result .verdict');
check('switching to Spanish keeps the journey', bog.url().includes('?lang=es') && bog.url().endsWith(bogota), bog.url());
const spanish = await bogText();
check('BCN-BOG-GUA in Spanish', ['Misma terminal', 'Prevista, sin confirmar', '22:20', 'de escala en Bogotá', 'Ciudad de Guatemala', 'Bogotá inspecciona a todo pasajero'].every((s) => spanish.includes(s)), spanish);
check('nothing on the Spanish page is left in English', !(await bog.evaluate(async () => [...(await import('./assets/es.js')).missing].filter((s) => /\b(the|your|you|flight|with|from)\b/.test(s)))).length);
await bog.fill('#c-from', 'londres');
check('Spanish city names can be searched', (await bog.locator('#c-from-list li').first().innerText()).includes('Londres'));
await bog.addScriptTag({ path: axe });
const spanishAxe = await bog.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 120)}`)));
check('axe WCAG 2.2 AA, Spanish result', !spanishAxe.length, spanishAxe.join(' | '));
await bog.evaluate(() => { location.hash = 'connection?from=BOG&via=MAD&to=BCN&date=2026-12-23&arr=22:30&dep=07:10&ticket=separate&bags=checked'; });
await bog.waitForFunction(() => document.querySelector('#connection-result').innerText.includes('Madrid'));
check('an overnight journey is fully in Spanish', /07:10 del día siguiente/.test(await bogText()) && !/next day|The |Your /.test(await bogText()));
await bog.click('#language'); await bog.waitForSelector('html:not([lang=es]) #connection-result .verdict');
check('switching back restores the plain address', !bog.url().includes('lang='), bog.url());
await bog.close();

// Analytics page
const stats = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
watch(stats);
await stats.goto(new URL('analytics.html', url).href);
await stats.waitForFunction(() => document.querySelector('#cmp tbody'));
await stats.selectOption('#rank-region', 'Europe');
check('regional ranking', (await stats.locator('#rank-bars b').first().innerText()) === 'LHR');
const picks = stats.locator('[data-pick]');
await picks.nth(0).selectOption('ATL');
await picks.nth(1).selectOption('DXB');
await picks.nth(2).selectOption('');
check('comparison without shared data explains itself', (await stats.locator('#cmp-note').innerText()).includes('Atlanta and Dubai'));

await stats.addScriptTag({ path: axe });
const more = await stats.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0].html.slice(0, 120)}`)));
check('axe WCAG 2.2 AA, analytics', !more.length, more.join(' | '));
await stats.locator('#rank-bars button').first().click();
await stats.waitForSelector('#panel .code');
check('rankings open the airport on the map', (await stats.locator('#panel .code').innerText()) === 'LHR');
await stats.close();

// Responsive
for (const [width, height] of [[320, 640], [375, 812], [390, 844], [768, 1024], [1024, 768]]) {
  for (const path of ['', '#airport=DXB', shared.slice(shared.indexOf('#')), '#connection?from=GUA&via=CDG&to=MAD&date=2026-12-22&arr=12:10&dep=15:00&ticket=single&bags=checked&inair=AF&outair=AF&outterm=2G', '#connection?from=BCN&via=BOG&to=GUA&date=2026-12-18&arr=20:25&dep=22:40&inair=AV&outair=AV', '?lang=es#connection?from=BCN&via=BOG&to=GUA&date=2026-12-18&arr=20:25&dep=22:40&inair=AV&outair=AV', '#departure?at=GUA&date=2026-12-20&time=01:30&type=long&bags=checked&extra=30', 'analytics.html']) {
    const small = await browser.newPage({ viewport: { width, height } });
    watch(small);
    await small.goto(new URL(path, url).href);
    await small.waitForTimeout(500);
    const overflow = await small.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`no sideways scroll at ${width}px: ${path.split('?')[0] || 'home'}`, overflow <= 0, `${overflow}px`);
    if (!path && [375, 390].includes(width)) check(`headline and route fields above the fold at ${width}px`, await small.evaluate(() => document.querySelector('h1').getBoundingClientRect().top >= 0 && document.querySelector('#c-to').getBoundingClientRect().bottom <= innerHeight));
    await small.close();
  }
}
// Data failure
const broken = await browser.newPage();
await broken.route('**/airports.json', (r) => r.abort());
await broken.goto(url);
await broken.waitForTimeout(400);
check('data failure shows a message', (await broken.locator('#panel').innerText()).includes('could not be loaded'));

check('no console or network errors', !errors.length, errors.join(' | '));
await browser.close();
console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
