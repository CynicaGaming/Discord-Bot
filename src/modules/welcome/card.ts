import { createCanvas } from '@napi-rs/canvas';
import { drawAvatar, drawBackground, fitText } from '../../core/image.ts';

export const CARD = { width: 1000, height: 340 };

export async function drawCard(options: {
  avatar: Uint8Array | null;
  background: Uint8Array | null;
  backgroundColor: string;
  textColor: string;
  title: string;
  subtitle: string;
}): Promise<Buffer> {
  const { width, height } = CARD;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  await drawBackground(ctx, options.backgroundColor, options.background);

  const radius = 100;
  const x = 60 + radius;
  const y = height / 2;
  await drawAvatar(ctx, options.avatar, x, y, radius, options.textColor);

  const left = x + radius + 46;
  const room = width - left - 50;
  ctx.fillStyle = options.textColor;
  ctx.fillText(fitText(ctx, options.title, 700, 60, room), left, options.subtitle ? y - 4 : y + 20);
  if (options.subtitle) {
    ctx.globalAlpha = 0.85;
    ctx.fillText(fitText(ctx, options.subtitle, 500, 32, room), left, y + 52);
  }
  return canvas.encode('png');
}
