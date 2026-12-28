import { createCanvas, loadImage, type SKRSContext2D } from '@napi-rs/canvas';
import { drawAvatar, drawBackground, fitText } from '../../core/image.ts';

export const CARD = { width: 1000, height: 280 };

/** web/card.js draws the same ones, for picking one on the website. */
export const STYLES = [
  { value: 'tide', label: 'Tide' },
  { value: 'aurora', label: 'Aurora' },
  { value: 'orbit', label: 'Orbit' },
  { value: 'bold', label: 'Bold' },
  { value: 'classic', label: 'Classic' },
];

interface Options {
  style: string;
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
}

const TURN = Math.PI * 2;
const number = (n: number) => n.toLocaleString('en-US');

export async function drawRank(options: Options): Promise<Buffer> {
  const canvas = createCanvas(CARD.width, CARD.height);
  const ctx = canvas.getContext('2d');
  await (options.style === 'classic' ? drawClassic : drawStyled)(ctx, options);
  return canvas.encode('png');
}

async function drawClassic(ctx: SKRSContext2D, options: Options) {
  const { width, height } = CARD;
  await drawBackground(ctx, options.backgroundColor, options.background);
  const radius = 84;
  await drawAvatar(ctx, options.avatar, 50 + radius, height / 2, radius, options.accent);

  const left = 50 + radius * 2 + 44;
  const right = width - 50;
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

  pill(ctx, left, 188, right - left, 30, 'rgba(255, 255, 255, 0.2)');
  // Never narrower than its round ends.
  if (options.done > 0) pill(ctx, left, 188, Math.max(30, ((right - left) * options.done) / options.needed), 30, options.accent);
}

function pill(ctx: SKRSContext2D, x: number, y: number, width: number, height: number, color: string) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, height / 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function disc(ctx: SKRSContext2D, x: number, y: number, radius: number, color: string) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TURN);
  ctx.fillStyle = color;
  ctx.fill();
}

/** A round light that fades out toward its edge. color: #rrggbb. */
function glow(ctx: SKRSContext2D, x: number, y: number, radius: number, color: string, strength: number) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, `${color}00`);
  ctx.globalAlpha = strength;
  ctx.fillStyle = light;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = 1;
}

/** What each style has behind the words. */
const BEHIND: Record<string, (ctx: SKRSContext2D, accent: string) => void> = {
  /** Lines like the depths on a sea chart, around the level. */
  tide(ctx, accent) {
    glow(ctx, 820, -40, 520, accent, 0.5);
    ctx.strokeStyle = accent;
    for (let ring = 0; ring < 9; ring++) {
      ctx.globalAlpha = 0.5 - ring * 0.045;
      ctx.lineWidth = ring % 3 ? 2 : 4;
      ctx.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * TURN;
        const r = 70 + ring * 46 + Math.sin(a * 3 + ring * 0.35) * (8 + ring * 3) + Math.sin(a * 5 - ring) * 6;
        ctx[i ? 'lineTo' : 'moveTo'](850 + r * 1.15 * Math.cos(a), 110 + r * Math.sin(a));
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  },
  aurora(ctx, accent) {
    const { width, height } = CARD;
    for (let band = 0; band < 4; band++) {
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 20) ctx.lineTo(x, 150 - band * 34 + Math.sin(x / 150 + band * 1.3) * 46 + Math.sin(x / 61 + band) * 12);
      ctx.lineTo(width, height);
      const light = ctx.createLinearGradient(0, 40, 0, height);
      light.addColorStop(0, `${accent}66`);
      light.addColorStop(0.55, `${accent}11`);
      light.addColorStop(1, `${accent}00`);
      ctx.fillStyle = light;
      ctx.fill();
    }
    glow(ctx, 180, 0, 420, '#ffffff', 0.12);
  },
  orbit(ctx, accent) {
    glow(ctx, 150, 150, 460, accent, 0.42);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    for (const [r, alpha] of [[190, 0.2], [270, 0.14], [360, 0.1], [460, 0.07], [570, 0.05]]) {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(150, 150, r, 0, TURN);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const [r, a, size, isBright] of [[190, -0.72, 9, 0], [270, 0.46, 6, 1], [360, -0.36, 13, 0], [460, 0.2, 7, 1], [570, -0.2, 10, 0], [570, 0.24, 5, 1]]) {
      disc(ctx, 150 + r * Math.cos(a), 150 + r * Math.sin(a), size, isBright ? '#ffffff' : accent);
    }
  },
  bold(ctx, accent) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(690, 0);
    ctx.bezierCurveTo(610, 90, 800, 190, 700, CARD.height);
    ctx.lineTo(CARD.width, CARD.height);
    ctx.lineTo(CARD.width, 0);
    ctx.fill();
  },
};

const DARK = '#14181b';

async function drawStyled(ctx: SKRSContext2D, { style, avatar, background, backgroundColor, accent, name, level, rank, done, needed }: Options) {
  const { width, height } = CARD;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 56);
  ctx.clip();
  await drawBackground(ctx, backgroundColor, background);
  BEHIND[style]?.(ctx, accent);
  if (style !== 'bold') {
    // Darker toward the bottom, where the small words are.
    const base = background ? '#000000' : backgroundColor;
    const shade = ctx.createLinearGradient(0, 60, 0, height);
    shade.addColorStop(0, `${base}00`);
    shade.addColorStop(1, `${base}cc`);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.translate(0, -10);

  // The way to the next level goes around the picture.
  const [x, y, radius] = [150, 150, 88];
  const part = Math.min(1, done / needed);
  ctx.lineWidth = 15;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.beginPath();
  ctx.arc(x, y, radius + 16, 0, TURN);
  ctx.stroke();
  if (done > 0) {
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.arc(x, y, radius + 16, -TURN / 4, -TURN / 4 + Math.max(0.02, part) * TURN);
    ctx.stroke();
  }
  disc(ctx, x, y, radius, accent);
  const words = (text: string, left: number, bottom: number, size: number, weight: number, room: number, color = '#ffffff', align: 'left' | 'right' | 'center' = 'left') => {
    const fitted = fitText(ctx, text, weight, size, room);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(fitted, left, bottom);
    return ctx.measureText(fitted).width;
  };
  if (avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TURN);
    ctx.clip();
    ctx.drawImage(await loadImage(avatar), x - radius, y - radius, radius * 2, radius * 2);
    ctx.restore();
  } else words(([...name][0] ?? '?').toUpperCase(), x, y + 32, 92, 800, 150, DARK, 'center');

  const side = style === 'bold' ? DARK : '#ffffff';
  words(String(level), 948, 182, 176, 800, 250, side, 'right');
  ctx.globalAlpha = 0.85;
  words('LEVEL', 944, 228, 26, 700, 200, side, 'right');
  ctx.globalAlpha = 1;
  words(name, 296, 128, 54, 750, 370);

  ctx.textAlign = 'left';
  const label = `Rank ${number(rank)}`;
  const long = fitText(ctx, label, 700, 27, 200);
  const wide = ctx.measureText(long).width + 40;
  pill(ctx, 296, 156, wide, 48, accent);
  words(label, 316, 189, 27, 700, 200, DARK);
  ctx.globalAlpha = 0.9;
  words(`${number(done)} / ${number(needed)} XP`, 296 + wide + 20, 189, 27, 550, Math.max(120, 372 - wide - 20));
  ctx.globalAlpha = 1;
  pill(ctx, 296, 228, 350, 16, 'rgba(255, 255, 255, 0.2)');
  if (done > 0) pill(ctx, 296, 228, Math.max(16, 350 * part), 16, accent);
}
