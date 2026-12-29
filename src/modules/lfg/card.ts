import { createCanvas, Path2D } from '@napi-rs/canvas';
import { drawAvatar, fitText } from '../../core/image.ts';

const WIDTH = 1000;
const [PER_ROW, ROW, TOP, RADIUS] = [5, 208, 112, 62];
const CROWN = new Path2D('M2 7l6.500 5L14 2l5.500 10L26 7l-3 15H5z');

/** The party as a picture: who is in it, and the places that are open. accent: #rrggbb. */
export async function drawParty({ name, size, accent, members }: { name: string; size: number; accent: string; members: { name: string; avatar: Uint8Array | null }[] }): Promise<Buffer> {
  const columns = Math.min(size, PER_ROW);
  const canvas = createCanvas(WIDTH, TOP + Math.ceil(size / columns) * ROW + 8);
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.roundRect(0, 0, WIDTH, canvas.height, 24);
  ctx.clip();
  ctx.fillStyle = '#1c2c33';
  ctx.fillRect(0, 0, WIDTH, canvas.height);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 10, canvas.height);

  const open = size - members.length;
  ctx.textAlign = 'right';
  ctx.fillStyle = open ? '#a9b8bd' : accent;
  const places = fitText(ctx, open ? `${open} ${open === 1 ? 'Place' : 'Places'} Left` : 'Party Ready', 600, 32, 300);
  ctx.fillText(places, WIDTH - 44, 74);
  const room = WIDTH - 44 - ctx.measureText(places).width - 50 - 44;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(fitText(ctx, `Looking for Group: ${name}`, 700, 44, room), 50, 76);

  const cell = (WIDTH - 60) / columns;
  for (let i = 0; i < size; i++) {
    const x = 35 + cell * ((i % columns) + 0.5);
    const y = TOP + Math.floor(i / columns) * ROW + RADIUS + 8;
    const member = members[i];
    ctx.textAlign = 'center';
    if (!member) {
      ctx.strokeStyle = ctx.fillStyle = '#6d7f86';
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 13]);
      ctx.beginPath();
      ctx.arc(x, y, RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillRect(x - 15, y - 2, 30, 4);
      ctx.fillRect(x - 2, y - 15, 4, 30);
      ctx.fillText(fitText(ctx, 'Open', 600, 28, cell), x, y + RADIUS + 44);
      continue;
    }
    await drawAvatar(ctx, member.avatar, x, y, RADIUS - 4, i ? '#3a4d55' : accent);
    ctx.fillStyle = '#ffffff';
    const crown = i ? 0 : 36;
    const label = fitText(ctx, member.name, 600, 28, Math.min(cell, 260) - 16 - crown);
    ctx.fillText(label, x - crown / 2, y + RADIUS + 44);
    if (i) continue;
    ctx.save();
    ctx.translate(x + ctx.measureText(label).width / 2 - crown / 2 + 9, y + RADIUS + 21);
    ctx.fillStyle = '#f2b84b';
    ctx.fill(CROWN);
    ctx.restore();
  }
  return canvas.encode('png');
}
