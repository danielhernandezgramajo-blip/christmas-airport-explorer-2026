// Visit counter, without cookies. Results: holidayflight.goatcounter.com. Empty CODE to turn it off: then no request is made.
// Test browsers, local copies and readers who send the Global Privacy Control signal are not counted.
// Sends fixed page and event names, the site that linked here and the screen size. Never an address, a # part, an airport, a date or an answer.
const CODE = 'holidayflight';
const EVENTS = new Set(['connection-result', 'departure-result', 'language-es', 'language-en', 'share', 'copy-link', 'save-image']);

export function counterAddress(code, name, { event = false, referrer = '', screen = '' } = {}) {
  let from = '';
  try { const url = new URL(referrer); if (url.host !== globalThis.location?.host) from = url.origin; } catch { /* no referrer */ }
  return `https://${code}.goatcounter.com/count?${new URLSearchParams({ p: name, ...(event && { e: 'true' }), ...(from && { r: from }), ...(screen && { s: screen }) })}`;
}
function send(name, event) {
  if (!CODE || navigator.webdriver || navigator.globalPrivacyControl || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  const url = counterAddress(CODE, name, { event, referrer: document.referrer, screen: `${screen.width},${screen.height},${devicePixelRatio}` });
  try { navigator.sendBeacon(url); } catch { /* the page works without it */ }
}
export const countPage = (name) => {
  send(name, false);
  if (CODE) for (const p of document.querySelectorAll('.counting')) p.hidden = false;
};
export const countEvent = (name) => { if (EVENTS.has(name)) send(name, true); };
