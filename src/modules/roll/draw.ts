// Draws the dice of a roll, each in its own shape.
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { fitText } from '../../core/image.ts';
import type { Die, Outcome, Roll } from './notation.ts';

type Point = [x: number, y: number];
/** Faces around a middle of 0, 0, up to 1 away. The first one shows the number, at `at`, `size` high. */
interface Shape { faces: Point[][]; at: Point; size: number }

const WIDTH = 900;
const EDGE = 44;
const GOLD = '#ffd166';
const RED = '#ff6b5e';

const around = (corners: number, radius: number, turn = -90): Point[] =>
  Array.from({ length: corners }, (_, i) => {
    const angle = ((turn + (360 / corners) * i) * Math.PI) / 180;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });

/** A face in the middle, with others that lean away from each of its sides. */
function gem(corners: number, inside: number, size: number): Shape {
  const [inner, outer] = [around(corners, inside), around(corners * 2, 1)];
  const to = <T>(list: T[], i: number) => list[i % list.length];
  return { faces: [inner, ...inner.map((point, i) => [point, outer[i * 2], outer[i * 2 + 1], to(outer, i * 2 + 2), to(inner, i + 1)])], at: [0, 0], size };
}

const [h0, h1, h2, h3, h4, h5] = around(6, 1);
const [t0, t1, t2] = around(3, 0.62);
const D20: Shape = { faces: [[t0, t1, t2], [t0, h1, t1], [t1, h3, t2], [t2, h5, t0], [t0, h0, h1], [t0, h5, h0], [t1, h1, h2], [t1, h2, h3], [t2, h3, h4], [t2, h4, h5]], at: [0, 0.06], size: 0.5 };
const D12 = gem(5, 0.62, 0.62);
const OTHER = gem(7, 0.7, 0.56);
const D10: Shape = {
  faces: [[[0, -1], [0.62, 0.3], [0, 0.62], [-0.62, 0.3]], [[0, -1], [0.95, -0.05], [0.95, 0.22], [0.62, 0.3]], [[0, -1], [-0.62, 0.3], [-0.95, 0.22], [-0.95, -0.05]], [[0.62, 0.3], [0.95, 0.22], [0, 1], [0, 0.62]], [[-0.62, 0.3], [0, 0.62], [0, 1], [-0.95, 0.22]]],
  at: [0, 0.08], size: 0.6,
};
const D8: Shape = { faces: [[[0, -1], [0.84, 0.42], [-0.84, 0.42]], [[-0.84, 0.42], [0.84, 0.42], [0, 1]], [[0, -1], [0.88, -0.42], [0.84, 0.42]], [[0, -1], [-0.84, 0.42], [-0.88, -0.42]]], at: [0, 0.02], size: 0.6 };
const D4: Shape = { faces: [[[0.08, -0.95], [0.5, 0.86], [-0.98, 0.6]], [[0.08, -0.95], [0.98, 0.5], [0.5, 0.86]]], at: [-0.14, 0.3], size: 0.6 };
const SHAPES: Record<string, Shape> = { 4: D4, 8: D8, 10: D10, 12: D12, 20: D20 };

/** Where the dots of a six-sided die go. */
const [L, M, R] = [-0.42, 0, 0.42];
const DOTS: Point[][] = [[], [[M, M]], [[L, L], [R, R]], [[L, L], [M, M], [R, R]], [[L, L], [R, L], [L, R], [R, R]], [[L, L], [R, L], [M, M], [L, R], [R, R]], [[L, L], [R, L], [L, M], [R, M], [L, R], [R, R]]];

const channels = (color: string) => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
/** Toward white above 0, toward black below. */
function shade(color: string, by: number) {
  return `rgb(${channels(color).map((c) => Math.round(by > 0 ? c + (255 - c) * by : c * (1 + by))).join(', ')})`;
}
const isLight = (color: string) => {
  const [r, g, b] = channels(color);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150;
};

function trace(ctx: SKRSContext2D, points: Point[], radius: number) {
  ctx.beginPath();
  for (const [i, [x, y]] of points.entries()) ctx[i ? 'lineTo' : 'moveTo'](x * radius, y * radius);
  ctx.closePath();
}

/** tilt: in turns. A die never lies perfectly straight. */
function drawDie(ctx: SKRSContext2D, die: Die, x: number, y: number, radius: number, color: string, tilt: number) {
  const { value, sides, kept, hit } = die;
  const isOut = !kept || hit === false;
  const base = isOut ? '#5b6b72' : color;
  const ink = isLight(base) ? '#1d1a14' : '#ffffff';
  const isBest = !isOut && sides !== 'F' && value === sides;
  const glow = isBest || hit ? GOLD : !isOut && sides === 20 && value === 1 ? RED : null;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt * Math.PI * 2);
  if (isOut) ctx.globalAlpha = 0.5;
  ctx.lineJoin = 'round';
  const isSquare = sides === 6 || sides === 'F';
  const shape = SHAPES[String(sides)] ?? OTHER;

  // Everything under the die: its shadow, and a rim of light if it is something special.
  const outline = (grow: number, fill: string) => {
    ctx.fillStyle = ctx.strokeStyle = fill;
    ctx.lineWidth = grow * 2;
    ctx.beginPath();
    if (isSquare) ctx.roundRect(-radius * 0.84, -radius * 0.84, radius * 1.68, radius * 1.68, radius * 0.34);
    else if (sides === 2) ctx.arc(0, 0, radius * 0.92, 0, Math.PI * 2);
    else for (const face of shape.faces) for (const [i, [px, py]] of face.entries()) ctx[i ? 'lineTo' : 'moveTo'](px * radius, py * radius);
    ctx.fill();
    if (grow) ctx.stroke();
  };
  ctx.shadowColor = glow ?? 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = radius * (glow ? 0.55 : 0.28);
  ctx.shadowOffsetY = glow ? 0 : radius * 0.12;
  outline(glow ? radius * 0.07 : radius * 0.04, glow ?? shade(base, -0.45));
  ctx.shadowColor = 'transparent';

  const [dx, dy] = isSquare || sides === 2 ? [0, 0] : shape.at;
  if (isSquare || sides === 2) {
    const face = ctx.createLinearGradient(-radius, -radius, radius, radius);
    face.addColorStop(0, shade(base, 0.32));
    face.addColorStop(0.55, base);
    face.addColorStop(1, shade(base, -0.28));
    outline(0, 'transparent');
    ctx.fillStyle = face;
    ctx.fill();
    ctx.lineWidth = radius * 0.045;
    ctx.strokeStyle = shade(base, 0.45);
    ctx.beginPath();
    if (sides === 2) ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
    else ctx.roundRect(-radius * 0.72, -radius * 0.72, radius * 1.44, radius * 1.44, radius * 0.26);
    ctx.globalAlpha *= 0.5;
    ctx.stroke();
    ctx.globalAlpha = isOut ? 0.5 : 1;
  } else {
    for (const [i, points] of shape.faces.entries()) {
      const [cx, cy] = [0, 1].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length);
      // Light comes from the upper left.
      const light = i ? (-cx * 0.45 - cy * 0.75) * 0.5 - 0.1 : 0.1;
      trace(ctx, points, radius);
      const face = ctx.createLinearGradient(-radius * 0.6, -radius, radius * 0.6, radius);
      face.addColorStop(0, shade(base, Math.min(0.6, light + 0.1)));
      face.addColorStop(1, shade(base, Math.max(-0.65, light - 0.12)));
      ctx.fillStyle = face;
      ctx.fill();
      ctx.lineWidth = Math.max(1, radius * 0.022);
      ctx.strokeStyle = shade(base, 0.38);
      ctx.stroke();
    }
  }

  ctx.fillStyle = ink;
  if (sides === 6) {
    for (const [px, py] of DOTS[value]) {
      ctx.beginPath();
      ctx.arc(px * radius, py * radius, radius * 0.145, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sides === 'F') {
    const [long, thick] = [radius * 0.84, radius * 0.2];
    if (value) ctx.fillRect(-long / 2, -thick / 2, long, thick);
    if (value > 0) ctx.fillRect(-thick / 2, -long / 2, thick, long);
  } else {
    const text = String(value);
    const size = radius * (sides === 2 ? 0.95 : shape.size) * (text.length > 3 ? 0.62 : text.length > 2 ? 0.78 : 1) * (sides === 20 ? 1.25 : 1.15);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const shown = fitText(ctx, text, 800, size, radius * 2);
    ctx.fillText(shown, dx * radius, dy * radius + size * 0.35);
    // Otherwise a 6 passes for a 9.
    if ((text === '6' || text === '9') && Number(sides) >= 9) ctx.fillRect(dx * radius - size * 0.24, dy * radius + size * 0.44, size * 0.48, size * 0.08);
  }
  ctx.restore();
}

/** The biggest dice that fit, and how many go in a row. */
function arrange(count: number, width: number, height: number, most: number) {
  for (let radius = most; ; radius -= 2) {
    const cell = radius * 2.35;
    const columns = Math.max(1, Math.floor(width / cell));
    const rows = Math.ceil(count / columns);
    // Up to five stay side by side.
    if ((rows * cell <= height && (rows === 1 || count > 5)) || radius <= 16) return { radius, cell, columns: Math.min(columns, count), rows };
  }
}

const NATURAL = { 20: 'Natural 20', 1: 'Natural 1' };

/** name: who rolled. */
export async function drawRoll({ text, label, terms, times }: Roll, outcomes: Outcome[], name: string, color: string): Promise<Buffer> {
  // A single die says it all by itself.
  const hasTotal = times > 1 || terms.length > 1 || outcomes[0].dice.length > 1 || outcomes[0].counts;
  const side = hasTotal ? 230 : 0;
  const room = WIDTH - EDGE * 2 - side;
  const most = times > 1 ? 44 : hasTotal ? 84 : 112;
  const plans = outcomes.map(({ dice }) => arrange(dice.length, room, times > 1 ? 210 : 340, most));
  const heights = plans.map((plan) => Math.max(times > 1 ? 84 : 200, plan.rows * plan.cell + (times > 1 ? 10 : 30)));
  const top = 104;
  const canvas = createCanvas(WIDTH, Math.round(top + heights.reduce((sum, h) => sum + h, 0) + 24));
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.roundRect(0, 0, WIDTH, canvas.height, 24);
  ctx.clip();
  ctx.fillStyle = '#16232a';
  ctx.fillRect(0, 0, WIDTH, canvas.height);
  // A lamp over the table.
  const [middle, reach] = [top + (canvas.height - top) / 2, Math.max(520, canvas.height * 0.8)];
  const lamp = ctx.createRadialGradient(EDGE + room / 2, middle, 0, EDGE + room / 2, middle, reach);
  lamp.addColorStop(0, `rgba(${channels(color).join(', ')}, 0.26)`);
  lamp.addColorStop(1, `rgba(${channels(color).join(', ')}, 0)`);
  ctx.fillStyle = lamp;
  ctx.fillRect(0, 0, WIDTH, canvas.height);

  ctx.fillStyle = '#ffffff';
  const heading = fitText(ctx, label || text, 750, 40, label ? 340 : 580);
  ctx.fillText(heading, EDGE, 66);
  const after = EDGE + ctx.measureText(heading).width + 18;
  ctx.fillStyle = '#a9b8bd';
  if (label) ctx.fillText(fitText(ctx, text, 600, 26, WIDTH - EDGE - 210 - after), after, 65);
  ctx.textAlign = 'right';
  ctx.fillText(fitText(ctx, name, 600, 26, 190), WIDTH - EDGE, 65);

  let y = top;
  for (const [i, { dice, total, sum, counts, natural }] of outcomes.entries()) {
    const { radius, cell, columns, rows } = plans[i];
    const [height, center] = [heights[i], y + heights[i] / 2];
    if (i) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(EDGE, y, WIDTH - EDGE * 2, 2);
    }
    for (const [k, die] of dice.entries()) {
      const row = Math.floor(k / columns);
      const inRow = row === rows - 1 ? dice.length - row * columns : columns;
      // One roll sits in the middle, and several line up on the left.
      const start = times > 1 ? EDGE : EDGE + (room - inRow * cell) / 2;
      const tilt = (((k * 7 + die.value * 5 + i * 3) % 9) - 4) * 0.007;
      drawDie(ctx, die, start + ((k % columns) + 0.5) * cell, center + (row - (rows - 1) / 2) * cell, radius, color, tilt);
    }
    if (hasTotal) {
      const x = WIDTH - EDGE - side / 2 + 10;
      ctx.textAlign = 'center';
      ctx.fillStyle = natural === 20 ? GOLD : natural === 1 ? RED : '#ffffff';
      const notes = [counts ? (total === 1 ? 'success' : 'successes') : '', terms.length > 1 ? sum : '', natural ? NATURAL[natural] : ''].filter(Boolean);
      const [big, small] = times > 1 ? [50, 20] : [116, 28];
      const base = center + big * 0.36 - (notes.length * small * 1.3) / 2;
      ctx.fillText(fitText(ctx, total.toLocaleString('en-US'), 800, big, side), x, base);
      for (const [n, note] of notes.entries()) {
        ctx.fillStyle = note === NATURAL[20] ? GOLD : note === NATURAL[1] ? RED : '#a9b8bd';
        ctx.fillText(fitText(ctx, note, 600, small, side), x, base + small * 1.3 * (n + 1) + (times > 1 ? 2 : 8));
      }
    }
    y += height;
  }
  return canvas.encode('png');
}
