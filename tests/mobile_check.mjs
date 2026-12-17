// Phone checks at 375, 390 and 430 px, with touch. Runs in Chrome, or in WebKit, the engine behind Safari.
// Usage: node tests/mobile_check.mjs http://localhost:8000/ [chrome|webkit] [folder for screenshots]
import { chromium, webkit } from 'playwright-core';

const [url = 'http://localhost:8000/', engine = 'chrome', shots] = process.argv.slice(2);
const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const results = [], errors = [], outside = new Set();
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${engine}: ${name}${ok ? '' : `  ${detail}`}`); };
async function phone(width = 390, init) {
  const context = await browser.newContext({ viewport: { width, height: width > 400 ? 932 : 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, reducedMotion: 'reduce', ...(engine === 'webkit' && { userAgent: IPHONE }) });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { if (/^http/.test(r.url()) && new URL(r.url()).host !== new URL(url).host) outside.add(r.url()); });
  if (init) await page.addInitScript(init);
  return page;
}
const open = async (page, path) => { await page.goto(new URL(path, url).href); await page.waitForSelector('body[data-ready]'); };
const A = '#connection?from=LHR&via=JFK&to=MIA&date=2026-12-22&arr=15:10&dep=18:00&ticket=single&bags=checked&inair=BA&outair=AA';
const B = '#connection?from=BCN&via=BOG&to=GUA&date=2026-12-18&arr=20:25&dep=22:40&inair=AV&outair=AV';

// Layout: nothing wider than the screen, nothing that moves, fields that do not make an iPhone zoom, targets a thumb can hit
for (const width of [375, 390, 430]) {
  for (const [name, path] of [['home', ''], ['LHR-JFK-MIA', A], ['BCN-BOG-GUA in Spanish', `?lang=es${B}`], ['arrival time in Spanish', '?lang=es#departure?at=LHR&to=JFK&date=2026-12-22&time=16:30'], ['airport panel', '#airport=DXB'], ['data page', 'analytics.html']]) {
    const page = await phone(width, () => {
      window.shift = 0;
      try { new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.shift += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* not in WebKit */ }
    });
    await page.goto(new URL(path, url).href);
    await page.waitForTimeout(900);
    if (shots) await page.screenshot({ path: `${shots}/${engine}-${width}-${name.replace(/\W+/g, '-')}.png`, fullPage: name !== 'data page' }); // the data page is longer than WebKit can capture
    const found = await page.evaluate(() => {
      for (const d of document.querySelectorAll('details')) d.open = true;
      const edge = document.documentElement.clientWidth, wide = [], low = [], small = [];
      for (const el of document.querySelectorAll('body *')) {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height || el.closest('.scroll,#map,.sr,.skip')) continue;
        if (box.right > edge + 1 || box.left < -1) wide.push(`${el.tagName}.${el.className}`);
        if (!el.matches('a,button,select,input,summary')) continue;
        const inText = el.matches('a') && getComputedStyle(el).display === 'inline';
        if (!inText && box.height < 43.5) low.push(`${el.className || el.id || el.textContent.slice(0, 20)} ${box.height}`);
        if (el.matches('select,input:not([type=radio]):not([type=range])') && parseFloat(getComputedStyle(el).fontSize) < 16) small.push(el.id);
      }
      return { wide, low, small, shift: window.shift, scroll: document.documentElement.scrollWidth - innerWidth };
    });
    check(`${name} at ${width}px`, !found.wide.length && found.scroll <= 0 && !found.low.length && !found.small.length && found.shift < 0.05, JSON.stringify(found).slice(0, 400));
    await page.context().close();
  }
}

// Filling in the form by touch
let page = await phone();
await open(page, '');
for (const [id, text, code] of [['c-from', 'barcelona', 'BCN'], ['c-via', 'bogota', 'BOG'], ['c-to', 'guatemala', 'GUA']]) {
  await page.tap(`#${id}`); await page.locator(`#${id}`).pressSequentially(text); await page.tap(`#${id}-list [data-code=${code}]`);
}
await page.fill('#c-date', '2026-12-18'); await page.fill('#c-arr', '20:25'); await page.fill('#c-dep', '22:40');
await page.tap('#airlines summary');
for (const id of ['c-inair', 'c-outair']) { await page.tap(`#${id}`); await page.locator(`#${id}`).pressSequentially('avianca'); await page.tap(`#${id}-list [data-code=AV]`); }
await page.tap('#connection-form button[type=submit]');
await page.waitForSelector('#connection-verdict');
check('airports and airlines can be chosen by touch', (await page.locator('#connection-result').innerText()).includes('22:20') && page.url().endsWith(B), page.url());

// Delay slider by touch
await page.locator('#delay').scrollIntoViewIfNeeded();
const track = await page.locator('#delay').boundingBox();
await page.touchscreen.tap(track.x + track.width / 2, track.y + track.height / 2);
check('the delay slider answers to a tap', Math.abs(+(await page.inputValue('#delay')) - 60) <= 5 && (await page.locator('#delay-out').innerText()).includes('late'), await page.inputValue('#delay'));
await page.context().close();

// Map: one finger scrolls the page, two move the map
page = await phone();
await open(page, '');
check('the map does not trap a one-finger scroll', await page.evaluate(() => { const s = getComputedStyle(document.querySelector('#map')); return s.touchAction !== 'none' && !document.querySelector('#map').classList.contains('leaflet-touch-drag'); }) && (await page.locator('.legend .touch').isVisible()));
await page.locator('#map').scrollIntoViewIfNeeded();
await page.tap('.leaflet-control-zoom-in'); await page.waitForTimeout(400);
await page.evaluate(() => { location.hash = 'airport=MAD'; });
await page.waitForFunction(() => document.querySelector('#panel .code')?.textContent === 'MAD');
check('an airport opens on the map', await page.locator('.pin.on').count() === 1);
await page.context().close();

// Language: the journey, the answers that never enter a link, the slider and unsent fields all survive
page = await phone();
await open(page, A);
const halves = await page.locator('.pace label').evaluateAll((all) => all.map((el) => { const b = el.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.width)].join(); }));
check('the two immigration waits sit side by side', halves.length === 2 && halves[0] === halves[1], halves.join(' / '));
await page.tap('[data-set=passport][data-value=us]');
await page.evaluate(() => { const d = document.querySelector('#delay'); d.value = 45; d.dispatchEvent(new Event('input', { bubbles: true })); });
const numbers = () => page.evaluate(() => [document.querySelector('#parts .p-left dd').textContent, document.querySelector('#delay').value, document.querySelector('[data-set=passport][aria-pressed=true]').dataset.value, document.querySelector('.stub dl').innerText.replace(/[^\d:]+/g, ' ').trim()].join('|'));
const before = await numbers();
await page.tap('#language'); await page.waitForSelector('html[lang=es] #connection-verdict');
check('switching language keeps the result, the answers and the slider', await numbers() === before && before.includes('|45|us|'), `${before} then ${await numbers()}`);
check('nothing is kept after the switch, and the link has no passport answer', await page.evaluate(() => sessionStorage.length + localStorage.length) === 0 && !page.url().includes('passport'));
await page.goto(new URL('?lang=es', url).href); await page.waitForSelector('body[data-ready]');
await page.fill('#c-from', 'LIM'); await page.fill('#c-dep', '09:15');
const tops = await page.evaluate(() => ['c-arr', 'c-dep'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)));
check('the two times line up in Spanish', tops[0] === tops[1], tops.join());
await page.tap('#language'); await page.waitForSelector('html:not([lang=es]) body[data-ready]');
check('switching language keeps a half-filled form', await page.inputValue('#c-from') === 'Lima (LIM)' && await page.inputValue('#c-dep') === '09:15', await page.inputValue('#c-from'));
await page.context().close();

// Sharing
page = await phone(390, () => { window.sent = []; navigator.share = async (data) => { window.sent.push({ ...data, files: data.files?.map((f) => f.name) }); }; navigator.canShare = () => true; });
await open(page, `?lang=es&fbclid=abc&utm_source=x${B}`);
await page.tap('.stub [data-share=connection]');
await page.waitForFunction(() => window.sent.length === 1);
let sent = await page.evaluate(() => window.sent[0]);
check('sharing sends the link alone, in the same language, without tracking codes', sent.url === new URL(`?lang=es${B}`, url).href && !sent.files && !sent.text, JSON.stringify(sent));
await page.tap('[data-image=connection]');
await page.waitForFunction(() => window.sent.length === 2);
sent = await page.evaluate(() => window.sent[1]);
check('on a phone the image goes to the share sheet', sent.files?.[0] === 'holidayflight-bcn-bog-gua.png', JSON.stringify(sent));
await page.context().close();

// A press before the data has arrived
page = await phone();
await page.route('**/terminals.json', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
await page.goto(url); await page.waitForFunction(() => document.querySelector('#language').lang === 'es' && document.querySelector('#c-date').value);
await page.waitForTimeout(300);
await page.tap('#connection-form button[type=submit]');
await page.waitForSelector('body[data-ready]');
check('a press before the data arrives is answered, not lost', await page.locator('#connection-error').isVisible() && !page.url().includes('?'), page.url());
await page.context().close();

// Visit counter, on a pretend public address and with the sending replaced, so nothing is really counted
page = await phone(390, () => { window.beacons = []; Object.defineProperty(navigator, 'webdriver', { get: () => false }); navigator.sendBeacon = (to) => { window.beacons.push(to); return true; }; navigator.share = async () => {}; });
await page.route('https://holidayflight.test/**', async (route) => {
  const answer = await fetch(new URL(route.request().url().replace('https://holidayflight.test/', ''), url));
  await route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') ?? '', body: Buffer.from(await answer.arrayBuffer()) });
});
await page.goto(`https://holidayflight.test/?lang=es&fbclid=abc${B}`); await page.waitForSelector('#connection-verdict');
await page.tap('[data-set=ticket][data-value=single]'); await page.tap('.stub [data-share=connection]');
await page.waitForFunction(() => window.beacons.length >= 3);
const beacons = (await page.evaluate(() => window.beacons)).map((b) => new URL(b));
check('the visit counter sends names only, never the journey', beacons.map((b) => b.searchParams.get('p')).join() === '/planner-es,connection-result,share'
  && beacons.every((b) => b.origin === 'https://holidayflight.goatcounter.com' && [...b.searchParams.keys()].every((k) => ['p', 'e', 'r', 's'].includes(k)) && !/BCN|BOG|GUA|2026|20:25|fbclid|AV\b|%23/.test(b.href)), beacons.join(' '));
check('the footer says that visits are counted', await page.locator('.counting').isVisible());
await page.context().close();
for (const address of [...outside]) if (address.startsWith('https://holidayflight.test/')) outside.delete(address);

check('no request leaves the site', !outside.size, [...outside].join());
check('no console errors', !errors.length, errors.join(' | '));
await browser.close();
console.log(`${results.filter(Boolean).length} of ${results.length} mobile checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
