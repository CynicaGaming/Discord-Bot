// Rank cards, for picking one. src/modules/levels/card.ts draws the ones that are posted, in the same way.
import { h } from './dom.js';
import { isQuiet } from './motion.js';

const [W, H] = [1000, 280];
const TAU = Math.PI * 2;
const mix = (pen, stops, x1, y1, x2, y2) => {
  const g = pen.createLinearGradient(x1, y1, x2, y2);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  return g;
};
const glow = (pen, x, y, r, color, strength = 1) => {
  const g = pen.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, `${color}00`);
  pen.globalAlpha = strength;
  pen.fillStyle = g;
  pen.fillRect(x - r, y - r, r * 2, r * 2);
  pen.globalAlpha = 1;
};
const text = (pen, value, x, y, size, weight, { align = 'left', room = 1e4, alpha = 1, color = '#fff' } = {}) => {
  pen.font = `${weight} ${size}px Mona, sans-serif`;
  pen.textAlign = align;
  let shown = String(value);
  while (shown.length > 1 && pen.measureText(shown).width > room) shown = `${shown.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  pen.globalAlpha = alpha;
  pen.fillStyle = color;
  pen.fillText(shown, x, y);
  pen.globalAlpha = 1;
  return pen.measureText(shown).width;
};
const pill = (pen, x, y, w, tall, fill) => {
  pen.beginPath();
  pen.roundRect(x, y, w, tall, tall / 2);
  pen.fillStyle = fill;
  pen.fill();
};

const BACK = {
  tide(pen, { accent }) {
    glow(pen, 820, -40, 520, accent, 0.5);
    // Lines like the depths on a sea chart, around the level.
    pen.strokeStyle = accent;
    for (let ring = 0; ring < 9; ring++) {
      pen.globalAlpha = 0.5 - ring * 0.045;
      pen.lineWidth = ring % 3 ? 2 : 4;
      pen.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * TAU;
        const r = 70 + ring * 46 + Math.sin(a * 3 + ring * 0.35) * (8 + ring * 3) + Math.sin(a * 5 - ring) * 6;
        pen[i ? 'lineTo' : 'moveTo'](850 + r * 1.15 * Math.cos(a), 110 + r * Math.sin(a));
      }
      pen.stroke();
    }
    pen.globalAlpha = 1;
  },
  aurora(pen, { accent }) {
    for (let band = 0; band < 4; band++) {
      pen.beginPath();
      pen.moveTo(0, H);
      for (let x = 0; x <= W; x += 20) pen.lineTo(x, 150 - band * 34 + Math.sin(x / 150 + band * 1.3) * 46 + Math.sin(x / 61 + band) * 12);
      pen.lineTo(W, H);
      pen.fillStyle = mix(pen, [[0, `${accent}66`], [0.55, `${accent}11`], [1, `${accent}00`]], 0, 40, 0, H);
      pen.fill();
    }
    glow(pen, 180, 0, 420, '#ffffff', 0.12);
  },
  orbit(pen, { accent }) {
    glow(pen, 150, 150, 460, accent, 0.42);
    pen.strokeStyle = '#fff';
    for (const [r, alpha] of [[190, 0.2], [270, 0.14], [360, 0.1], [460, 0.07], [570, 0.05]]) {
      pen.globalAlpha = alpha;
      pen.lineWidth = 2;
      pen.beginPath();
      pen.arc(150, 150, r, 0, TAU);
      pen.stroke();
    }
    pen.globalAlpha = 1;
    for (const [r, a, size, color] of [[190, -0.72, 9, accent], [270, 0.46, 6, '#fff'], [360, -0.36, 13, accent], [460, 0.2, 7, '#fff'], [570, -0.2, 10, accent], [570, 0.24, 5, '#fff']]) {
      pen.beginPath();
      pen.arc(150 + r * Math.cos(a), 150 + r * Math.sin(a), size, 0, TAU);
      pen.fillStyle = color;
      pen.fill();
    }
  },
  bold(pen, { accent }) {
    pen.fillStyle = accent;
    pen.beginPath();
    pen.moveTo(690, 0);
    pen.bezierCurveTo(610, 90, 800, 190, 700, H);
    pen.lineTo(W, H);
    pen.lineTo(W, 0);
    pen.fill();
  },
};
/** The one from before there were styles. */
function paintClassic(pen, { ground, accent, name, level, rank, part }) {
  const needed = Math.round(100 * 1.1 ** level);
  pen.clearRect(0, 0, W, H);
  pen.fillStyle = ground;
  pen.fillRect(0, 0, W, H);
  pen.beginPath();
  pen.arc(134, 140, 84, 0, TAU);
  pen.fillStyle = accent;
  pen.fill();
  text(pen, [...name][0].toUpperCase(), 134, 170, 88, 800, { align: 'center', color: '#14181b' });
  const room = 950 - 262 - 30 - text(pen, `Level ${level}`, 950, 112, 52, 700, { align: 'right', room: 260 });
  text(pen, name, 262, 112, 52, 700, { room });
  text(pen, `Rank #${rank.toLocaleString('en-US')}`, 262, 162, 30, 500, { alpha: 0.85 });
  text(pen, `${Math.round(needed * part).toLocaleString('en-US')} / ${needed.toLocaleString('en-US')} XP`, 950, 162, 30, 500, { align: 'right', alpha: 0.85 });
  pill(pen, 262, 188, 688, 30, 'rgb(255 255 255 / 0.2)');
  pill(pen, 262, 188, Math.max(30, 688 * part), 30, accent);
}

export function paintCard(pen, { style = 'tide', ground = '#1b1d24', accent = '#f2b84b', name, level, rank, part }) {
  if (style === 'classic') return paintClassic(pen, { ground, accent, name, level, rank, part });
  pen.clearRect(0, 0, W, H);
  pen.save();
  pen.beginPath();
  pen.roundRect(0, 0, W, H, 56);
  pen.clip();
  pen.fillStyle = ground;
  pen.fillRect(0, 0, W, H);
  BACK[style]?.(pen, { accent });
  if (style !== 'bold') {
    pen.fillStyle = mix(pen, [[0, `${ground}00`], [1, `${ground}cc`]], 0, 60, 0, H);
    pen.fillRect(0, 0, W, H);
  }
  pen.translate(0, -10);
  // The way to the next level goes around the picture.
  const [x, y, r] = [150, 150, 88];
  pen.lineWidth = 15;
  pen.lineCap = 'round';
  pen.strokeStyle = 'rgb(255 255 255 / 0.2)';
  pen.beginPath();
  pen.arc(x, y, r + 16, 0, TAU);
  pen.stroke();
  pen.strokeStyle = accent;
  pen.beginPath();
  pen.arc(x, y, r + 16, -TAU / 4, -TAU / 4 + Math.max(0.02, part) * TAU);
  pen.stroke();
  pen.beginPath();
  pen.arc(x, y, r, 0, TAU);
  pen.fillStyle = accent;
  pen.fill();
  text(pen, [...name][0].toUpperCase(), x, y + 32, 92, 800, { align: 'center', color: '#14181b' });

  const onAccent = style === 'bold' ? '#14181b' : '#fff';
  text(pen, level, 948, 182, 176, 850, { align: 'right', color: onAccent });
  text(pen, 'LEVEL', 944, 228, 26, 700, { align: 'right', color: onAccent, alpha: 0.85 });
  text(pen, name, 296, 128, 54, 750, { room: 370 });
  const needed = Math.round(100 * 1.1 ** level);
  const label = `Rank ${rank.toLocaleString('en-US')}`;
  pen.font = '700 27px Mona, sans-serif';
  const wide = pen.measureText(label).width + 40;
  pill(pen, 296, 156, wide, 48, accent);
  text(pen, label, 316, 189, 27, 700, { color: '#14181b' });
  text(pen, `${Math.round(needed * part).toLocaleString('en-US')} / ${needed.toLocaleString('en-US')} XP`, 296 + wide + 20, 189, 27, 550, { alpha: 0.9, room: 260 });
  pill(pen, 296, 228, 350, 16, 'rgb(255 255 255 / 0.2)');
  pill(pen, 296, 228, Math.max(16, 350 * part), 16, accent);
  pen.restore();
}
/** A card that fills up when it appears. */
let shownBefore = '';
export function drawCard(options, isStill = false) {
  const canvas = h('canvas', { className: 'card', width: W, height: H, role: 'img', 'aria-label': `${options.name}, Level ${options.level}, Rank ${options.rank}` });
  const pen = canvas.getContext('2d');
  const key = options.name + options.style;
  const start = isStill || isQuiet() || key === shownBefore ? 1 : 0;
  if (!isStill) shownBefore = key;
  const from = performance.now();
  const frame = (now) => {
    const t = start || Math.min(1, Math.max(0, (now - from) / 900));
    paintCard(pen, { ...options, part: options.part * (1 - (1 - t) ** 4) });
    if (t < 1) requestAnimationFrame(frame);
  };
  frame(from);
  document.fonts.load('700 20px Mona').then(() => start && paintCard(pen, options));
  return canvas;
}
