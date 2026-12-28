import { createCanvas } from '@napi-rs/canvas';
import { drawAvatar, drawBackground, fitText } from '../../core/image.ts';

export const CARD = { width: 1000, height: 280 };

export async function drawRank(options: {
  avatar: Uint8Array | null;
  background: Uint8Array | null;
  backgroundColor: string;
  accent: string;
  name: string;
  level: number;
  rank: number;
  /** XP earned since the last level, and what the whole level takes. */
  done: number;
  needed: number;
}): Promise<Buffer> {
  const { width, height } = CARD;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  await drawBackground(ctx, options.backgroundColor, options.background);
  const radius = 84;
  await drawAvatar(ctx, options.avatar, 50 + radius, height / 2, radius, options.accent);

  const left = 50 + radius * 2 + 44;
  const right = width - 50;
  const number = (n: number) => n.toLocaleString('en-US');
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  const level = fitText(ctx, `Level ${number(options.level)}`, 700, 52, 260);
  ctx.fillText(level, right, 112);
  const room = right - ctx.measureText(level).width - left - 30;
  ctx.textAlign = 'left';
  ctx.fillText(fitText(ctx, options.name, 700, 52, room), left, 112);

  ctx.globalAlpha = 0.85;
  ctx.fillText(fitText(ctx, `Rank #${number(options.rank)}`, 500, 30, 300), left, 162);
  ctx.textAlign = 'right';
  ctx.fillText(fitText(ctx, `${number(options.done)} / ${number(options.needed)} XP`, 500, 30, 400), right, 162);
  ctx.globalAlpha = 1;

  const bar = (length: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(left, 188, length, 30, 15);
    ctx.fill();
  };
  bar(right - left, 'rgba(255, 255, 255, 0.2)');
  // Never narrower than its round ends.
  if (options.done > 0) bar(Math.max(30, ((right - left) * options.done) / options.needed), options.accent);
  return canvas.encode('png');
}
