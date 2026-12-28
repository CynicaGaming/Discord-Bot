// What features share to draw image cards.
import { existsSync } from 'node:fs';
import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from '@napi-rs/canvas';
import type { User } from 'discord.js';

// The bundled font covers Latin names. The Docker image adds Noto for everything else, emoji included.
GlobalFonts.registerFromPath(new URL('card-font.woff2', import.meta.url).pathname, 'Card');
if (existsSync('/usr/share/fonts')) GlobalFonts.loadFontsFromDir('/usr/share/fonts');
const noto = GlobalFonts.families.map((f) => f.family).filter((name) => /^Noto (Sans|Color Emoji)/.test(name));
const FONTS = ['Card', '"Noto Sans"', ...noto.map((name) => `"${name}"`), 'sans-serif'].join(', ');

/** Shrinks text to fit, down to half size, then cuts it. */
export function fitText(ctx: SKRSContext2D, text: string, weight: number, size: number, width: number) {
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

/** Fills the canvas with a color, or with a picture, darkened so text stays readable on any of them. */
export async function drawBackground(ctx: SKRSContext2D, color: string, picture: Uint8Array | null) {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  if (!picture) return;
  ctx.drawImage(await loadImage(picture), 0, 0, width, height);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(0, 0, width, height);
}

/** The same picture, drawn anew, so that nothing else in the file is kept. */
export async function redraw(png: Uint8Array, width: number, height: number) {
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').drawImage(await loadImage(png), 0, 0);
  return canvas.encode('png');
}

/** A round picture with a ring around it. Without a picture, only the disc is drawn. */
export async function drawAvatar(ctx: SKRSContext2D, picture: Uint8Array | null, x: number, y: number, radius: number, ring: string) {
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(x, y, radius + 6, 0, Math.PI * 2);
  ctx.fill();
  if (!picture) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(await loadImage(picture), x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}

export async function fetchAvatar(user: User) {
  try {
    const url = user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  } catch {
    // A card without a picture beats no card.
    return null;
  }
}
