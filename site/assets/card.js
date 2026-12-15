// Draws a journey card as a PNG in the browser. Nothing is uploaded.
const COLOURS = { comfortable: '#5fd9a6', reasonable: '#8cc3ff', tight: '#f5c451', high: '#ff9a6b', impossible: '#ff8f8f', open: '#c3d0e6', plan: '#f5c451' };

function wrap(g, text, x, y, width, height, most) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && g.measureText(`${line} ${word}`).width > width) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  lines.push(line);
  lines.slice(0, most).forEach((l, i) => g.fillText(i === most - 1 && lines.length > most ? `${l}…` : l, x, y + i * height));
}

export async function drawCard(card) {
  await Promise.all(['400 30px B612', '700 30px B612', '700 30px "B612 Mono"'].map((font) => document.fonts.load(font)));
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), accent = COLOURS[card.level];
  canvas.width = canvas.height = 1080;
  const write = (text, x, y, font, colour, align = 'left') => { g.font = font; g.fillStyle = colour; g.textAlign = align; g.fillText(text, x, y); };
  g.fillStyle = '#081224'; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = '#0f1b30'; g.beginPath(); g.roundRect(48, 48, 984, 984, 32); g.fill();

  write(card.kicker, 104, 136, '400 32px B612', '#a3b5d0');
  write(card.date, 976, 136, '400 28px B612', '#a3b5d0', 'right');

  // Route line with one stop per airport
  const codes = card.codes, gap = codes.length > 1 ? 872 / (codes.length - 1) : 0, size = codes.length > 2 ? 84 : 104;
  if (codes.length > 1) {
    g.strokeStyle = '#5d7aa6'; g.lineWidth = 4; g.setLineDash([4, 14]); g.lineCap = 'round';
    g.beginPath(); g.moveTo(104, 336); g.lineTo(976, 336); g.stroke(); g.setLineDash([]);
  }
  codes.forEach((code, i) => {
    const align = i === 0 ? 'left' : i === codes.length - 1 ? 'right' : 'center', x = 104 + i * gap;
    write(code, x, 284, `700 ${size}px "B612 Mono"`, '#eaf1fb', align);
    if (codes.length > 1) { g.fillStyle = '#f5c451'; g.beginPath(); g.arc(Math.min(Math.max(x, 114), 966), 336, 12, 0, 7); g.fill(); }
  });

  write(card.verdict, 104, 462, '700 52px B612', accent);
  write(card.big, 100, 596, '700 128px B612', '#eaf1fb');
  write(card.bigLabel, 104, 652, '400 32px B612', '#a3b5d0');
  card.rows.forEach(([name, value], i) => {
    write(name, 104 + i * 440, 744, '400 28px B612', '#a3b5d0');
    write(value, 104 + i * 440, 792, '700 42px B612', '#eaf1fb');
  });
  g.fillStyle = '#263b5c'; g.fillRect(104, 828, 872, 2);
  g.font = '400 30px B612'; g.fillStyle = '#eaf1fb'; g.textAlign = 'left';
  wrap(g, card.tip, 104, 880, 872, 40, 2);
  write('Christmas Travel Planner 2026', 104, 978, '700 26px B612', '#f5c451');
  write('by Daniel Hernandez', 976, 978, '400 24px B612', '#a3b5d0', 'right');
  write(card.address, 104, 1010, '400 20px B612', '#8cc3ff');
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be created'))), 'image/png'));
}
