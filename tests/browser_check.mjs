// End-to-end check against a running site.
// Usage: npm i --no-save playwright-core axe-core && node tests/browser_check.mjs http://localhost:8000/
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';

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
await page.waitForFunction(() => document.querySelector('#src tbody'));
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
  if (/undefined|null|NaN|\[object/.test(await panel())) bad.push(a.iata);
}
check('all 60 airport panels render cleanly', !bad.length, bad.join());
await page.evaluate(() => { location.hash = 'airport=SAW'; });
await page.waitForFunction(() => document.querySelector('#panel .code')?.textContent === 'SAW');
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
let countryFail = [];
for (const country of [...new Set(airports.map((a) => a.country))]) {
  await page.selectOption('#f-country', country);
  if (await count() !== airports.filter((a) => a.country === country).length) countryFail.push(country);
}
check('every country filter', !countryFail.length, countryFail.join());
await page.selectOption('#f-country', '');
for (const size of [30e6, 50e6, 70e6]) {
  await page.selectOption('#f-size', String(size));
  check(`volume filter: ${size / 1e6}m`, await count() === airports.filter((a) => a.passengers_2025 >= size).length);
}
await page.selectOption('#f-size', '0');
const data = {
  forecast: (a) => a.forecast, live: (a) => a.security_kind === 'live', seats: (a) => a.bts,
  delay: (a) => a.on_time_departures_dec_2025 !== null || (a.eurocontrol && a.eurocontrol.dec_2025_delay_minutes !== null),
};
for (const [name, test] of Object.entries(data)) {
  await page.selectOption('#f-data', name);
  check(`data filter: ${name}`, await count() === airports.filter(test).length);
}
await page.selectOption('#f-region', 'Middle East');
await page.selectOption('#f-data', 'delay');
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
await page.evaluate(() => scrollTo(0, 0));
const groups = await page.locator('.group').count();
await page.locator('.group').first().click();
await page.waitForTimeout(600);
check('clusters expand', groups > 0 && await page.locator('.pin').count() > 0);
const pin = page.locator('.pin').first();
await pin.focus();
await page.keyboard.press('Enter');
check('markers work by keyboard', await page.locator('#panel .code').count() === 1);
await page.selectOption('#rank-region', 'Europe');
check('regional ranking', (await page.locator('#rank-bars b').first().innerText()) === 'LHR');
const picks = page.locator('[data-pick]');
await picks.nth(0).selectOption('ATL');
await picks.nth(1).selectOption('DXB');
await picks.nth(2).selectOption('');
check('comparison without shared data explains itself', (await page.locator('#cmp-note').innerText()).includes('Atlanta and Dubai'));

// Accessibility
await page.addScriptTag({ path: axe });
const violations = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0].html.slice(0, 120)}`)));
check('axe WCAG 2.2 AA', !violations.length, violations.join(' | '));

// Responsive
for (const [width, height] of [[320, 640], [375, 812], [768, 1024], [1024, 768]]) {
  const small = await browser.newPage({ viewport: { width, height } });
  watch(small);
  await small.goto(`${url}#airport=DXB`);
  await small.waitForSelector('#panel .code');
  await small.waitForTimeout(300);
  const overflow = await small.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(`no sideways scroll at ${width}px`, overflow <= 0, `${overflow}px`);
  await small.close();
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
