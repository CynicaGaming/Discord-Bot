import { existsSync } from 'node:fs';
import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from '@napi-rs/canvas';

export const CARD = { width: 1000, height: 340 };

// The bundled font covers Latin names. The Docker image adds Noto for everything else, emoji included.
GlobalFonts.registerFromPath(new URL('../../../web/font.woff2', import.meta.url).pathname, 'Card');
if (existsSync('/usr/share/fonts')) GlobalFonts.loadFontsFromDir('/usr/share/fonts');
const noto = GlobalFonts.families.map((f) => f.family).filter((name) => /^Noto (Sans|Color Emoji)/.test(name));
const FONTS = ['Card', '"Noto Sans"', ...noto.map((name) => `"${name}"`), 'sans-serif'].join(', ');

/** Shrinks text to fit, down to half size, then cuts it. */
function fitText(ctx: SKRSContext2D, text: string, weight: number, size: number, width: number) {
  const measure = (px: number, s: string) => {
    ctx.font = `${weight} ${px}px ${FONTS}`;
    return ctx.measureText(s).width;
  };
  const fitted = Math.max(size / 2, Math.min(size, (size * width) / measure(size, text)));
  if (measure(fitted, text) <= width + 1) return text;
  const letters = [...text];
  while (letters.length && measure(fitted, `${letters.join('')}…`) > width) letters.pop();
  return `${letters.join('')}…`;
}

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
  ctx.fillStyle = options.backgroundColor;
  ctx.fillRect(0, 0, width, height);
  if (options.background) {
    ctx.drawImage(await loadImage(options.background), 0, 0, width, height);
    // Darkens the picture so text stays readable on any of them.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(0, 0, width, height);
  }

  const radius = 100;
  const x = 60 + radius;
  const y = height / 2;
  ctx.fillStyle = options.textColor;
  ctx.beginPath();
  ctx.arc(x, y, radius + 6, 0, Math.PI * 2);
  ctx.fill();
  if (options.avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(await loadImage(options.avatar), x - radius, y - radius, radius * 2, radius * 2);
    ctx.restore();
  }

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
