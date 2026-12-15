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
check('an airport on the map fills the connection planner', (await page.inputValue('#c-via')).endsWith('(MIA)'));

// Connection planner
const result = () => page.locator('#connection-result').innerText();
await page.click('#connection-form button[type=submit]');
check('missing times are explained', (await page.locator('#connection-error').innerText()).includes('first flight lands'));
await page.fill('#c-from', 'guatemala'); await page.locator('#c-from').blur();
await page.fill('#c-to', 'jfk'); await page.locator('#c-to').blur();
check('flight types follow the airports', await page.inputValue('#c-type') === 'ID' && (await page.inputValue('#c-from')).includes('GUA'));
await page.fill('#c-arr', '14:10'); await page.fill('#c-dep', '16:40');
await page.click('input[name=bags][value=checked]', { force: true });
await page.keyboard.press('Tab');
await page.click('#connection-form button[type=submit]');
let text = await result();
check('connection shows layover, gate and bags', ['2 h 30 min', '16:25', 'Collect and recheck bags', 'Measured last Christmas'].every((t) => text.includes(t)), text.slice(0, 200));
check('no leaked values in the result', !/undefined|null|NaN|\[object/.test(text));
await page.click('[data-own="30"]');
check('your own allowance gives a rating', !(await result()).includes('Not rated yet') && page.url().includes('own=30'));
const shared = page.url();
check('shared link holds only journey choices', [...new URLSearchParams(shared.split('?').pop()).keys()].every((k) => 'via from to date arr dep type ticket bags recheck terminals passport own'.split(' ').includes(k)), shared);
const other = await browser.newPage({ acceptDownloads: true });
watch(other);
await other.goto(shared);
await other.waitForSelector('#connection-verdict');
check('a shared link reopens the same result', await other.locator('#connection-verdict').innerText() === await page.locator('#connection-verdict').innerText());
const [file] = await Promise.all([other.waitForEvent('download'), other.click('[data-image=connection]')]);
const png = readFileSync(await file.path());
check('journey card saves as a 1080 px PNG', png.subarray(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 1080 && file.suggestedFilename() === 'connection-gua-mia-jfk.png');
await other.close();
await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
await page.click('[data-copy=connection]');
await page.waitForFunction(() => document.querySelector('#connection-said').textContent === 'Link copied');
check('copy link', await page.evaluate(() => navigator.clipboard.readText()) === shared);
await page.click('input[name=mode][value=duration]', { force: true });
await page.fill('#c-hours', '0'); await page.fill('#c-mins', '0');
await page.click('#connection-form button[type=submit]');
check('a zero layover is refused', await page.locator('#connection-error').isVisible());

// Departure planner
await page.click('[data-example=departure]');
text = await page.locator('#departure-result').innerText();
check('a 16:30 long-haul departure means 13:30', text.includes('13:30') && text.includes('Heathrow Airport'));
let failed = [];
for (const a of airports) {
  await page.fill('#d-at', a.iata); await page.locator('#d-at').blur();
  for (const type of await page.locator('#d-type option').evaluateAll((o) => o.map((x) => x.value))) {
    await page.selectOption('#d-type', type);
    await page.click('#departure-form button[type=submit]');
    const t = await page.locator('#departure-result').innerText();
    if (/undefined|null|NaN|\[object/.test(t) || !t.includes(a.iata)) failed.push(`${a.iata} ${type}`);
  }
}
check('departure plan for all 60 airports', !failed.length, failed.join());

// Accessibility
await page.addScriptTag({ path: axe });
const violations = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0].html.slice(0, 120)}`)));
check('axe WCAG 2.2 AA, planner', !violations.length, violations.join(' | '));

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
for (const [width, height] of [[320, 640], [375, 812], [768, 1024], [1024, 768]]) {
  for (const path of ['', '#airport=DXB', shared.slice(shared.indexOf('#')), '#departure?at=GUA&date=2026-12-20&time=01:30&type=long&bags=checked&extra=30', 'analytics.html']) {
    const small = await browser.newPage({ viewport: { width, height } });
    watch(small);
    await small.goto(new URL(path, url).href);
    await small.waitForTimeout(500);
    const overflow = await small.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`no sideways scroll at ${width}px: ${path.split('?')[0] || 'home'}`, overflow <= 0, `${overflow}px`);
    if (!path && width === 375) check('three options above the fold on a phone', await small.evaluate(() => [...document.querySelectorAll('.choice')].every((c) => c.getBoundingClientRect().bottom <= innerHeight)));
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
