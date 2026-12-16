// Draws a journey card as a PNG in the browser. Nothing is uploaded.
const TONE = { none: '#c62834', short: '#c62834', below: '#b4480a', selfshort: '#b4480a', little: '#8a5a00', self: '#1554c7', depends: '#1554c7', roomy: '#1554c7', plan: '#1554c7' };
const NAVY = '#0a1f44', MUTED = '#51627f', FONT = 'Onest';

function lines(g, text, width, most) {
  const out = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && g.measureText(`${line} ${word}`).width > width) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  out.push(line);
  if (out.length > most) { out.length = most; out[most - 1] += '…'; }
  return out;
}

export async function drawCard({ tr = (text) => text, ...given }) {
  const card = { ...given, label: tr(given.label), verdict: tr(given.verdict), note: tr(given.note), tip: tr(given.tip), rows: given.rows.map(([name, value]) => [tr(name), value]) };
  await Promise.all(['400 30px', '600 30px', '800 30px'].map((font) => document.fonts.load(`${font} ${FONT}`)));
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), tone = TONE[card.level];
  canvas.width = 1080; canvas.height = 1350;
  const font = (weight, size) => { g.font = `${weight} ${size}px ${FONT}, system-ui, sans-serif`; };
  const write = (text, x, y, weight, size, colour, align = 'left', most = 2000) => {
    font(weight, size);
    while (g.measureText(text).width > most && size > 18) font(weight, size -= 2);
    g.fillStyle = colour; g.textAlign = align; g.fillText(text, x, y);
  };
  g.fillStyle = NAVY; g.fillRect(0, 0, 1080, 1350);

  // Wordmark and question
  g.fillStyle = '#7db4ff'; g.beginPath(); g.moveTo(64, 98); g.lineTo(112, 72); g.lineTo(98, 118); g.lineTo(87, 100); g.closePath(); g.fill();
  write('HolidayFlight', 128, 110, 800, 42, '#fff');
  write(card.date, 1016, 110, 400, 30, '#c5d6f2', 'right');

  // Boarding pass
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(48, 164, 984, 994, 44); g.fill();
  g.fillStyle = NAVY;
  for (const x of [48, 1032]) { g.beginPath(); g.arc(x, 884, 30, 0, 7); g.fill(); }
  g.strokeStyle = '#b4c6df'; g.lineWidth = 4; g.setLineDash([4, 16]); g.lineCap = 'round';
  g.beginPath(); g.moveTo(100, 884); g.lineTo(980, 884); g.stroke(); g.setLineDash([]);

  const n = card.stops.length, size = n > 2 ? 104 : 132, left = 104, right = 976;
  card.stops.forEach(([code, city], i) => {
    const align = n === 1 || i === 0 ? 'left' : i === n - 1 ? 'right' : 'center', x = n === 1 ? left : left + (i * (right - left)) / (n - 1);
    write(code, x, 322, 800, size, NAVY, align);
    write(city, x, 372, 400, 30, MUTED, align, 270);
  });
  // Flight path between the stops
  for (let i = 0; i < n - 1; i += 1) {
    const gap = (right - left) / (n - 1), w = (k) => { font(800, size); return g.measureText(card.stops[k][0]).width; };
    const from = left + i * gap + (i === 0 ? w(i) : w(i) / 2) + 34, to = left + (i + 1) * gap - (i + 1 === n - 1 ? w(i + 1) : w(i + 1) / 2) - 40;
    if (to - from < 30) continue;
    g.strokeStyle = '#1d6bf3'; g.lineWidth = 5; g.beginPath(); g.moveTo(from, 288); g.lineTo(to, 288); g.stroke();
    g.fillStyle = '#1d6bf3'; g.beginPath(); g.moveTo(to + 8, 288); g.lineTo(to - 16, 274); g.lineTo(to - 16, 302); g.closePath(); g.fill();
  }
  write(card.big, left - 6, 566, 800, 150, NAVY, 'left', 880);
  write(card.label, left, 622, 400, 36, MUTED, 'left', 870);
  font(800, 50); g.fillStyle = tone; g.textAlign = 'left';
  lines(g, card.verdict, 870, 2).forEach((line, i) => g.fillText(line, left, 730 + i * 60));

  if (lines(g, card.verdict, 870, 2).length === 1) write(card.note, left, 788, 400, 30, MUTED, 'left', 870);

  card.rows.slice(0, 3).forEach(([name, value], i) => {
    const x = left + [0, 260, 520][i];
    write(name, x, 962, 400, 28, MUTED, 'left', 330);
    write(value, x, 1012, 800, 42, NAVY, 'left', 340);
  });
  font(400, 30); g.fillStyle = NAVY; g.textAlign = 'left';
  lines(g, card.tip, 870, 2).forEach((line, i) => g.fillText(line, left, 1078 + i * 42));

  write(tr('Flying home for the holidays? Check your trip:'), 64, 1222, 400, 30, '#c5d6f2');
  write(card.address, 64, 1264, 600, 30, '#fff', 'left', 952);
  write(tr('An independent data project by Daniel Hernandez'), 64, 1310, 400, 24, '#a9c0e6');
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be created'))), 'image/png'));
}
