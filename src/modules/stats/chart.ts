import { createCanvas } from '@napi-rs/canvas';
import { fitText } from '../../core/image.ts';

export const CHART = { width: 1000, height: 460 };
const [LEFT, RIGHT, ROW, TALL] = [40, 40, 230, 128];

/** A row of bars for each measure, on one line of days. names: what is written under the first and last day. */
export function drawChart(rows: { label: string; most: string; values: number[] }[], names: [string, string], color: string) {
  const { width, height } = CHART;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#14181b';
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 28);
  ctx.fill();
  const room = width - LEFT - RIGHT;
  const write = (text: string, weight: number, y: number, tone: string, align: 'left' | 'right') => {
    ctx.fillStyle = tone;
    ctx.textAlign = align;
    ctx.fillText(fitText(ctx, text, weight, 26, room / 2), align === 'left' ? LEFT : width - RIGHT, y);
  };
  rows.forEach(({ label, most, values }, i) => {
    const top = 48 + i * (ROW - 28);
    write(label, 700, top, '#ffffff', 'left');
    write(most, 500, top, '#a7b3b8', 'right');
    const base = top + 20 + TALL;
    const highest = Math.max(1, ...values);
    const step = room / values.length;
    const bar = Math.max(1, Math.min(56, step * 0.72));
    values.forEach((value, at) => {
      const x = LEFT + step * at + (step - bar) / 2;
      const tall = value ? Math.max(6, (value / highest) * TALL) : 4;
      ctx.fillStyle = value ? color : '#2b3338';
      ctx.beginPath();
      ctx.roundRect(x, base - tall, bar, tall, Math.min(bar / 2, 7, tall / 2));
      ctx.fill();
    });
  });
  write(names[0], 500, height - 22, '#a7b3b8', 'left');
  if (names[1] !== names[0]) write(names[1], 500, height - 22, '#a7b3b8', 'right');
  return canvas.toBuffer('image/png');
}
